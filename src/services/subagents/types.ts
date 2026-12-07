/**
 * Sub-Agent Type Definitions
 * 
 * Per the unified configuration standard (ADR 0002): profiles EMBED the
 * canonical ProviderConnection / ProviderCapabilities from the shared
 * model-providers layer instead of redefining fields locally.
 */

import type { ProviderCapabilities, ProviderConnection } from "../model-providers/types"

/** Default sub-agent roles with tuned presets */
export type SubAgentRole = "coder" | "planner" | "executor"

/** A single configured sub-agent profile */
export interface SubAgentProfile {
	/** Stable unique id */
	id: string
	/** Display name */
	name: string
	/** Role preset driving the default system prompt and temperature */
	role: SubAgentRole
	/** Optional system prompt override (empty = role default) */
	systemPrompt: string
	/** Canonical provider connection (unified schema) */
	connection: ProviderConnection
	/** Canonical capabilities (unified schema) */
	capabilities: ProviderCapabilities
	/** Whether the API key is stored in SecretStorage */
	apiKeyStored: boolean
	/** Whether the profile is enabled in the panel */
	enabled: boolean
	/** Creation timestamp */
	createdAt: number
}

/** Profile as edited in the UI (apiKey plaintext travels only over the local webview bridge) */
export interface SubAgentProfileInput {
	id?: string
	name: string
	role: SubAgentRole
	systemPrompt?: string
	connection: {
		baseUrl: string
		modelName: string
		apiFormat?: ProviderConnection["apiFormat"]
		toolCallFormat?: ProviderConnection["toolCallFormat"]
	}
	/** Plaintext API key; store writes it to SecretStorage; empty string = keep existing */
	apiKey?: string
	/** Whether to clear the stored API key */
	clearApiKey?: boolean
	capabilities?: Partial<ProviderCapabilities>
	enabled?: boolean
}

/** One chat message in a sub-agent session */
export interface SubAgentChatMessage {
	role: "user" | "assistant"
	content: string
	timestamp: number
}

/** Chat request payload used by the session manager */
export interface SubAgentChatRequest {
	profileId: string
	message: string
}