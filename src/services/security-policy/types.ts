/**
 * Security Policy Type Definitions
 */

/**
 * Policy decision outcome
 */
export type PolicyDecision =
	| { type: "allowed" }
	| { type: "blocked"; reason: string }
	| { type: "ask_user"; prompt: string }

/**
 * Raw input structure from agent commands
 * Commands must be extracted ONLY from structured rawInput, never free-text
 */
export interface RawInput {
	/** Command name or executable */
	command?: string
	/** Command arguments */
	args?: string[]
	/** Whether this widens access (e.g., network requests) */
	widens_access?: boolean
	/** Additional metadata */
	metadata?: Record<string, unknown>
}

/**
 * Command pattern for matching
 */
export interface CommandPattern {
	/** Glob pattern (e.g., "git *", "npm install") */
	pattern: string
	/** Whitelist (+), blacklist (-), or ask-user (?) entry */
	type: "+" | "-" | "?"
	/** Optional description for user prompts */
	description?: string
}

/**
 * Security policy configuration
 */
export interface SecurityPolicy {
	/** Name of the policy */
	name: string
	/** Default decision when no patterns match */
	defaultDecision: "allowed" | "blocked" | "ask_user"
	/** Ordered list of patterns (first match wins) */
	patterns: CommandPattern[]
	/** Whether to allow network access commands without explicit approval */
	allowNetworkByDefault?: boolean
}

/**
 * Context for policy evaluation
 */
export interface PolicyContext {
	/** Task ID executing the command */
	taskId: string
	/** Session ID */
	sessionId: string
	/** Whether this is a network operation */
	isNetworkOperation?: boolean
	/** Additional context for user prompts */
	promptContext?: string
}