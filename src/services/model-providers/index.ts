/**
 * Model Providers — shared provider interface layer (ADR 0002)
 * 
 * Single source of truth for provider connections, capabilities, unified
 * auto-detection, and the chat client. Used by sub-agents today and by
 * main-agent settings adapters going forward.
 */

export type {
	ApiFormat,
	ToolCallFormat,
	ProviderConnection,
	ProviderCapabilities,
	ProbeReport,
	ProviderChatMessage,
	ProviderTool,
	ProviderChatRequest,
	ProviderChatResult,
} from "./types"
export {
	detectProvider,
	normalizeBaseUrl,
	withApiVersion,
	defaultCapabilities,
	resolveAutoFields,
	DEFAULT_PROBE_TIMEOUT_MS,
} from "./detect"
export { chatCompletion, DEFAULT_CHAT_TIMEOUT_MS, DEFAULT_ANTHROPIC_MAX_TOKENS } from "./client"