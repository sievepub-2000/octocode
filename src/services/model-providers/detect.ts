/**
 * Unified Provider Auto-Detection (single scheme system-wide)
 * 
 * Probes a model endpoint and infers connection settings so users can point
 * any mainstream model service at OctoCode with minimal input:
 * - OpenAI-compatible servers (/chat/completions): OpenAI, oMLX, llama.cpp
 *   server, vLLM, LM Studio, Ollama (OpenAI mode), Xinference, LocalAI, etc.
 * - Anthropic-format servers (/messages)
 * 
 * Detection order:
 * 1. GET {baseUrl}/models and {baseUrl}/v1/models — OpenAI-style listing
 * 2. Anthropic error-shape probe on POST {base}/v1/messages
 * 3. Model-name heuristics infer tool-call support and context hints
 * 4. Explicit server metadata (context_length) beats heuristics
 * 
 * All detected values are SUGGESTIONS; manual configuration always wins.
 */

import type { ApiFormat, ProbeReport, ProviderCapabilities, ToolCallFormat } from "./types"

/** Canonical probe timeout (defined once, system-wide) */
export const DEFAULT_PROBE_TIMEOUT_MS = 10_000

/** Heuristic table: model-name pattern -> capability hints */
const MODEL_HINTS: { pattern: RegExp; hints: { tools?: boolean; contextWindow?: number } }[] = [
	{ pattern: /^gpt-[45]/i, hints: { tools: true, contextWindow: 128_000 } },
	{ pattern: /^o[134]-/i, hints: { tools: true, contextWindow: 200_000 } },
	{ pattern: /claude/i, hints: { tools: true, contextWindow: 200_000 } },
	{ pattern: /^gemini/i, hints: { tools: true, contextWindow: 1_000_000 } },
	{ pattern: /^qwen3/i, hints: { tools: true, contextWindow: 131_072 } },
	{ pattern: /^qwen/i, hints: { tools: true, contextWindow: 32_768 } },
	{ pattern: /^glm-/i, hints: { tools: true, contextWindow: 131_072 } },
	{ pattern: /^deepseek/i, hints: { tools: true, contextWindow: 64_000 } },
	{ pattern: /^kimi/i, hints: { tools: true, contextWindow: 131_072 } },
	{ pattern: /^llama-[34]/i, hints: { tools: true, contextWindow: 131_072 } },
	{ pattern: /^mistral/i, hints: { tools: true, contextWindow: 32_768 } },
	{ pattern: /^phi-/i, hints: { tools: false, contextWindow: 4_096 } },
]

/** Canonical default capabilities (defined once, system-wide) */
export function defaultCapabilities(overrides?: Partial<ProviderCapabilities>): ProviderCapabilities {
	return {
		contextWindow: 0,
		// Tri-state: "auto" defers to detection; true/false are manual overrides
		supportsTools: "auto",
		temperature: 0.3,
		maxTokens: 0,
		...overrides,
	}
}

/** Normalize a user-entered base URL: trim, strip trailing slashes */
export function normalizeBaseUrl(baseUrl: string): string {
	return baseUrl.trim().replace(/\/+$/, "")
}

/**
 * Append /v1 when the URL path has no version segment.
 * Recognizes /v1, /v2, /v1beta, /api/v1 etc. as already-versioned.
 */
export function withApiVersion(baseUrl: string): string {
	return /\/v\d+[a-z0-9]*$/i.test(baseUrl) ? baseUrl : `${baseUrl}/v1`
}

