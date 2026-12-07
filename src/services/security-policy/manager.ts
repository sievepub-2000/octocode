/**
 * Security Policy Manager
 * 
 * Main entry point for evaluating command security policies.
 * Implements whitelist/blacklist with rawInput-only extraction, widens_access
 * detection, and shell chaining analysis.
 * 
 * Evaluation order (strictest wins):
 * 1. Blacklist ("-" patterns) checked against the FULL command first, so
 *    chaining cannot smuggle a blocked command past a whitelist prefix.
 * 2. Chained commands are split and each segment evaluated; worst outcome wins.
 * 3. Network-widening commands always require explicit approval unless the
 *    policy opts in via allowNetworkByDefault.
 */

import type { PolicyDecision, SecurityPolicy, RawInput, PolicyContext } from "./types"
import {
	extractCommandFromRawInput,
	findMatchingPattern,
	widensAccess,
	hasShellChaining,
	splitShellCommands,
} from "./utils"

/**
 * Default safe policy that blocks dangerous commands and asks for network operations
 */
export const DEFAULT_SAFE_POLICY: SecurityPolicy = {
	name: "default-safe",
	defaultDecision: "ask_user",
	patterns: [
		// Block destructive commands (narrow targets to avoid false positives
		// on legitimate operations like "rm -rf dist"). Include flag-order
		// and long-flag variants of the most dangerous deletions.
		{ pattern: "rm -rf /", type: "-", description: "Root directory deletion" },
		{ pattern: "rm -rf /*", type: "-", description: "Recursive root deletion" },
		{ pattern: "rm -fr /", type: "-", description: "Root directory deletion (swapped flags)" },
		{ pattern: "rm -fr /*", type: "-", description: "Recursive root deletion (swapped flags)" },
		{ pattern: "rm --recursive --force /*", type: "-", description: "Recursive root deletion (long flags)" },
		{ pattern: "rm -rf .", type: "-", description: "Current directory deletion" },
		{ pattern: "rm -rf ..", type: "-", description: "Parent directory deletion" },
		{ pattern: "rm -rf ~*", type: "-", description: "Home directory deletion" },
		{ pattern: ":(){:|:&};:", type: "-", description: "Fork bomb" },
		{ pattern: "chmod -R 777 /*", type: "-", description: "World-writable root" },
		{ pattern: "chown -R * /", type: "-", description: "Chown root filesystem" },

		// Block shell wrappers that can embed arbitrary commands, since
		// anchored blacklist patterns cannot see inside them
		{ pattern: "bash -c *", type: "-", description: "Shell wrapper hides embedded commands" },
		{ pattern: "sh -c *", type: "-", description: "Shell wrapper hides embedded commands" },
		{ pattern: "zsh -c *", type: "-", description: "Shell wrapper hides embedded commands" },
		{ pattern: "xargs *", type: "-", description: "xargs executes arbitrary commands" },
		{ pattern: "find * -exec *", type: "-", description: "find -exec runs arbitrary commands" },
		{ pattern: "find * -delete", type: "-", description: "find -delete removes files" },

		// Block privilege escalation
		{ pattern: "sudo *", type: "-", description: "Sudo command (requires explicit approval)" },
		{ pattern: "su *", type: "-", description: "Switch user (requires explicit approval)" },
		{ pattern: "doas *", type: "-", description: "Doas command (requires explicit approval)" },

		// Allow common safe commands
		{ pattern: "git status", type: "+" },
		{ pattern: "git log *", type: "+" },
		{ pattern: "git diff *", type: "+" },
		{ pattern: "ls *", type: "+" },
		{ pattern: "dir *", type: "+" },
		{ pattern: "cat *", type: "+" },
		{ pattern: "echo *", type: "+" },
		{ pattern: "pwd", type: "+" },
		{ pattern: "whoami", type: "+" },
		{ pattern: "date", type: "+" },

		// Ask for package managers (can modify system)
		{ pattern: "npm install *", type: "?", description: "Install npm packages" },
		{ pattern: "yarn add *", type: "?", description: "Add yarn package" },
		{ pattern: "pip install *", type: "?", description: "Install Python package" },
	],
	allowNetworkByDefault: false,
}

/** Severity ranking for combining chained-command decisions */
const DECISION_SEVERITY: Record<PolicyDecision["type"], number> = {
	allowed: 0,
	ask_user: 1,
	blocked: 2,
}

function worstDecision(a: PolicyDecision, b: PolicyDecision): PolicyDecision {
	return DECISION_SEVERITY[a.type] >= DECISION_SEVERITY[b.type] ? a : b
}

/**
 * Security Policy Manager class
 */
export class SecurityPolicyManager {
	private policy: SecurityPolicy

	constructor(policy?: SecurityPolicy) {
		this.policy = policy || DEFAULT_SAFE_POLICY
	}

	/**
	 * Update the active policy
	 */
	setPolicy(policy: SecurityPolicy): void {
		this.policy = policy
	}

	/**
	 * Get the current policy
	 */
	getPolicy(): SecurityPolicy {
		return this.policy
	}

