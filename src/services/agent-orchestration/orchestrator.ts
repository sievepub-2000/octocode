/**
 * Agent Orchestrator - Multi-AI-agent cluster coordination
 * 
 * MAF-inspired orchestrator for managing multiple agents and workflows.
 */

import type {
	AgentDefinition,
	AgentTask,
	AgentClusterConfig,
	WorkflowGraph,
	TaskResult,
	MiddlewareContext,
} from "./types"
import { MiddlewarePipeline, createMiddlewarePipeline } from "./middleware"

/**
 * Agent Orchestrator class
 */
export class AgentOrchestrator {
	private config: AgentClusterConfig
	private agents: Map<string, AgentDefinition> = new Map()
	private workflows: Map<string, WorkflowGraph> = new Map()
	private middlewarePipeline: MiddlewarePipeline
	private activeTasks: Map<string, AgentTask> = new Map()
	private taskResults: Map<string, TaskResult> = new Map()
	/** Monotonic counter guaranteeing unique workflow task ids */
	private taskCounter = 0
	/** Cap on retained results to bound long-running memory growth */
	private static readonly MAX_RETAINED_RESULTS = 1000
	private disposed = false

	constructor(config: AgentClusterConfig) {
		this.config = config
		
		// Register agents
		for (const agent of config.agents) {
			this.agents.set(agent.id, agent)
		}

		// Register workflows
		if (config.workflows) {
			for (const workflow of config.workflows) {
				this.workflows.set(workflow.id, workflow)
			}
		}

		// Setup middleware pipeline
		this.middlewarePipeline = createMiddlewarePipeline(config.middleware || [])
	}

	/**
	 * Register a new agent
	 */
	registerAgent(agent: AgentDefinition): void {
		this.agents.set(agent.id, agent)
	}

	/**
	 * Get an agent by ID
	 */
	getAgent(agentId: string): AgentDefinition | undefined {
		return this.agents.get(agentId)
	}

	/**
	 * List all registered agents
	 */
	listAgents(): AgentDefinition[] {
		return Array.from(this.agents.values())
	}

	/**
	 * Register a workflow graph
	 */
	registerWorkflow(workflow: WorkflowGraph): void {
		this.workflows.set(workflow.id, workflow)
	}

	/**
	 * Get a workflow by ID
	 */
	getWorkflow(workflowId: string): WorkflowGraph | undefined {
		return this.workflows.get(workflowId)
	}

	/**
	 * Execute a single agent task
	 * 
	 * @param task - Task to execute
	 * @returns Task result
	 */
	async executeTask(task: AgentTask): Promise<TaskResult> {
		const startTime = Date.now()

		// Validate agent exists
		const agent = this.agents.get(task.agentId)
		if (!agent) {
			const result: TaskResult = {
				taskId: task.id,
				success: false,
				error: `Agent not found: ${task.agentId}`,
				executionTimeMs: Date.now() - startTime,
				iterations: 0,
			}
			this.recordResult(result)
			return result
		}

		// Check concurrency limit (0 means "no new tasks", not "unlimited")
		const concurrencyLimit = this.config.maxConcurrentTasks
		if (concurrencyLimit !== undefined && this.activeTasks.size >= concurrencyLimit) {
			const result: TaskResult = {
				taskId: task.id,
				success: false,
				error: "Maximum concurrent tasks reached",
				executionTimeMs: Date.now() - startTime,
				iterations: 0,
			}
			this.recordResult(result)
			return result
		}

		// Track active task
		this.activeTasks.set(task.id, task)

		try {
			// Build middleware context
			const context: MiddlewareContext = {
				task,
				agent,
				state: {},
				timing: { startTime },
				errors: [],
				metadata: {},
			}

			// Execute through middleware pipeline (with optional per-agent/global timeout)
			const finalContext = await this.runPipeline(context, this.effectiveTimeoutMs(agent.timeoutMs))

			// SECURITY: agent execution is intentionally NOT implemented yet.
			// Returning success here would produce false-success telemetry and
			// business flow. Integrate with OctoCodeRuntime before enabling.
			const result: TaskResult = {
				taskId: task.id,
				success: false,
				error: "Agent execution is not implemented yet; integrate with OctoCodeRuntime before use",
				executionTimeMs: Date.now() - startTime,
				iterations: 0,
				metadata: finalContext.metadata,
			}

			// Store result
			this.recordResult(result)

			return result
		} catch (error) {
			const result: TaskResult = {
				taskId: task.id,
				success: false,
				error: error instanceof Error ? error.message : String(error),
				executionTimeMs: Date.now() - startTime,
				iterations: 0,
			}

			this.recordResult(result)
			return result
		} finally {
			this.activeTasks.delete(task.id)
		}
	}