function inferHintsFromModel(modelName: string): { tools?: boolean; contextWindow?: number } {
	for (const { pattern, hints } of MODEL_HINTS) {
		if (pattern.test(modelName)) {
			return hints
		}
	}
	return {}
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/**
 * Probe an endpoint and produce a canonical ProbeReport.
 * `fetchImpl` is injectable for tests.
 */
export async function detectProvider(
	baseUrl: string,
	apiKey: string | undefined,
	fetchImpl: FetchLike = fetch,
	timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<ProbeReport> {
	const normalized = normalizeBaseUrl(baseUrl)
	const notes: string[] = []

	if (!normalized) {
		return { ok: false, models: [], suggestedConnection: {}, suggestedCapabilities: {}, notes, error: "模型地址为空" }
	}

	const headers: Record<string, string> = {}
	if (apiKey) {
		headers.Authorization = `Bearer ${apiKey}`
	}

	// 1. OpenAI-compatible listing at {base}/models and {base}/v1/models
	const candidates = [`${normalized}/models`, `${withApiVersion(normalized)}/models`]
	for (const url of candidates) {
		try {
			const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
			if (!response.ok) continue

			const data = (await response.json()) as {
				data?: { id?: string; name?: string; context_length?: number; max_context_length?: number }[]
				models?: { id?: string; name?: string }[]
			}
			const models = (data.data ?? data.models ?? [])
				.map((entry) => entry.id ?? entry.name)
				.filter((id): id is string => typeof id === "string" && id.length > 0)

			notes.push(`检测到 OpenAI 兼容接口 (${url})`)
			if (models.length > 0) {
				notes.push(`发现 ${models.length} 个模型`)
			}

			const primary = models[0] ?? ""
			const hints = primary ? inferHintsFromModel(primary) : {}

			const suggestedConnection: ProbeReport["suggestedConnection"] = {
				apiFormat: "openai",
				toolCallFormat: hints.tools === false ? "none" : ("openai" satisfies ToolCallFormat),
			}
			const suggestedCapabilities: ProbeReport["suggestedCapabilities"] = {
				supportsTools: hints.tools ?? true,
			}
			if (hints.contextWindow) {
				suggestedCapabilities.contextWindow = hints.contextWindow
			}

			// Explicit server metadata beats heuristics
			const withContext = (data.data ?? []).find((m) => m.context_length || m.max_context_length)
			const explicitContext = withContext?.context_length ?? withContext?.max_context_length
			if (explicitContext) {
				suggestedCapabilities.contextWindow = explicitContext
				notes.push(`模型元数据报告上下文长度 ${explicitContext}`)
			}

			return { ok: true, apiFormat: "openai", models, suggestedConnection, suggestedCapabilities, notes }
		} catch (error) {
			// AbortSignal.timeout rejects with a DOMException (not an Error
			// subclass in all runtimes), so match on the name only
			if ((error as { name?: string } | null)?.name === "TimeoutError") {
				return { ok: false, models: [], suggestedConnection: {}, suggestedCapabilities: {}, notes, error: `探测超时（${timeoutMs}ms）` }
			}
			// Try the next candidate URL
		}
	}

	// 2. Anthropic error-shape probe
	try {
		const response = await fetchImpl(`${withApiVersion(normalized)}/messages`, {
			method: "POST",
			headers: {
				...headers,
				"x-api-key": apiKey ?? "",
				"anthropic-version": "2023-06-01",
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ model: "__probe__", max_tokens: 1, messages: [] }),
			signal: AbortSignal.timeout(timeoutMs),
		})
		if (response.status === 400 || response.status === 401) {
			const body = (await response.json().catch(() => null)) as { type?: string; error?: { type?: string } } | null
			// Anthropic error shape is {"type":"error","error":{"type":...}}.
			// OpenAI-compatible servers return {"error":{"type":...}} WITHOUT the
			// top-level type, so BOTH markers are required (tri-review B3 fix:
			// an OR here misclassified OpenAI servers as Anthropic).
			if (body?.type === "error" && body?.error?.type) {
				notes.push("检测到 Anthropic 格式接口")
				return {
					ok: true,
					apiFormat: "anthropic",
					models: [],
					suggestedConnection: { apiFormat: "anthropic", toolCallFormat: "anthropic" },
					// No hardcoded context window: server metadata / heuristics win
					// (tri-review B8 fix)
					suggestedCapabilities: { supportsTools: true },
					notes,
				}
			}
		}
	} catch {
		// fall through to failure
	}

	return {
		ok: false,
		models: [],
		suggestedConnection: {},
		suggestedCapabilities: {},
		notes,
		error: "无法识别接口格式：请确认地址可达，或手动选择 API 格式",
	}
}

/**
 * Resolve "auto" fields of a connection/capabilities pair against a probe
 * report. Manual values always win:
 * - apiFormat/toolCallFormat: non-"auto" values are kept as-is
 * - contextWindow: non-zero values are kept as-is
 * - supportsTools: "auto" defers to detection; true/false are kept as-is
 *   (tri-review B2 fix: detection may NEVER veto an explicit manual value)
 */
export function resolveAutoFields(
	connection: { apiFormat: ApiFormat | "auto"; toolCallFormat: ToolCallFormat | "auto" },
	capabilities: ProviderCapabilities,
	report: ProbeReport | undefined,
): { apiFormat: ApiFormat; toolCallFormat: ToolCallFormat; capabilities: ProviderCapabilities } {
	const suggestedConnection = report?.suggestedConnection ?? {}
	const suggestedCapabilities = report?.suggestedCapabilities ?? {}

	const apiFormat: ApiFormat =
		connection.apiFormat === "auto" ? (suggestedConnection.apiFormat ?? "openai") : connection.apiFormat

	const toolCallFormat: ToolCallFormat =
		connection.toolCallFormat === "auto"
			? (suggestedConnection.toolCallFormat ?? (suggestedCapabilities.supportsTools === false ? "none" : "openai"))
			: connection.toolCallFormat

	const supportsTools: boolean =
		capabilities.supportsTools === "auto" ? (suggestedCapabilities.supportsTools ?? true) : capabilities.supportsTools

	return {
		apiFormat,
		toolCallFormat,
		capabilities: {
			...capabilities,
			supportsTools,
			contextWindow: capabilities.contextWindow || suggestedCapabilities.contextWindow || 0,
		},
	}
}