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
				expect(decision.reason).toContain("Recursive root deletion")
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
})