import { describe, it, expect } from "vitest"
import { AgentOrchestrator, createAgentOrchestrator } from "../orchestrator"
import type { AgentClusterConfig, AgentDefinition } from "../types"

const testAgents: AgentDefinition[] = [
	{ id: "coder", name: "Code Agent", systemPrompt: "You write code" },
	{ id: "reviewer", name: "Review Agent", systemPrompt: "You review code" },
]

function makeConfig(overrides?: Partial<AgentClusterConfig>): AgentClusterConfig {
	return {
		name: "test-cluster",
		agents: testAgents,
		...overrides,
	}
}

describe("AgentOrchestrator", () => {
	describe("agent registration", () => {
		it("should register agents from config", () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			expect(orchestrator.listAgents().length).toBe(2)
			expect(orchestrator.getAgent("coder")?.name).toBe("Code Agent")
		})

		it("should register additional agents", () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			orchestrator.registerAgent({ id: "tester", name: "Test Agent" })
			expect(orchestrator.getAgent("tester")).toBeDefined()
			expect(orchestrator.listAgents().length).toBe(3)
		})

		it("should return undefined for unknown agent", () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			expect(orchestrator.getAgent("nonexistent")).toBeUndefined()
		})
	})

	describe("executeTask", () => {
		it("should fail for unknown agent", async () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			const result = await orchestrator.executeTask({
				id: "task-1",
				agentId: "nonexistent",
				input: "hello",
			})

			expect(result.success).toBe(false)
			expect(result.error).toContain("Agent not found")
			expect(result.taskId).toBe("task-1")
		})

		it("should report not-implemented for registered agent (no fake success)", async () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			const result = await orchestrator.executeTask({
				id: "task-2",
				agentId: "coder",
				input: "write a sort function",
			})

			// Execution is intentionally not wired to a runtime yet; must never
			// report success (audit finding H-2)
			expect(result.success).toBe(false)
			expect(result.error).toContain("not implemented")
			expect(result.taskId).toBe("task-2")
			expect(result.executionTimeMs).toBeGreaterThanOrEqual(0)
		})

		it("should enforce agent timeoutMs", async () => {
			const orchestrator = new AgentOrchestrator(
				makeConfig({
					agents: [{ id: "slow", name: "Slow Agent", timeoutMs: 30 }],
					middleware: [
						// Middleware that never resolves, simulating a hung agent
						() => new Promise(() => {}),
					],
				}),
			)

			const result = await orchestrator.executeTask({ id: "task-timeout", agentId: "slow", input: "x" })

			expect(result.success).toBe(false)
			expect(result.error).toContain("timed out")
		})

		it("should enforce cluster globalTimeoutMs when smaller than agent timeout", async () => {
			const orchestrator = new AgentOrchestrator(
				makeConfig({
					globalTimeoutMs: 20,
					agents: [{ id: "slow", name: "Slow Agent", timeoutMs: 60_000 }],
					middleware: [() => new Promise(() => {})],
				}),
			)

			const result = await orchestrator.executeTask({ id: "task-global-timeout", agentId: "slow", input: "x" })

			expect(result.success).toBe(false)
			expect(result.error).toContain("timed out")
		})

		it("should store task results", async () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			await orchestrator.executeTask({ id: "task-3", agentId: "coder", input: "x" })

			const stored = orchestrator.getTaskResult("task-3")
			expect(stored).toBeDefined()
			expect(stored?.success).toBe(false)
			expect(stored?.error).toContain("not implemented")
		})

		it("should clean up active tasks after completion", async () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			await orchestrator.executeTask({ id: "task-4", agentId: "coder", input: "x" })

			expect(orchestrator.getActiveTasks().length).toBe(0)
		})

		it("should enforce concurrency limit", async () => {
			const orchestrator = new AgentOrchestrator(makeConfig({ maxConcurrentTasks: 1 }))

			// First task occupies the only slot (registered synchronously)
			const first = orchestrator.executeTask({ id: "task-a", agentId: "coder", input: "x" })
			// Second task should be rejected because the limit is reached
			const second = await orchestrator.executeTask({ id: "task-b", agentId: "coder", input: "y" })

			expect(second.success).toBe(false)
			expect(second.error).toContain("Maximum concurrent tasks")

			await first
		})
		it("should treat maxConcurrentTasks 0 as rejecting all tasks", async () => {
			const orchestrator = new AgentOrchestrator(makeConfig({ maxConcurrentTasks: 0 }))
			const result = await orchestrator.executeTask({ id: "task-z", agentId: "coder", input: "x" })
			expect(result.success).toBe(false)
			expect(result.error).toContain("Maximum concurrent tasks")
		})

		it("should generate unique task ids across rapid workflow runs", async () => {
			const orchestrator = new AgentOrchestrator(
				makeConfig({
					workflows: [
						{
							id: "single",
							entryNode: "n",
							nodes: [{ id: "n", agentId: "coder", type: "agent" }],
						},
					],
				}),
			)

			const [run1, run2] = await Promise.all([
				orchestrator.executeWorkflow("single", "a"),
				orchestrator.executeWorkflow("single", "b"),
			])

			expect(run1[0].taskId).not.toBe(run2[0].taskId)
		})
	})

	describe("executeWorkflow", () => {
		it("should throw for unknown workflow", async () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			await expect(orchestrator.executeWorkflow("nonexistent", "input")).rejects.toThrow("Workflow not found")
		})

		it("should execute linear workflow nodes in order", async () => {
			const orchestrator = new AgentOrchestrator(
				makeConfig({
					workflows: [
						{
							id: "code-review",
							entryNode: "write",
							nodes: [
								{ id: "write", agentId: "coder", type: "agent", nextNodes: ["review"] },
								{ id: "review", agentId: "reviewer", type: "agent" },
							],
						},
					],
				}),
			)

			const results = await orchestrator.executeWorkflow("code-review", "build a feature")

			expect(results.length).toBe(2)
			// Both nodes run through the (not-yet-implemented) executor
			expect(results[0].success).toBe(false)
			expect(results[1].success).toBe(false)
		})

		it("should stop at workflow end", async () => {
			const orchestrator = new AgentOrchestrator(
				makeConfig({
					workflows: [
						{
							id: "single",
							entryNode: "only",
							nodes: [{ id: "only", agentId: "coder", type: "agent" }],
						},
					],
				}),
			)

			const results = await orchestrator.executeWorkflow("single", "input")
			expect(results.length).toBe(1)
		})

		it("should throw on cyclic workflow instead of hanging", async () => {
			const orchestrator = new AgentOrchestrator(
				makeConfig({
					workflows: [
						{
							id: "cyclic",
							entryNode: "a",
							nodes: [
								{ id: "a", agentId: "coder", type: "agent", nextNodes: ["b"] },
								{ id: "b", agentId: "coder", type: "agent", nextNodes: ["a"] },
							],
						},
					],
				}),
			)

			await expect(orchestrator.executeWorkflow("cyclic", "input")).rejects.toThrow("Workflow cycle detected")
		})

		it("should throw on unimplemented node types", async () => {
			const orchestrator = new AgentOrchestrator(
				makeConfig({
					workflows: [
						{
							id: "parallel-wf",
							entryNode: "p",
							nodes: [{ id: "p", agentId: "coder", type: "parallel" }],
						},
					],
				}),
			)

			await expect(orchestrator.executeWorkflow("parallel-wf", "input")).rejects.toThrow("Unsupported workflow node type")
		})
	})

	describe("statistics and lifecycle", () => {
		it("should report statistics", async () => {
			const orchestrator = new AgentOrchestrator(
				makeConfig({
					workflows: [
						{
							id: "wf",
							entryNode: "n1",
							nodes: [{ id: "n1", agentId: "coder", type: "agent" }],
						},
					],
				}),
			)

			await orchestrator.executeTask({ id: "ok-task", agentId: "coder", input: "x" })
			await orchestrator.executeTask({ id: "bad-task", agentId: "missing", input: "x" })

			const stats = orchestrator.getStatistics()
			expect(stats.totalAgents).toBe(2)
			expect(stats.totalWorkflows).toBe(1)
			// Execution is not implemented yet, so even valid-agent tasks fail (H-2)
			expect(stats.completedTasks).toBe(0)
			expect(stats.failedTasks).toBe(2)
			expect(stats.activeTasks).toBe(0)
		})

		it("should clear state on shutdown", async () => {
			const orchestrator = new AgentOrchestrator(makeConfig())
			await orchestrator.executeTask({ id: "task-x", agentId: "coder", input: "x" })

			orchestrator.shutdown()

			expect(orchestrator.getActiveTasks().length).toBe(0)
			expect(orchestrator.getTaskResult("task-x")).toBeUndefined()
		})
	})

	describe("factory function", () => {
		it("should create orchestrator from config", () => {
			const orchestrator = createAgentOrchestrator(makeConfig())
			expect(orchestrator).toBeInstanceOf(AgentOrchestrator)
			expect(orchestrator.listAgents().length).toBe(2)
		})
	})
})