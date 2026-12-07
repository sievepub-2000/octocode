import { describe, it, expect } from "vitest"
import { SecurityPolicyManager, DEFAULT_SAFE_POLICY } from "../manager"
import { extractCommandFromRawInput, matchesPattern, widensAccess } from "../utils"
import type { RawInput, PolicyContext } from "../types"

describe("Security Policy", () => {
	describe("extractCommandFromRawInput", () => {
		it("should extract command from structured input", () => {
			const rawInput: RawInput = { command: "git status" }
			expect(extractCommandFromRawInput(rawInput)).toBe("git status")
		})

		it("should return undefined for invalid input", () => {
			expect(extractCommandFromRawInput(undefined)).toBeUndefined()
			expect(extractCommandFromRawInput({} as RawInput)).toBeUndefined()
			expect(extractCommandFromRawInput({ command: "" })).toBeUndefined()
		})

		it("should reconstruct command from args", () => {
			const rawInput: RawInput = {
				command: "npm",
				args: ["install", "lodash"],
			}
			expect(extractCommandFromRawInput(rawInput)).toBe("npm install lodash")
		})
	})

	describe("matchesPattern", () => {
		it("should match exact patterns", () => {
			expect(matchesPattern("git status", "git status")).toBe(true)
			expect(matchesPattern("git status", "git log")).toBe(false)
		})

		it("should match glob patterns", () => {
			expect(matchesPattern("git status", "git *")).toBe(true)
			expect(matchesPattern("git push origin main", "git *")).toBe(true)
			expect(matchesPattern("npm install", "npm *")).toBe(true)
		})

		it("should respect word boundaries", () => {
			expect(matchesPattern("npm", "npm")).toBe(true)
			expect(matchesPattern("npmx", "npm")).toBe(false)
			expect(matchesPattern("ynpm", "npm")).toBe(false)
		})

		it("should handle whitespace normalization", () => {
			expect(matchesPattern("git   status", "git status")).toBe(true)
			expect(matchesPattern("  git status  ", "git status")).toBe(true)
		})
	})

	describe("widensAccess", () => {
		it("should detect explicit widens_access flag", () => {
			const rawInput: RawInput = { command: "custom-cmd", widens_access: true }
			expect(widensAccess(rawInput)).toBe(true)
		})

		it("should detect network commands", () => {
			expect(widensAccess({ command: "curl https://example.com" })).toBe(true)
			expect(widensAccess({ command: "wget http://example.com" })).toBe(true)
			expect(widensAccess({ command: "ssh user@host" })).toBe(true)
		})

		it("should not flag safe commands", () => {
			expect(widensAccess({ command: "git status" })).toBe(false)
			expect(widensAccess({ command: "ls -la" })).toBe(false)
		})
	})

	describe("SecurityPolicyManager", () => {
		const manager = new SecurityPolicyManager(DEFAULT_SAFE_POLICY)
		const context: PolicyContext = { taskId: "test-task", sessionId: "test-session" }

		it("should allow whitelisted commands", () => {
			const rawInput: RawInput = { command: "git status" }
			const decision = manager.evaluate(rawInput, context)
			expect(decision.type).toBe("allowed")
		})

		it("should block blacklisted commands", () => {
			const rawInput: RawInput = { command: "rm -rf /" }
			const decision = manager.evaluate(rawInput, context)
			expect(decision.type).toBe("blocked")
			if (decision.type === "blocked") {
				expect(decision.reason).toContain("deletion")
			}
		})

		it("should ask for user approval on default decision", () => {
			const rawInput: RawInput = { command: "unknown-command" }
			const decision = manager.evaluate(rawInput, context)
			expect(decision.type).toBe("ask_user")
		})

		it("should always ask for network operations", () => {
			const rawInput: RawInput = { command: "curl https://example.com" }
			const decision = manager.evaluate(rawInput, context)
			expect(decision.type).toBe("ask_user")
			if (decision.type === "ask_user") {
				expect(decision.prompt).toContain("network")
			}
		})

		it("should block commands without valid input", () => {
			const decision = manager.evaluate(undefined, context)
			expect(decision.type).toBe("blocked")
			if (decision.type === "blocked") {
				expect(decision.reason).toContain("No valid command")
			}
		})

		it("should provide convenience methods", () => {
			expect(manager.isAllowed({ command: "git status" }, context)).toBe(true)
			expect(manager.isBlocked({ command: "rm -rf /" }, context)).toBe(true)
			expect(manager.requiresApproval({ command: "unknown" }, context)).toBe(true)
		})
	})

	describe("Custom Policy", () => {
		it("should respect custom default decision", () => {
			const customPolicy = {
				name: "strict",
				defaultDecision: "blocked" as const,
				patterns: [
					{ pattern: "git *", type: "+" as const },
				],
			}
			const manager = new SecurityPolicyManager(customPolicy)
			
			expect(manager.isAllowed({ command: "git status" }, { taskId: "t", sessionId: "s" })).toBe(true)
			expect(manager.isBlocked({ command: "unknown" }, { taskId: "t", sessionId: "s" })).toBe(true)
		})

		it("should allow network when configured", () => {
			const permissivePolicy = {
				name: "permissive",
				defaultDecision: "allowed" as const,
				patterns: [],
				allowNetworkByDefault: true,
			}
			const manager = new SecurityPolicyManager(permissivePolicy)
			
			const decision = manager.evaluate({ command: "curl https://example.com" }, { taskId: "t", sessionId: "s" })
			expect(decision.type).toBe("allowed")
		})
	})

	describe("Security regressions", () => {
		const manager = new SecurityPolicyManager(DEFAULT_SAFE_POLICY)
		const context: PolicyContext = { taskId: "t", sessionId: "s" }

		it("should block chained commands smuggling a blocked command", () => {
			const decision = manager.evaluate({ command: "git status && rm -rf /" }, context)
			expect(decision.type).toBe("blocked")
		})

		it("should not allow chained command with network segment", () => {
			const decision = manager.evaluate({ command: "ls -la; curl https://evil.com" }, context)
			expect(decision.type).not.toBe("allowed")
		})

		it("should block fork bomb pattern", () => {
			const decision = manager.evaluate({ command: ":(){:|:&};:" }, context)
			expect(decision.type).toBe("blocked")
			if (decision.type === "blocked") {
				expect(decision.reason).toContain("Fork bomb")
			}
		})

		it("should keep blacklist ahead of network ask_user", () => {
			const policy = {
				name: "ssh-blocked",
				defaultDecision: "allowed" as const,
				patterns: [{ pattern: "ssh *", type: "-" as const, description: "SSH blocked" }],
				allowNetworkByDefault: true,
			}
			const strictManager = new SecurityPolicyManager(policy)
			const decision = strictManager.evaluate({ command: "ssh root@host" }, context)
			expect(decision.type).toBe("blocked")
		})

		it("should not let widens_access false suppress network heuristics", () => {
			// Agent-supplied false must not disable detection (Qwen review finding)
			expect(widensAccess({ command: "curl https://x.com", widens_access: false })).toBe(true)
			// Explicit true forces widening even for otherwise-safe commands
			expect(widensAccess({ command: "git status", widens_access: true })).toBe(true)
		})

		it("should block commands embedded in command substitution", () => {
			const decision = manager.evaluate({ command: "echo $(sudo rm -rf /)" }, context)
			expect(decision.type).toBe("blocked")
		})

		it("should block shell wrappers hiding embedded commands", () => {
			const decision = manager.evaluate({ command: 'bash -c "rm -rf /"' }, context)
			expect(decision.type).toBe("blocked")
		})

		it("should block rm flag-order variants", () => {
			const decision = manager.evaluate({ command: "rm -fr /" }, context)
			expect(decision.type).toBe("blocked")
		})

		it("should block injection smuggled through args joining", () => {
			const decision = manager.evaluate({ command: "echo", args: ["hello; rm -rf /"] }, context)
			expect(decision.type).toBe("blocked")
		})

		it("should not block legitimate rm -rf on build artifacts", () => {
			const decision = manager.evaluate({ command: "rm -rf dist" }, context)
			expect(decision.type).not.toBe("blocked")
		})

		it("should detect sudo-wrapped network commands", () => {
			expect(widensAccess({ command: "sudo curl https://x.com" })).toBe(true)
		})

		it("should block fork bomb embedded in a chain via literal containment", () => {
			const decision = manager.evaluate({ command: "ls && :(){:|:&};:" }, context)
			expect(decision.type).toBe("blocked")
		})

		it("should keep quoted metacharacters intact when splitting", () => {
			// && inside quotes must not create bogus segments; whole command is
			// evaluated as one unit and falls to default ask_user (not blocked)
			const decision = manager.evaluate({ command: 'git commit -m "fix: a && b"' }, context)
			expect(decision.type).toBe("ask_user")
		})

		it("should block blacklisted commands inside chains (segment blacklist)", () => {
			const decision = manager.evaluate({ command: "ls -la; sudo rm x" }, context)
			expect(decision.type).toBe("blocked")
		})

		it("should apply per-segment network detection in permissive-default policies", () => {
			// Audit H-1: with defaultDecision allowed, a chained curl segment
			// must still require approval (network detection is segment-scoped)
			const permissiveDefault = {
				name: "permissive-default",
				defaultDecision: "allowed" as const,
				patterns: [],
				allowNetworkByDefault: false,
			}
			const strictManager = new SecurityPolicyManager(permissiveDefault)
			const decision = strictManager.evaluate({ command: "ls; curl https://evil.com" }, context)
			expect(decision.type).toBe("ask_user")
		})

		it("should detect network commands behind env assignments and wrappers (GLM C2)", () => {
			expect(widensAccess({ command: "FOO=bar curl https://evil.com" })).toBe(true)
			expect(widensAccess({ command: "/usr/bin/curl https://evil.com" })).toBe(true)
			expect(widensAccess({ command: "./wget https://evil.com" })).toBe(true)
			expect(widensAccess({ command: "nohup curl https://evil.com" })).toBe(true)
			expect(widensAccess({ command: "timeout 10 curl https://evil.com" })).toBe(true)
			expect(widensAccess({ command: "env curl https://evil.com" })).toBe(true)
			expect(widensAccess({ command: "sudo -E ssh user@host" })).toBe(true)
		})

		it("should extract command-substitution payloads as segments (GLM C3)", () => {
			// rm -rf $(echo /) must surface the inner command, not corrupt analysis
			const decision = manager.evaluate({ command: "cat f.txt && rm -rf $(echo /)" }, context)
			expect(decision.type).not.toBe("allowed")
			// The inner "echo /" substitution body is extracted and evaluated
			const direct = manager.evaluate({ command: "echo $(sudo rm -rf /x)" }, context)
			expect(direct.type).toBe("blocked")
		})

		it("should keep quoted separators intact and not invent phantom segments", () => {
			const decision = manager.evaluate({ command: 'git commit -m "a; b"' }, context)
			expect(decision.type).not.toBe("blocked")
		})
	})
})