/**
 * Security Policy Manager
 * 
 * Main entry point for evaluating command security policies.
 * Implements whitelist/blacklist with rawInput-only extraction and widens_access detection.
 */

import type { PolicyDecision, SecurityPolicy, RawInput, PolicyContext } from "./types"
import { extractCommandFromRawInput, findMatchingPattern, widensAccess } from "./utils"

/**
 * Default safe policy that blocks dangerous commands and asks for network operations
 */
export const DEFAULT_SAFE_POLICY: SecurityPolicy = {
	name: "default-safe",
	defaultDecision: "ask_user",
	patterns: [
		// Block destructive commands
		{ pattern: "rm -rf /*", type: "-", description: "Recursive root deletion" },
		{ pattern: "rm -rf *", type: "-", description: "Recursive current directory deletion" },
		{ pattern: "sudo rm *", type: "-", description: "Sudo recursive deletion" },
		{ pattern: ":(){:|:&};:", type: "-", description: "Fork bomb" },
		{ pattern: "chmod -R 777 /*", type: "-", description: "World-writable root" },
		{ pattern: "chown -R * /", type: "-", description: "Chown root filesystem" },
		
		// Block privilege escalation
		{ pattern: "sudo *", type: "-", description: "Sudo command (requires explicit approval)" },
		{ pattern: "su *", type: "-", description: "Switch user (requires explicit approval)" },
		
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

		// Check for widens_access (network operations)
		const widens = widensAccess(rawInput)
		if (widens && !this.policy.allowNetworkByDefault) {
			// Network operations ALWAYS require explicit user approval
			return {
				type: "ask_user",
				prompt: `Command "${command}" may access the network. Do you approve?`,
			}
		}

		// Find matching pattern (first match wins)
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
				
				case "?":
					return {
						type: "ask_user",
						prompt: matchedPattern.description || `Do you approve running "${command}"?`,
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
			
			case "ask_user":
				return {
					type: "ask_user",
					prompt: `Do you approve running "${command}"?`,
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