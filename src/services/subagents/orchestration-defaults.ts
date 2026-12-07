/**
 * Orchestration Defaults
 * 
 * User-specified defaults (2026-12-07):
 * 1. When the user has not specified a working mode, the main agent defaults
 *    to "lead + group discussion" mode and is responsible for assigning work
 *    (a default work plan template is provided).
 * 2. When no sub-agents are configured, the main agent works on its own
 *    (solo mode, self-configured).
 * 3. When the provider offers multiple models, each agent defaults to a
 *    DIFFERENT model; models are only reused when choices are scarce.
 */

import type { SubAgentProfile } from "./types"

/** How the main agent organizes a task */
export type WorkMode = "lead-group-discussion" | "solo"

/** Default mode when the user has not specified one (and sub-agents exist) */
export const DEFAULT_WORK_MODE: WorkMode = "lead-group-discussion"

/**
 * Default work plan template for lead + group discussion mode.
 * Placeholders: {{task}}, {{agents}}, {{mode}}
 */
export const DEFAULT_WORK_PLAN_TEMPLATE = [
	"# 工作计划：{{task}}",
	"",
	"工作模式：{{mode}}（主 agent 领导 + 群聊讨论）",
	"",
	"## 1. 目标澄清",
	"- 主 agent 明确任务目标、约束与验收标准",
	"",
	"## 2. 任务拆解与分工",
	"{{agents}}",
	"- 按角色分配：编码修复 → 代码角色；调研规划 → 规划角色；日常执行 → 执行角色",
	"",
	"## 3. 并行执行",
	"- 各子代理在各自会话中执行分到的工作，互不阻塞",
	"- 关键分歧提交群聊讨论，由主 agent 裁定",
	"",
	"## 4. 汇总与审查",
	"- 主 agent 汇总各方产出，交叉审查一致性",
	"- 有冲突时回到讨论环节修正",
	"",
	"## 5. 总结交付",
	"- 输出最终结果、验证方式与遗留事项",
].join("\n")

/**
 * Resolve the effective working mode.
 * - Explicit user configuration always wins.
 * - No sub-agents configured → solo (main agent self-configures and executes).
 * - Otherwise → lead + group discussion.
 */
export function resolveWorkMode(hasSubAgents: boolean, configured?: WorkMode | null): WorkMode {
	if (configured === "solo" || configured === "lead-group-discussion") {
		return configured
	}
	return hasSubAgents ? DEFAULT_WORK_MODE : "solo"
}

/**
 * Assign models to agents so that each agent uses a DIFFERENT model when the
 * provider offers enough choices; models are reused (round-robin) only when
 * there are fewer models than agents.
 * 
 * - Agents that already pinned a model keep it (user choice wins).
 * - Unpinned agents receive distinct models in order.
 * - `availableModels` empty → nothing is assigned (keep as-is).
 */
export function assignDistinctModels(profiles: SubAgentProfile[], availableModels: string[]): SubAgentProfile[] {
	if (availableModels.length === 0) return profiles

	const usedModels = new Set(profiles.map((p) => p.connection.modelName).filter(Boolean))
	const unusedModels = availableModels.filter((model) => !usedModels.has(model))

	// Unused models first, then all models (reuse only when choices are scarce)
	const pool = [...unusedModels, ...availableModels]
	let cursor = 0

	return profiles.map((profile) => {
		if (profile.connection.modelName) {
			return profile // user-pinned model wins
		}
		const model = pool[cursor % pool.length]
		cursor++
		return {
			...profile,
			connection: { ...profile.connection, modelName: model },
		}
	})
}

/** Render the agent roster section of the work plan template */
export function renderAgentRoster(profiles: SubAgentProfile[]): string {
	if (profiles.length === 0) {
		return "- （未配置子代理：主 agent 自行完成全部工作）"
	}
	return profiles
		.map((profile) => {
			const model = profile.connection.modelName || "自动选择"
			return "- " + profile.name + "（" + profile.role + "，模型：" + model + "）"
		})
		.join("\n")
}

/**
 * Build the concrete work plan for a task.
 * - solo mode: main agent executes everything itself
 * - lead-group-discussion: full template with the agent roster filled in
 */
export function buildWorkPlan(options: {
	task: string
	profiles: SubAgentProfile[]
	mode?: WorkMode | null
	template?: string
}): string {
	const { task, profiles, mode, template } = options
	const resolvedMode = resolveWorkMode(profiles.length > 0, mode)

	if (resolvedMode === "solo") {
		return [
			"# 工作计划：" + task,
			"",
			"工作模式：solo（未配置子代理，主 agent 自行配置并执行）",
			"",
			"1. 主 agent 直接澄清目标并执行",
			"2. 自行拆分步骤、逐项完成",
			"3. 输出结果与验证方式",
		].join("\n")
	}

	const planTemplate = template || DEFAULT_WORK_PLAN_TEMPLATE
	return planTemplate
		.replaceAll("{{task}}", task)
		.replaceAll("{{mode}}", "主 agent 领导 + 群聊讨论")
		.replaceAll("{{agents}}", renderAgentRoster(profiles))
}