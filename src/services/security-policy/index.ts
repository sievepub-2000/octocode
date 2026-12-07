/**
 * Security Policy Module for OctoCode
 * 
 * Implements command whitelist/blacklist with rawInput extraction,
 * glob/prefix matching, shell chaining analysis, and widens_access detection
 * based on OpenIDEA patterns.
 * 
 * Key features:
 * - Extracts command only from structured rawInput (never free-text title)
 * - Glob/prefix matching with word boundary rules
 * - Shell chaining detection (&&, ||, ;, |, backticks, $()) with
 *   per-segment evaluation; blacklist wins over whitelisted prefixes
 * - widens_access detection: network approval context never auto-approved
 * - PolicyDecision: allowed | blocked(reason) | ask_user(prompt)
 */

export { SecurityPolicyManager, createSecurityPolicyManager, DEFAULT_SAFE_POLICY } from "./manager"
export { extractCommandFromRawInput, matchesPattern, widensAccess, findMatchingPattern, hasShellChaining, splitShellCommands, normalizeForNetworkDetection } from "./utils"
export { createCapabilitySecurityGate, type CapabilitySecurityGate } from "./capabilityGate"
export type {
	PolicyDecision,
	SecurityPolicy,
	CommandPattern,
	RawInput,
	PolicyContext,
} from "./types"