	/**
	 * Compute the effective timeout: the smallest positive value among the
	 * per-agent timeout and the cluster-wide globalTimeoutMs (audit finding M-1).
	 */
	private effectiveTimeoutMs(agentTimeoutMs?: number): number | undefined {
		const candidates = [agentTimeoutMs, this.config.globalTimeoutMs].filter(
			(value): value is number => value !== undefined && Number.isFinite(value) && value > 0,
		)
		return candidates.length > 0 ? Math.min(...candidates) : undefined
	}

	/**
	 * Run the middleware pipeline, enforcing the effective timeout when set.
	 */
	private async runPipeline(context: MiddlewareContext, timeoutMs?: number): Promise<MiddlewareContext> {
		const execution = this.middlewarePipeline.execute(context)

		if (timeoutMs === undefined || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
			return execution
		}

		let timer: NodeJS.Timeout | undefined
		try {
			return await Promise.race([
				execution,
				new Promise<never>((_, reject) => {
					timer = setTimeout(() => reject(new Error(`Task timed out after ${timeoutMs}ms`)), timeoutMs)
				}),
			])
		} finally {
			if (timer) clearTimeout(timer)
		}
	}

	/**
	 * Record a task result, evicting the oldest entries beyond the retention cap.
	 */
	private recordResult(result: TaskResult): void {
		if (this.disposed) return

		this.taskResults.set(result.taskId, result)

		// Evict oldest results when over cap (Map preserves insertion order)
		while (this.taskResults.size > AgentOrchestrator.MAX_RETAINED_RESULTS) {
			const oldestKey = this.taskResults.keys().next().value
			if (oldestKey === undefined) break
			this.taskResults.delete(oldestKey)
		}
	}

	/**
	 * Execute a workflow graph.
	 * Currently supports linear "agent" nodes; cycle detection prevents
	 * infinite loops from cyclic graph configurations.
	 * 
	 * @param workflowId - Workflow to execute
	 * @param initialInput - Initial input
	 * @returns Combined task results
	 */
	async executeWorkflow(workflowId: string, initialInput: string): Promise<TaskResult[]> {
		const workflow = this.workflows.get(workflowId)
		if (!workflow) {
			throw new Error(`Workflow not found: ${workflowId}`)
		}

		const results: TaskResult[] = []
		const visited = new Set<string>()
		let currentNodeId = workflow.entryNode

		while (currentNodeId) {
			if (visited.has(currentNodeId)) {
				throw new Error(`Workflow cycle detected at node "${currentNodeId}" in workflow "${workflowId}"`)
			}
			visited.add(currentNodeId)

			const node = workflow.nodes.find((n) => n.id === currentNodeId)
			if (!node) break

			if (node.type !== "agent") {
				throw new Error(
					`Unsupported workflow node type "${node.type}" at node "${node.id}"; only "agent" nodes are implemented`,
				)
			}

			// Create task for this node (counter guarantees uniqueness).
			// Copy variables so middleware mutations cannot bleed across nodes.
			this.taskCounter++
			const task: AgentTask = {
				id: `${workflowId}-${node.id}-${this.taskCounter}`,
				agentId: node.agentId,
				input: initialInput,
				context: { ...workflow.variables },
			}

			const result = await this.executeTask(task)
			results.push(result)

			// Move to next node (simple: first next node)
			currentNodeId = node.nextNodes?.[0] || ""
		}

		return results
	}

	/**
	 * Get task result by ID
	 */
	getTaskResult(taskId: string): TaskResult | undefined {
		return this.taskResults.get(taskId)
	}

	/**
	 * Get all active tasks
	 */
	getActiveTasks(): AgentTask[] {
		return Array.from(this.activeTasks.values())
	}

	/**
	 * Get cluster statistics
	 */
	getStatistics(): {
		totalAgents: number
		totalWorkflows: number
		activeTasks: number
		completedTasks: number
		failedTasks: number
	} {
		const results = Array.from(this.taskResults.values())
		const successful = results.filter((r) => r.success).length
		const failed = results.filter((r) => !r.success).length

		return {
			totalAgents: this.agents.size,
			totalWorkflows: this.workflows.size,
			activeTasks: this.activeTasks.size,
			completedTasks: successful,
			failedTasks: failed,
		}
	}

	/**
	 * Shutdown and cleanup. After shutdown, in-flight tasks may complete but
	 * their results are not retained.
	 */
	shutdown(): void {
		this.disposed = true
		this.activeTasks.clear()
		this.taskResults.clear()
		this.middlewarePipeline.clear()
	}
}

/**
 * Factory function to create an agent orchestrator
 */
export function createAgentOrchestrator(config: AgentClusterConfig): AgentOrchestrator {
	return new AgentOrchestrator(config)
}
