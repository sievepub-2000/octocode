/**
 * Model Providers — Canonical Provider Interface (Single Source of Truth)
 * 
 * Per the unified configuration standard (ADR 0002): every module in the
 * system (main agent settings adapters, sub-agents, future integrations)
 * uses THESE types for provider connections and capabilities. Modules must
 * not redefine these fields locally.
 */

/** Wire format used to talk to a model endpoint */
export type ApiFormat = "openai" | "anthropic"

/** Tool-call convention the endpoint understands */
export type ToolCallFormat = "openai" | "anthropic" | "none"

/**
 * Canonical provider connection. One standard for the whole system:
 * main-agent settings map into this via a one-way adapter; sub-agent
 * profiles embed it directly.
 */
export interface ProviderConnection {
	/** Base URL of the OpenAI/Anthropic-compatible server (no trailing slash) */
	baseUrl: string
	/** Model identifier as advertised by the server */
	modelName: string
	/** SecretStorage key holding the API key; undefined = no key needed */
	apiKeyRef?: string
	/** Wire format; "auto" resolves via detectProvider() */
	apiFormat: ApiFormat | "auto"
	/** Tool-call format; "auto" resolves via detectProvider() */
	toolCallFormat: ToolCallFormat | "auto"
}

/**
 * Canonical provider capabilities. Defaults and auto-detection live only
 * in this module; other modules reference, never re-derive.
 * 
 * `supportsTools` is tri-state: "auto" defers to detection, while true/false
 * are manual overrides that detection may NOT veto (manual config always wins).
 */
export interface ProviderCapabilities {
	/** Context window in tokens (0 = unset; suggestion applies) */
	contextWindow: number
	/** Tool/function call support: "auto" = detect, true/false = manual override */
	supportsTools: boolean | "auto"
	/** Sampling temperature (0-2) */
	temperature: number
	/** Max response tokens (0 = provider default) */
	maxTokens: number
}

/** Result of probing an endpoint (one unified detection scheme system-wide) */
export interface ProbeReport {
	/** Whether the probe reached the endpoint */
	ok: boolean
	/** Detected wire format */
	apiFormat?: ApiFormat
	/** Models advertised by the endpoint */
	models: string[]
	/** Suggested connection fields (manual config always wins; never "auto") */
	suggestedConnection: { apiFormat?: ApiFormat; toolCallFormat?: ToolCallFormat }
	/** Suggested capabilities (manual config always wins; suggestions are resolved values) */
	suggestedCapabilities: { contextWindow?: number; supportsTools?: boolean }
	/** Human-readable detection notes */
	notes: string[]
	/** Error message when ok === false */
	error?: string
}

/** Chat message exchanged with a model */
export interface ProviderChatMessage {
	role: "user" | "assistant"
	content: string
	timestamp: number
}

/** Tool definition passed through to the endpoint (format-serialized by the client) */
export interface ProviderTool {
	name: string
	description?: string
	/** JSON Schema for parameters */
	parameters?: Record<string, unknown>
}

/** Chat completion request (canonical shape shared by all callers) */
export interface ProviderChatRequest {
	connection: ProviderConnection
	apiKey: string | undefined
	messages: ProviderChatMessage[]
	systemPrompt: string
	capabilities: ProviderCapabilities
	/** Resolved format (never "auto" here; callers resolve via resolveAutoFields) */
	apiFormat: ApiFormat
	/** Resolved tool-call format; "none" strips any tools from the request */
	toolCallFormat: ToolCallFormat
	/** Optional tools; serialized per apiFormat/toolCallFormat */
	tools?: ProviderTool[]
	/** Called for each streamed delta */
	onDelta?: (delta: string) => void
	/** Abort signal for cancellation */
	signal?: AbortSignal
	/** Injectable fetch for tests */
	fetchImpl?: typeof fetch
	/** Request timeout in ms (0 = no timeout); bounds time-to-first-byte only */
	timeoutMs?: number
}

/** Chat completion result (canonical shape shared by all callers) */
export interface ProviderChatResult {
	ok: boolean
	content: string
	error?: string
	/** True when the request was cancelled by the caller (not an error) */
	cancelled?: boolean
	/** Token usage reported by the endpoint, when available (streaming included) */
	usage?: { inputTokens?: number; outputTokens?: number }
}