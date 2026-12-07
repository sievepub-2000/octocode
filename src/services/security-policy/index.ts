/**
 * Security Policy Module for OctoCode
 * 
 * Implements command whitelist/blacklist with rawInput extraction,
 * glob/prefix matching, and widens_access detection based on OpenIDEA patterns.
 * 
 * Key features:
 * - Extracts command only from structured rawInput (never free-text title)
 * - Glob/prefix matching with word boundary rules
 * - widens_access detection: network approval context never auto-approved
 * - PolicyDecision: Blocked(String) | Allowed | AskUser
 */

export { SecurityPolicyManager } from "./manager"
export { extractCommandFromRawInput, matchesPattern } from "./utils"
export type {
	PolicyDecision,
	SecurityPolicy,
	CommandPattern,
	RawInput,
	PolicyContext,
} from "./types"