	/**
	 * Evaluate a command against the security policy.
	 * 
	 * IMPORTANT: This method ONLY extracts commands from structured rawInput.
	 * It NEVER attempts to parse free-text descriptions or titles.
	 * 
	 * @param rawInput - Structured input from agent (must have .command field)
	 * @param context - Additional context (taskId, sessionId, etc.)
	 * @returns Policy decision (allowed, blocked, or ask_user)
	 */
	evaluate(rawInput: RawInput | undefined, context: PolicyContext): PolicyDecision {
		// Extract command from structured input only
		const command = extractCommandFromRawInput(rawInput)

		if (!command) {
			// No command found - this shouldn't happen for valid requests
			return {
				type: "blocked",
				reason: "No valid command found in structured input",
			}
		}

		// 1. Blacklist scan on the FULL command: chaining must never smuggle
		//    a blocked command past a whitelisted prefix. Literal (wildcard-free)
		//    blacklist patterns are also checked as substrings, so payloads like
		//    a fork bomb embedded in a chain are caught even when anchoring fails.
		const blacklist = this.policy.patterns.filter((p) => p.type === "-")
		const fullMatch = findMatchingPattern(command, blacklist)
		// Literal containment is checked against both the raw and the
		// whitespace-normalized command so unusual spacing cannot evade it
		const normalizedCommand = command.replace(/\s+/g, " ")
		const literalBlock = blacklist.some(
			(p) =>
				!p.pattern.includes("*") &&
				!p.pattern.includes("?") &&
				(command.includes(p.pattern) || normalizedCommand.includes(p.pattern.replace(/\s+/g, " "))),
		)
		if (fullMatch || literalBlock) {
			const matched = fullMatch ?? blacklist.find((p) => command.includes(p.pattern))
			return {
				type: "blocked",
				reason: matched?.description || `Pattern "${matched?.pattern}" is blocked`,
			}
		}

		// 2. Chained commands: evaluate each segment, worst outcome wins
		if (hasShellChaining(command)) {
			const segments = splitShellCommands(command)
			if (segments.length === 0) {
				return { type: "blocked", reason: "Empty command chain" }
			}

			let worst: PolicyDecision = { type: "allowed" }
			for (const segment of segments) {
				const decision = this.evaluateSingle(segment, rawInput, context)
				worst = worstDecision(worst, decision)
				if (worst.type === "blocked") {
					return worst
				}
			}
			return worst
		}

		// 3. Single command evaluation
		return this.evaluateSingle(command, rawInput, context)
	}

	/**
	 * Evaluate a single (unchained) command segment.
	 * Blacklist is checked BEFORE network widening so "-" semantics always win.
	 * Network detection is scoped to THIS segment, not the original full command.
	 */
	private evaluateSingle(command: string, rawInput: RawInput | undefined, context: PolicyContext): PolicyDecision {
		// 1. Segment-level blacklist first (strictest wins)
		const segmentBlacklist = this.policy.patterns.filter((p) => p.type === "-")
		const segmentBlock = findMatchingPattern(command, segmentBlacklist)
		if (segmentBlock) {
			return {
				type: "blocked",
				reason: segmentBlock.description || `Pattern "${segmentBlock.pattern}" is blocked`,
			}
		}

		// 2. Network widening: scoped to this segment, never auto-approved unless policy opts in
		const segmentInput: RawInput = { ...rawInput, command, args: undefined }
		const widens = widensAccess(segmentInput) || context.isNetworkOperation === true
		if (widens && !this.policy.allowNetworkByDefault) {
			const promptContext = context.promptContext ? ` (${context.promptContext})` : ""
			return {
				type: "ask_user",
				prompt: `Command "${command}" may access the network. Do you approve?${promptContext}`,
			}
		}

		// 3. Find matching pattern (first match wins among remaining types)
		const matchedPattern = findMatchingPattern(command, this.policy.patterns)

		if (matchedPattern) {
			switch (matchedPattern.type) {
				case "+":
					return { type: "allowed" }

				case "-":
					return {
						type: "blocked",
						reason: matchedPattern.description || `Pattern "${matchedPattern.pattern}" is blocked`,
					}

				case "?": {
					const promptContext = context.promptContext ? ` (${context.promptContext})` : ""
					return {
						type: "ask_user",
						prompt: `${matchedPattern.description || `Do you approve running "${command}"?`}${promptContext}`,
					}
				}
			}
		}

		// No pattern matched - use default decision
		switch (this.policy.defaultDecision) {
			case "allowed":
				return { type: "allowed" }

			case "blocked":
				return {
					type: "blocked",
					reason: `Command "${command}" does not match any allowed pattern`,
				}

			case "ask_user": {
				const promptContext = context.promptContext ? ` (${context.promptContext})` : ""
				return {
					type: "ask_user",
					prompt: `Do you approve running "${command}"?${promptContext}`,
				}
			}
		}
	}

	/**
	 * Check if a command is allowed without user interaction.
	 * Convenience method for quick checks.
	 * 
	 * @param rawInput - Structured input from agent
	 * @param context - Additional context
	 * @returns true if explicitly allowed
	 */
	isAllowed(rawInput: RawInput | undefined, context: PolicyContext): boolean {
		const decision = this.evaluate(rawInput, context)
		return decision.type === "allowed"
	}

	/**
	 * Check if a command should be blocked.
	 * Convenience method for quick checks.
	 * 
	 * @param rawInput - Structured input from agent
	 * @param context - Additional context
	 * @returns true if explicitly blocked
	 */
	isBlocked(rawInput: RawInput | undefined, context: PolicyContext): boolean {
		const decision = this.evaluate(rawInput, context)
		return decision.type === "blocked"
	}

	/**
	 * Check if a command requires user approval.
	 * Convenience method for quick checks.
	 * 
	 * @param rawInput - Structured input from agent
	 * @param context - Additional context
	 * @returns true if user approval needed
	 */
	requiresApproval(rawInput: RawInput | undefined, context: PolicyContext): boolean {
		const decision = this.evaluate(rawInput, context)
		return decision.type === "ask_user"
	}
}

/**
 * Factory function to create a security policy manager
 */
export function createSecurityPolicyManager(policy?: SecurityPolicy): SecurityPolicyManager {
	return new SecurityPolicyManager(policy)
}