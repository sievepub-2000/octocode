/**
 * Provider Chat Client (canonical, shared by main-agent adapters and sub-agents)
 * 
 * Talks to model endpoints in two wire formats:
 * - "openai":    POST {base}/chat/completions (OpenAI-compatible; covers
 *                OpenAI, oMLX, llama.cpp, vLLM, LM Studio, Ollama, etc.)
 * - "anthropic": POST {base}/messages (Anthropic Messages API)
 * 
 * Streaming is supported via SSE deltas (including usage in the final chunk).
 * The timeout bounds time-to-first-byte ONLY, so long generations are never
 * cut off mid-stream (tri-review B5 fix).
 */

import type { ProviderChatRequest, ProviderChatResult, ProviderTool } from "./types"
import { normalizeBaseUrl, withApiVersion } from "./detect"

/** Canonical chat timeout (defined once, system-wide) */
export const DEFAULT_CHAT_TIMEOUT_MS = 120_000

/** Canonical Anthropic default max tokens when unset */
export const DEFAULT_ANTHROPIC_MAX_TOKENS = 4096

function buildHeaders(apiKey: string | undefined, apiFormat: ProviderChatRequest["apiFormat"]): Record<string, string> {
	const headers: Record<string, string> = { "Content-Type": "application/json" }
	if (apiKey) {
		if (apiFormat === "anthropic") {
			headers["x-api-key"] = apiKey
			headers["anthropic-version"] = "2023-06-01"
		} else {
			headers.Authorization = `Bearer ${apiKey}`
		}
	}
	return headers
}

function chatEndpoint(baseUrl: string, apiFormat: ProviderChatRequest["apiFormat"]): string {
	const normalized = normalizeBaseUrl(baseUrl)
	if (apiFormat === "anthropic") {
		return `${withApiVersion(normalized)}/messages`
	}
	return `${withApiVersion(normalized)}/chat/completions`
}

/** o-series reasoning models require max_completion_tokens instead of max_tokens */
function usesMaxCompletionTokens(modelName: string): boolean {
	return /^o[134]-/i.test(modelName)
}

/** Serialize tools for the requested format; "none" strips them entirely */
function serializeTools(
	tools: ProviderTool[] | undefined,
	toolCallFormat: ProviderChatRequest["toolCallFormat"],
	apiFormat: ProviderChatRequest["apiFormat"],
): Record<string, unknown> | undefined {
	if (!tools || tools.length === 0 || toolCallFormat === "none") return undefined

	if (apiFormat === "anthropic") {
		return {
			tools: tools.map((tool) => ({
				name: tool.name,
				description: tool.description ?? "",
				input_schema: tool.parameters ?? { type: "object", properties: {} },
			})),
		}
	}

	return {
		tools: tools.map((tool) => ({
			type: "function",
			function: {
				name: tool.name,
				description: tool.description ?? "",
				parameters: tool.parameters ?? { type: "object", properties: {} },
			},
		})),
	}
}

/** Parse an SSE stream, invoking onEvent for each `data:` JSON payload */
async function consumeSse(response: Response, onEvent: (payload: unknown) => void, signal?: AbortSignal): Promise<void> {
	const reader = response.body?.getReader()
	if (!reader) throw new Error("响应没有消息体")

	const decoder = new TextDecoder()
	let buffer = ""

	try {
		for (;;) {
			if (signal?.aborted) break
			const { done, value } = await reader.read()
			if (done) break

			buffer += decoder.decode(value, { stream: true })
			const lines = buffer.split("\n")
			buffer = lines.pop() ?? ""

			for (const line of lines) {
				const trimmed = line.trim()
				if (!trimmed.startsWith("data:")) continue
				const data = trimmed.slice(5).trim()
				if (!data || data === "[DONE]") continue
				try {
					onEvent(JSON.parse(data))
				} catch {
					// Ignore malformed keep-alive payloads
				}
			}
		}
	} finally {
		reader.releaseLock()
	}
}

async function readErrorBody(response: Response): Promise<string> {
	try {
		const text = await response.text()
		try {
			const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string; error_message?: string }
			return parsed.error?.message ?? parsed.message ?? parsed.error_message ?? text.slice(0, 300)
		} catch {
			return text.slice(0, 300)
		}
	} catch {
		return `HTTP ${response.status}`
	}
}

/** Extract assistant text from an Anthropic-style JSON body */
function anthropicContent(data: Record<string, unknown>): string {
	return ((data.content as { text?: string }[] | undefined) ?? [])
		.map((part) => part.text ?? "")
		.join("")
}

