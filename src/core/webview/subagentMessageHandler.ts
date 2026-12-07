/**
 * Sub-Agent Message Handler
 * 
 * Handles webview sub-agent messages (ADR 0002): profile CRUD, provider
 * probing, and chat with streamed deltas. Follows the rulesMessageHandler
 * split pattern; state lives in per-provider singletons.
 */

import type { WebviewMessage } from "@roo-code/types"
import type { ClineProvider } from "./ClineProvider"
import {
	SubAgentProfileStore,
	SubAgentSessionManager,
	type SubAgentStateStore,
	type SubAgentSecretStore,
} from "../../services/subagents"
import { detectProvider } from "../../services/model-providers"

interface SubAgentServices {
	store: SubAgentProfileStore
	sessions: SubAgentSessionManager
}

const servicesByProvider = new WeakMap<ClineProvider, SubAgentServices>()

function getServices(provider: ClineProvider): SubAgentServices {
	let services = servicesByProvider.get(provider)
	if (!services) {
		const context = provider.context
		// VS Code APIs return Thenables; wrap into real Promises for the store
		const state: SubAgentStateStore = {
			get: <T>(key: string) => context.globalState.get<T>(key),
			update: async (key, value) => {
				await context.globalState.update(key, value)
			},
		}
		const secrets: SubAgentSecretStore = {
			get: async (key) => context.secrets.get(key),
			store: async (key, value) => {
				await context.secrets.store(key, value)
			},
			delete: async (key) => {
				await context.secrets.delete(key)
			},
		}
		const store = new SubAgentProfileStore(state, secrets)
		services = { store, sessions: new SubAgentSessionManager(store) }
		servicesByProvider.set(provider, services)
	}
	return services
}

export async function handleSubagentMessage(provider: ClineProvider, message: WebviewMessage): Promise<void> {
	const { store, sessions } = getServices(provider)

	switch (message.type) {
		case "subagentListRequest": {
			await provider.postMessageToWebview({
				type: "subagentListResponse",
				subagentProfiles: store.list(),
			})
			break
		}

		case "subagentSaveProfile": {
			if (!message.subagentProfile) {
				await provider.postMessageToWebview({
					type: "subagentChatResponse",
					subagentChatResponse: { profileId: "", content: "", error: "缺少 profile 数据" },
				})
				break
			}
			const profile = message.subagentProfile
			await store.save({
				id: profile.id,
				name: profile.name,
				role: profile.role,
				systemPrompt: profile.systemPrompt,
				connection: {
					baseUrl: profile.connection.baseUrl,
					modelName: profile.connection.modelName,
					apiFormat: profile.connection.apiFormat,
					toolCallFormat: profile.connection.toolCallFormat,
				},
				apiKey: profile.apiKey,
				clearApiKey: profile.clearApiKey,
				capabilities: profile.capabilities,
				enabled: profile.enabled,
			})
			await provider.postMessageToWebview({
				type: "subagentListResponse",
				subagentProfiles: store.list(),
			})
			break
		}

		case "subagentDeleteProfile": {
			if (message.subagentProfileId) {
				sessions.cancel(message.subagentProfileId)
				await store.delete(message.subagentProfileId)
			}
			await provider.postMessageToWebview({
				type: "subagentListResponse",
				subagentProfiles: store.list(),
			})
			break
		}

		case "subagentProbeRequest": {
			const probe = message.subagentProbe
			if (!probe) break
			const report = await detectProvider(probe.baseUrl, probe.apiKey)
			await provider.postMessageToWebview({
				type: "subagentProbeResponse",
				subagentProbe: { requestId: probe.requestId, report },
			})
			break
		}

		case "subagentChatRequest": {
			const profileId = message.subagentProfileId ?? ""
			const content = message.subagentMessage ?? ""

			const result = await sessions.send(profileId, content, {
				onDelta: (delta) => {
					void provider.postMessageToWebview({
						type: "subagentChatDelta",
						subagentChatDelta: { profileId, delta },
					})
				},
			})

			await provider.postMessageToWebview({
				type: "subagentChatResponse",
				subagentChatResponse: {
					profileId,
					content: result.content,
					error: result.error,
					cancelled: result.cancelled,
				},
			})
			break
		}

		case "subagentChatCancel": {
			if (message.subagentProfileId) {
				sessions.cancel(message.subagentProfileId)
			}
			break
		}

		case "subagentClearHistory": {
			if (message.subagentProfileId) {
				sessions.clearHistory(message.subagentProfileId)
			}
			break
		}
	}
}