/**
 * Sub-Agent System
 * 
 * User-configurable sub-agents with role presets and a shared provider
 * interface (ADR 0002). Provider detection and the chat client live in
 * ../model-providers (shared with main-agent adapters); this module adds
 * roles, persistence, and session management.
 */

export type { SubAgentRole, SubAgentProfile, SubAgentProfileInput, SubAgentChatMessage, SubAgentChatRequest } from "./types"
export { ROLE_PRESETS, listRolePresets, type RolePreset } from "./roles"
export { SubAgentProfileStore, secretKeyForProfile, type SubAgentStateStore, type SubAgentSecretStore } from "./store"
export { SubAgentSessionManager, type SubAgentSendCallbacks } from "./session"
export {
	DEFAULT_WORK_MODE,
	DEFAULT_WORK_PLAN_TEMPLATE,
	resolveWorkMode,
	assignDistinctModels,
	renderAgentRoster,
	buildWorkPlan,
	type WorkMode,
} from "./orchestration-defaults"