/** Extract assistant text from an OpenAI-style JSON body */
function openAiContent(data: Record<string, unknown>): string {
	return ((data.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message?.content ?? "") as string
}

function isCancelledError(error: unknown, signal: AbortSignal | undefined): boolean {
	return Boolean(signal?.aborted) || (error as { name?: string } | null)?.name === "AbortError"
}

/** Send a chat completion request and collect the assistant reply */
export async function chatCompletion(request: ProviderChatRequest): Promise<ProviderChatResult> {
	const {
		connection,
		apiKey,
		messages,
		systemPrompt,
		capabilities,
		apiFormat,
		toolCallFormat,
		tools,
		onDelta,
		signal,
		fetchImpl = fetch,
		timeoutMs = DEFAULT_CHAT_TIMEOUT_MS,
	} = request

	if (!connection.modelName) {
		return { ok: false, content: "", error: "模型名称为空" }
	}

	// Time-to-first-byte timeout: the controller is disarmed as soon as
	// response headers arrive, so the stream itself is never cut off (B5).
	const timeoutController = timeoutMs > 0 ? new AbortController() : undefined
	const timeoutTimer = timeoutController
		? setTimeout(() => timeoutController.abort(), timeoutMs)
		: undefined
	const combinedSignal =
		signal && timeoutController ? AbortSignal.any([signal, timeoutController.signal]) : (signal ?? timeoutController?.signal)

	const maxTokensField = usesMaxCompletionTokens(connection.modelName) ? "max_completion_tokens" : "max_tokens"

	const body: Record<string, unknown> =
		apiFormat === "anthropic"
			? {
					model: connection.modelName,
					max_tokens: capabilities.maxTokens || DEFAULT_ANTHROPIC_MAX_TOKENS,
					temperature: capabilities.temperature,
					system: systemPrompt || undefined,
					stream: Boolean(onDelta),
					messages: messages.map((m) => ({ role: m.role, content: m.content })),
					...serializeTools(tools, toolCallFormat, apiFormat),
				}
			: {
					model: connection.modelName,
					[maxTokensField]: capabilities.maxTokens || undefined,
					temperature: capabilities.temperature,
					stream: Boolean(onDelta),
					// Ask OpenAI-compatible servers to report usage in the final chunk
					...(onDelta ? { stream_options: { include_usage: true } } : {}),
					messages: [
						...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
						...messages.map((m) => ({ role: m.role, content: m.content })),
					],
					...serializeTools(tools, toolCallFormat, apiFormat),
				}

	let response: Response
	try {
		response = await fetchImpl(chatEndpoint(connection.baseUrl, apiFormat), {
			method: "POST",
			headers: buildHeaders(apiKey, apiFormat),
			body: JSON.stringify(body),
			signal: combinedSignal,
		})
	} catch (error) {
		if (timeoutTimer) clearTimeout(timeoutTimer)
		if (isCancelledError(error, combinedSignal)) {
			return { ok: false, content: "", cancelled: true, error: "已取消" }
		}
		if ((error as { name?: string } | null)?.name === "TimeoutError" || (error as { name?: string } | null)?.name === "AbortError") {
			return { ok: false, content: "", error: `请求超时（${timeoutMs}ms 内未收到响应）` }
		}
		const message = error instanceof Error ? error.message : String(error)
		return { ok: false, content: "", error: `请求失败: ${message}` }
	}

	// Headers received: disarm the first-byte timeout (B5)
	if (timeoutTimer) clearTimeout(timeoutTimer)

	if (!response.ok) {
		return { ok: false, content: "", error: `HTTP ${response.status}: ${await readErrorBody(response)}` }
	}

	try {
		if (onDelta) {
			let content = ""
			let usage: ProviderChatResult["usage"]
			// Decide by actual content type, not by requested format: an
			// Anthropic server that ignores stream:true returns plain JSON and
			// must be parsed as JSON, not fed to the SSE parser.
			const isSse = response.headers.get("content-type")?.includes("text/event-stream")
			if (isSse) {
				await consumeSse(response, (payload) => {
					const event = payload as Record<string, unknown>

					// Usage reporting (Qwen review): OpenAI final chunk + Anthropic message_delta
					const openaiUsage = event.usage as { prompt_tokens?: number; completion_tokens?: number } | null | undefined
					if (openaiUsage && (openaiUsage.prompt_tokens || openaiUsage.completion_tokens)) {
						usage = { inputTokens: openaiUsage.prompt_tokens, outputTokens: openaiUsage.completion_tokens }
					}
					const anthropicUsage = event.usage as { output_tokens?: number } | undefined
					if (event.type === "message_delta" && anthropicUsage?.output_tokens) {
						usage = { ...usage, outputTokens: anthropicUsage.output_tokens }
					}

					// OpenAI delta shape
					const openaiDelta = (event.choices as { delta?: { content?: string } }[] | undefined)?.[0]?.delta?.content
					if (typeof openaiDelta === "string" && openaiDelta) {
						content += openaiDelta
						onDelta(openaiDelta)
						return
					}
					// Anthropic event shapes
					if (event.type === "content_block_delta") {
						const delta = event.delta as { text?: string } | undefined
						if (typeof delta?.text === "string") {
							content += delta.text
							onDelta(delta.text)
						}
					}
				}, combinedSignal)
			} else {
				// Server ignored stream:true (or returned buffered JSON); parse as plain JSON
				const data = (await response.json()) as Record<string, unknown>
				const full = apiFormat === "anthropic" ? anthropicContent(data) : openAiContent(data)
				if (full) {
					onDelta(full)
					content = full
				}
				const usageData = data.usage as { prompt_tokens?: number; completion_tokens?: number; input_tokens?: number; output_tokens?: number } | undefined
				if (usageData) {
					usage = {
						inputTokens: usageData.prompt_tokens ?? usageData.input_tokens,
						outputTokens: usageData.completion_tokens ?? usageData.output_tokens,
					}
				}
			}
			return { ok: true, content, usage }
		}

		// Non-streaming
		const data = (await response.json()) as Record<string, unknown>
		if (apiFormat === "anthropic") {
			const usage = data.usage as { input_tokens?: number; output_tokens?: number } | undefined
			return {
				ok: true,
				content: anthropicContent(data),
				usage: usage ? { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens } : undefined,
			}
		}
		const usage = data.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined
		return {
			ok: true,
			content: openAiContent(data),
			usage: usage ? { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens } : undefined,
		}
	} catch (error) {
		if (isCancelledError(error, combinedSignal)) {
			return { ok: false, content: "", cancelled: true, error: "已取消" }
		}
		const message = error instanceof Error ? error.message : String(error)
		return { ok: false, content: "", error: `响应解析失败: ${message}` }
	}
}