import { describe, it, expect } from "vitest"
import { chatCompletion } from "../client"
import { defaultCapabilities } from "../detect"
import type { ProviderChatRequest } from "../types"

function baseRequest(overrides?: Partial<ProviderChatRequest>): ProviderChatRequest {
	return {
		connection: {
			baseUrl: "https://api.example.com/v1",
			modelName: "test-model",
			apiFormat: "openai",
			toolCallFormat: "openai",
		},
		apiKey: "sk-test",
		messages: [{ role: "user", content: "hello", timestamp: 1 }],
		systemPrompt: "be helpful",
		capabilities: defaultCapabilities(),
		apiFormat: "openai",
		toolCallFormat: "openai",
		...overrides,
	}
}

function sseResponse(chunks: string[]): Response {
	const encoder = new TextEncoder()
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) {
				controller.enqueue(encoder.encode(chunk))
			}
			controller.close()
		},
	})
	return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } })
}

function sseData(payload: Record<string, unknown>): string {
	return "data: " + JSON.stringify(payload) + "\n\n"
}

describe("chatCompletion (openai format)", () => {
	it("should parse a non-streaming response", async () => {
		const fetchImpl = (async () =>
			new Response(
				JSON.stringify({ choices: [{ message: { content: "world" } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			)) as unknown as typeof fetch

		const result = await chatCompletion(baseRequest({ fetchImpl }))

		expect(result.ok).toBe(true)
		expect(result.content).toBe("world")
		expect(result.usage).toEqual({ inputTokens: 5, outputTokens: 2 })
	})

	it("should stream SSE deltas", async () => {
		const fetchImpl = (async () =>
			sseResponse([
				sseData({ choices: [{ delta: { content: "Hel" } }] }),
				sseData({ choices: [{ delta: { content: "lo" } }] }),
				"data: [DONE]\n\n",
			])) as unknown as typeof fetch

		const deltas: string[] = []
		const result = await chatCompletion(baseRequest({ fetchImpl, onDelta: (d) => deltas.push(d) }))

		expect(result.ok).toBe(true)
		expect(result.content).toBe("Hello")
		expect(deltas).toEqual(["Hel", "lo"])
	})

	it("should surface HTTP error bodies", async () => {
		const fetchImpl = (async () =>
			new Response(JSON.stringify({ error: { message: "invalid api key" } }), {
				status: 401,
				headers: { "Content-Type": "application/json" },
			})) as unknown as typeof fetch

		const result = await chatCompletion(baseRequest({ fetchImpl }))

		expect(result.ok).toBe(false)
		expect(result.error).toContain("invalid api key")
	})

	it("should reject empty model names", async () => {
		const result = await chatCompletion(
			baseRequest({
				connection: { baseUrl: "https://x", modelName: "", apiFormat: "openai", toolCallFormat: "openai" },
			}),
		)
		expect(result.ok).toBe(false)
		expect(result.error).toContain("模型名称为空")
	})
})

describe("chatCompletion (anthropic format)", () => {
	it("should parse a non-streaming response and send anthropic headers", async () => {
		const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
			const headers = init?.headers as Record<string, string>
			expect(headers["x-api-key"]).toBe("sk-test")
			expect(headers["anthropic-version"]).toBe("2023-06-01")
			return new Response(
				JSON.stringify({ content: [{ text: "bon" }, { text: "jour" }], usage: { input_tokens: 3, output_tokens: 6 } }),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			)
		}) as unknown as typeof fetch

		const result = await chatCompletion(
			baseRequest({
				apiFormat: "anthropic",
				fetchImpl,
				connection: { baseUrl: "https://api.example.com", modelName: "claude-x", apiFormat: "anthropic", toolCallFormat: "anthropic" },
			}),
		)

		expect(result.ok).toBe(true)
		expect(result.content).toBe("bonjour")
		expect(result.usage).toEqual({ inputTokens: 3, outputTokens: 6 })
	})

	it("should stream anthropic content_block_delta events", async () => {
		const fetchImpl = (async () =>
			sseResponse([
				sseData({ type: "content_block_delta", delta: { text: "a" } }),
				sseData({ type: "content_block_delta", delta: { text: "b" } }),
			])) as unknown as typeof fetch

		const deltas: string[] = []
		const result = await chatCompletion(baseRequest({ apiFormat: "anthropic", fetchImpl, onDelta: (d) => deltas.push(d) }))

		expect(result.content).toBe("ab")
		expect(deltas).toEqual(["a", "b"])
	})
})