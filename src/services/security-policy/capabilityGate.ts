/**
 * Capability Security Gate
 * 
 * H-3 integration (2026-12-07): a real wiring of the security policy into a
 * TypeScript-controlled execution surface. External agents reach the
 * extension host through the workbench MCP server; `dispatchOctocodeApi`
 * forwards non-read host capability invocations (write/execute access) to
 * the runtime. This gate evaluates those invocations against a blacklist-only
 * policy so dangerous shell payloads smuggled into capability payloads
 * (e.g. "rm -rf /" inside an argument) are rejected before reaching the host.
 * 
 * Design notes:
 * - Default decision is "allowed": the gate is an additive defense layer and
 *   must never regress existing capability behavior.
 * - Only literal (wildcard-free) blacklist patterns are used, because the
 *   evaluated string is a synthesized "method + JSON payload" composite;
 *   literal substring containment is the matching primitive that works there.
 * - Network widening is intentionally not enforced here (allowNetworkByDefault):
 *   capability payloads are not shell commands; the shell-level network policy
 *   applies where commands actually execute.
 */

import { SecurityPolicyManager } from "./manager"
import type { PolicyDecision, SecurityPolicy } from "./types"

/** Blacklist-only policy for host capability invocations */
const CAPABILITY_POLICY: SecurityPolicy = {
	name: "host-capability",
	defaultDecision: "allowed",
	patterns: [
		{ pattern: "rm -rf /", type: "-", description: "root deletion payload" },
		{ pattern: "rm -fr /", type: "-", description: "root deletion payload (swapped flags)" },
		{ pattern: ":(){:|:&};:", type: "-", description: "fork bomb payload" },
		{ pattern: "chmod -R 777 /", type: "-", description: "world-writable root payload" },
		{ pattern: "mkfs", type: "-", description: "filesystem format payload" },
		{ pattern: "dd if=", type: "-", description: "raw device write payload" },
	],
	allowNetworkByDefault: true,
}

export interface CapabilitySecurityGate {
	/** Evaluate a host capability invocation; "blocked" means refuse to forward it */
	evaluate(method: string, payload: unknown): PolicyDecision
}

/**
 * Create the capability security gate (singleton-friendly, stateless).
 */
export function createCapabilitySecurityGate(): CapabilitySecurityGate {
	const manager = new SecurityPolicyManager(CAPABILITY_POLICY)

	return {
		evaluate(method: string, payload: unknown): PolicyDecision {
			let payloadText: string
			try {
				payloadText = JSON.stringify(payload) ?? ""
			} catch {
				// Non-serializable payload: refuse conservatively
				return { type: "blocked", reason: "Capability payload is not serializable" }
			}

			return manager.evaluate(
				{ command: method, args: payloadText ? [payloadText] : undefined },
				{ taskId: "workbench-capability", sessionId: "workbench-capability" },
			)
		},
	}
}