import { describe, it, expect } from "vitest"
import { createCapabilitySecurityGate } from "../capabilityGate"

describe("Capability Security Gate (H-3 wiring)", () => {
	const gate = createCapabilitySecurityGate()

	it("should allow benign capability invocations", () => {
		const decision = gate.evaluate("agent.run", { prompt: "refactor the auth module", cwd: "/workspace" })
		expect(decision.type).toBe("allowed")
	})

	it("should block dangerous shell payloads inside capability arguments", () => {
		const decision = gate.evaluate("terminal.execute", { command: "sh", args: ["rm -rf /"] })
		expect(decision.type).toBe("blocked")
		if (decision.type === "blocked") {
			expect(decision.reason).toContain("root deletion")
		}
	})

	it("should block fork bomb payloads", () => {
		const decision = gate.evaluate("host.shell", { script: ":(){:|:&};:" })
		expect(decision.type).toBe("blocked")
	})

	it("should block raw device write payloads", () => {
		const decision = gate.evaluate("host.disk", { op: "dd if=/dev/zero of=/dev/sda" })
		expect(decision.type).toBe("blocked")
	})

	it("should block non-serializable payloads conservatively", () => {
		const circular: Record<string, unknown> = {}
		circular.self = circular
		const decision = gate.evaluate("host.anything", circular)
		expect(decision.type).toBe("blocked")
	})

	it("should handle empty payloads", () => {
		const decision = gate.evaluate("capabilities.list", {})
		expect(decision.type).toBe("allowed")
	})
})