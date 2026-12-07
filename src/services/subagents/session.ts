/**
 * Sub-Agent Session Manager
 * 
 * One bounded chat session per profile. Sends user messages through the
 * shared model-providers client and streams deltas to the caller (which
 * forwards them to the webview message bridge). Supports cancellation.
 */

import type { ProviderChatResult } from "../model-providers/types"
import { chatCompletion, resolveAutoFields } from "../model-providers"
import type { SubAgentProfile, SubAgentChatMessage } from "./types"
import type { SubAgentProfileStore } from "./store"
import { ROLE_PRESETS } from "./roles"

/** Maximum retained messages per session (bounds memory) */
const MAX_HISTORY_MESSAGES = 40

export interface SubAgentSendCallbacks {
	onDelta?: (delta: string) => void
}

export class SubAgentSessionManager {
	private readonly sessions = new Map<string, SubAgentChatMessage[]>()
	private readonly inflight = new Map<string, AbortController>()

	constructor(
		private readonly store: SubAgentProfileStore,
		/** Injectable fetch for tests; defaults to global fetch */
		private readonly fetchImpl?: typeof fetch,
	) {}

	/** Chat history for a profile (empty when no session exists yet) */
	getHistory(profileId: string): SubAgentChatMessage[] {
		return this.sessions.get(profileId) ?? []
	}

	/** Clear a profile's session history */
	clearHistory(profileId: string): void {
		this.sessions.delete(profileId)
	}

	/** Cancel an in-flight request for a profile */
	cancel(profileId: string): void {
		this.inflight.get(profileId)?.abort()
		this.inflight.delete(profileId)
	}

	/** Whether a request is currently in flight for a profile */
	isBusy(profileId: string): boolean {
		return this.inflight.has(profileId)
	}

	/**
	 * Send a user message to a sub-agent and collect the reply.
	 * The assistant message is appended to the bounded session history.
	 */
	async send(profileId: string, message: string, callbacks?: SubAgentSendCallbacks): Promise<ProviderChatResult> {
		if (this.inflight.has(profileId)) {
			return { ok: false, content: "", error: "该子代理正在处理上一条消息，请先取消或等待完成" }
		}

		const profile = this.store.get(profileId)
		if (!profile) {
			return { ok: false, content: "", error: `子代理配置不存在: ${profileId}` }
		}
		if (!profile.enabled) {
			return { ok: false, content: "", error: "该子代理已禁用" }
		}

		const trimmed = message.trim()
		if (!trimmed) {
			return { ok: false, content: "", error: "消息为空" }
		}

		// Register the inflight marker synchronously BEFORE any await, so a
		// concurrent send cannot slip in during the first async gap
		const controller = new AbortController()
		this.inflight.set(profileId, controller)

		try {
			const apiKey = await this.store.getApiKey(profileId)

			// Qwen review: detect SecretStorage loss (apiKeyStored=true but no
			// secret) instead of silently sending unauthenticated requests
			if (profile.apiKeyStored && !apiKey) {
				return { ok: false, content: "", error: "API key 丢失（SecretStorage 中不存在），请在配置中重新输入" }
			}

			const { apiFormat, toolCallFormat, capabilities } = resolveAutoFields(
				profile.connection,
				profile.capabilities,
				undefined,
			)

			const history = this.sessions.get(profileId) ?? []
			const userMessage: SubAgentChatMessage = { role: "user", content: trimmed, timestamp: Date.now() }
			history.push(userMessage)

			const result = await chatCompletion({
				connection: profile.connection,
				apiKey,
				messages: history,
				systemPrompt: profile.systemPrompt || ROLE_PRESETS[profile.role]?.systemPrompt || "",
				capabilities,
				apiFormat,
				toolCallFormat,
				onDelta: callbacks?.onDelta,
				signal: controller.signal,
				fetchImpl: this.fetchImpl,
			})

			if (result.ok && result.content) {
				history.push({ role: "assistant", content: result.content, timestamp: Date.now() })
			}

			// Bound the history
			while (history.length > MAX_HISTORY_MESSAGES) {
				history.shift()
			}
			this.sessions.set(profileId, history)

			return result
		} finally {
			this.inflight.delete(profileId)
		}
	}

	/** Dispose all sessions and abort inflight requests */
	dispose(): void {
		for (const controller of this.inflight.values()) {
			controller.abort()
		}
		this.inflight.clear()
		this.sessions.clear()
	}
}