import { describe, it, expect } from "vitest"
import {
	resolveWorkMode,
	assignDistinctModels,
	renderAgentRoster,
	buildWorkPlan,
	DEFAULT_WORK_MODE,
} from "../orchestration-defaults"
import type { SubAgentProfile } from "../types"

function makeProfile(overrides?: Partial<SubAgentProfile>): SubAgentProfile {
	return {
		id: "p-" + Math.random().toString(36).slice(2),
		name: "代理",
		role: "coder",
		systemPrompt: "",
		connection: { baseUrl: "https://x/v1", modelName: "", apiFormat: "auto", toolCallFormat: "auto" },
		capabilities: { contextWindow: 0, supportsTools: "auto", temperature: 0.3, maxTokens: 0 },
		apiKeyStored: false,
		enabled: true,
		createdAt: Date.now(),
		...overrides,
	}
}

describe("resolveWorkMode", () => {
	it("should default to lead-group-discussion when sub-agents exist", () => {
		expect(resolveWorkMode(true)).toBe(DEFAULT_WORK_MODE)
		expect(resolveWorkMode(true, null)).toBe(DEFAULT_WORK_MODE)
	})

	it("should default to solo when no sub-agents are configured", () => {
		expect(resolveWorkMode(false)).toBe("solo")
	})

	it("should honor explicit user configuration", () => {
		expect(resolveWorkMode(true, "solo")).toBe("solo")
		expect(resolveWorkMode(false, "lead-group-discussion")).toBe("lead-group-discussion")
	})
})

describe("assignDistinctModels", () => {
	it("should assign different models to unpinned agents", () => {
		const profiles = [makeProfile({ name: "a" }), makeProfile({ name: "b" }), makeProfile({ name: "c" })]
		const assigned = assignDistinctModels(profiles, ["m1", "m2", "m3", "m4"])

		const models = assigned.map((p) => p.connection.modelName)
		expect(new Set(models).size).toBe(3)
		expect(models).toEqual(["m1", "m2", "m3"])
	})

	it("should keep user-pinned models", () => {
		const profiles = [
			makeProfile({ connection: { baseUrl: "https://x/v1", modelName: "pinned", apiFormat: "auto", toolCallFormat: "auto" } }),
			makeProfile(),
		]
		const assigned = assignDistinctModels(profiles, ["m1", "m2"])

		expect(assigned[0].connection.modelName).toBe("pinned")
		// The unpinned agent avoids the model already in use
		expect(assigned[1].connection.modelName).toBe("m1")
	})

	it("should reuse models only when choices are scarce", () => {
		const profiles = [makeProfile(), makeProfile(), makeProfile()]
		const assigned = assignDistinctModels(profiles, ["only-one"])

		expect(assigned.map((p) => p.connection.modelName)).toEqual(["only-one", "only-one", "only-one"])
	})

	it("should leave profiles untouched when no models are available", () => {
		const profiles = [makeProfile()]
		const assigned = assignDistinctModels(profiles, [])
		expect(assigned[0].connection.modelName).toBe("")
	})
})

describe("buildWorkPlan", () => {
	it("should render the solo plan when no sub-agents exist", () => {
		const plan = buildWorkPlan({ task: "重构登录", profiles: [] })
		expect(plan).toContain("solo")
		expect(plan).toContain("主 agent 自行配置并执行")
	})

	it("should fill the lead-group template with the agent roster", () => {
		const profiles = [
			makeProfile({ name: "修复专家", role: "coder", connection: { baseUrl: "https://x/v1", modelName: "qwen3", apiFormat: "auto", toolCallFormat: "auto" } }),
			makeProfile({ name: "调研助手", role: "planner", connection: { baseUrl: "https://x/v1", modelName: "glm53", apiFormat: "auto", toolCallFormat: "auto" } }),
		]
		const plan = buildWorkPlan({ task: "发布 3.1", profiles })

		expect(plan).toContain("发布 3.1")
		expect(plan).toContain("修复专家")
		expect(plan).toContain("qwen3")
		expect(plan).toContain("群聊讨论")
	})

	it("should honor a custom template", () => {
		const plan = buildWorkPlan({
			task: "t",
			profiles: [makeProfile()],
			template: "# {{task}}\n{{agents}}",
		})
		expect(plan).toContain("# t")
	})
})

describe("renderAgentRoster", () => {
	it("should explain solo execution for empty roster", () => {
		expect(renderAgentRoster([])).toContain("主 agent 自行完成全部工作")
	})
})