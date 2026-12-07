import { describe, it, expect } from "vitest"
import { detectProvider, resolveAutoFields, normalizeBaseUrl, defaultCapabilities } from "../detect"
import type { ProviderCapabilities } from "../types"

function mockFetch(routes: Record<string, { status: number; body: unknown }>): typeof fetch {
	return (async (input: string | URL | Request) => {
		const url = String(input)
		for (const [pattern, response] of Object.entries(routes)) {
			if (url.includes(pattern)) {
				return new Response(JSON.stringify(response.body), {
					status: response.status,
					headers: { "Content-Type": "application/json" },
				})
			}
		}
		return new Response("not found", { status: 404 })
	}) as unknown as typeof fetch
}

describe("normalizeBaseUrl", () => {
	it("should trim and strip trailing slashes", () => {
		expect(normalizeBaseUrl("  https://api.example.com/v1/  ")).toBe("https://api.example.com/v1")
	})
})

describe("detectProvider", () => {
	it("should detect OpenAI-compatible endpoints and list models", async () => {
		const fetchImpl = mockFetch({
			"/models": { status: 200, body: { data: [{ id: "qwen3-32b" }, { id: "glm-4.6" }] } },
		})

		const report = await detectProvider("https://api.example.com", undefined, fetchImpl)

		expect(report.ok).toBe(true)
		expect(report.apiFormat).toBe("openai")
		expect(report.models).toEqual(["qwen3-32b", "glm-4.6"])
		expect(report.suggestedConnection.apiFormat).toBe("openai")
		// qwen3 heuristic: tools supported, 131k context
		expect(report.suggestedCapabilities.supportsTools).toBe(true)
		expect(report.suggestedCapabilities.contextWindow).toBe(131_072)
	})

	it("should prefer explicit context_length metadata over heuristics", async () => {
		const fetchImpl = mockFetch({
			"/models": { status: 200, body: { data: [{ id: "custom-model", context_length: 32_000 }] } },
		})

		const report = await detectProvider("http://localhost:1234", undefined, fetchImpl)

		expect(report.suggestedCapabilities.contextWindow).toBe(32_000)
	})

	it("should detect Anthropic-format endpoints via error shape", async () => {
		const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
			const url = String(input)
			if (url.includes("/models")) {
				return new Response("not found", { status: 404 })
			}
			if (url.includes("/messages")) {
				expect(init?.method).toBe("POST")
				return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error" } }), {
					status: 400,
					headers: { "Content-Type": "application/json" },
				})
			}
			return new Response("not found", { status: 404 })
		}) as unknown as typeof fetch

		const report = await detectProvider("https://api.anthropic.com", "sk-test", fetchImpl)

		expect(report.ok).toBe(true)
		expect(report.apiFormat).toBe("anthropic")
		expect(report.suggestedConnection.toolCallFormat).toBe("anthropic")
		// B8 fix: no hardcoded context window suggestion for Anthropic
		expect(report.suggestedCapabilities.contextWindow).toBeUndefined()
	})

	it("should report failure for unreachable endpoints", async () => {
		const fetchImpl = (async () => {
			throw new Error("connection refused")
		}) as unknown as typeof fetch

		const report = await detectProvider("https://unreachable.example", undefined, fetchImpl)

		expect(report.ok).toBe(false)
		expect(report.error).toContain("无法识别")
	})

	it("should reject empty base URL", async () => {
		const report = await detectProvider("   ", undefined)
		expect(report.ok).toBe(false)
		expect(report.error).toContain("为空")
	})
})

describe("resolveAutoFields", () => {
	const caps: ProviderCapabilities = defaultCapabilities()

	it("should let manual values win over suggestions", () => {
		const resolved = resolveAutoFields(
			{ apiFormat: "anthropic", toolCallFormat: "none" },
			{ ...caps, contextWindow: 8192 },
			{
				ok: true,
				models: [],
				suggestedConnection: { apiFormat: "openai", toolCallFormat: "openai" },
				suggestedCapabilities: { contextWindow: 999_999, supportsTools: true },
				notes: [],
			},
		)

		expect(resolved.apiFormat).toBe("anthropic")
		expect(resolved.toolCallFormat).toBe("none")
		expect(resolved.capabilities.contextWindow).toBe(8192)
	})

	it("should apply suggestions for auto/zero fields", () => {
		const resolved = resolveAutoFields(
			{ apiFormat: "auto", toolCallFormat: "auto" },
			caps,
			{
				ok: true,
				models: [],
				suggestedConnection: { apiFormat: "openai", toolCallFormat: "openai" },
				suggestedCapabilities: { contextWindow: 65_536, supportsTools: true },
				notes: [],
			},
		)

		expect(resolved.apiFormat).toBe("openai")
		expect(resolved.toolCallFormat).toBe("openai")
		expect(resolved.capabilities.contextWindow).toBe(65_536)
	})

	it("should default to openai when no report exists", () => {
		const resolved = resolveAutoFields({ apiFormat: "auto", toolCallFormat: "auto" }, caps, undefined)
		expect(resolved.apiFormat).toBe("openai")
		expect(resolved.toolCallFormat).toBe("openai")
	})
})