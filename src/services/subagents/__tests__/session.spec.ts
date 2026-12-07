import { describe, it, expect } from "vitest"
import { SubAgentSessionManager } from "../session"
import { SubAgentProfileStore, secretKeyForProfile, type SubAgentStateStore, type SubAgentSecretStore } from "../store"
import type { SubAgentProfile } from "../types"

function makeStores() {
	const stateMap = new Map<string, unknown>()
	const secretMap = new Map<string, string>()
	const state: SubAgentStateStore = {
		get: <T>(key: string) => stateMap.get(key) as T | undefined,
		update: async (key, value) => {
			stateMap.set(key, value)
		},
	}
	const secrets: SubAgentSecretStore = {
		get: async (key) => secretMap.get(key),
		store: async (key, value) => {
			secretMap.set(key, value)
		},
		delete: async (key) => {
			secretMap.delete(key)
		},
	}
	return { state, secrets, secretMap }
}

function makeFetch(reply: string): typeof fetch {
	return (async () =>
		new Response(JSON.stringify({ choices: [{ message: { content: reply } }] }), {
			status: 200,
			headers: { "Content-Type": "application/json" },
		})) as unknown as typeof fetch
}

async function makeManager(reply = "assistant reply") {
	const { state, secrets, secretMap } = makeStores()
	const store = new SubAgentProfileStore(state, secrets)
	const profile: SubAgentProfile = await store.save({
		name: "coder",
		role: "coder",
		connection: { baseUrl: "https://api.example.com/v1", modelName: "qwen3" },
		apiKey: "sk-test",
	})
	secretMap.set(secretKeyForProfile(profile.id), "sk-test")
	const manager = new SubAgentSessionManager(store, makeFetch(reply))
	return { manager, store, profile }
}

describe("SubAgentSessionManager", () => {
	it("should send a message and record bounded history", async () => {
		const { manager, profile } = await makeManager("hello back")

		const result = await manager.send(profile.id, "hi")

		expect(result.ok).toBe(true)
		expect(result.content).toBe("hello back")

		const history = manager.getHistory(profile.id)
		expect(history.length).toBe(2)
		expect(history[0]).toMatchObject({ role: "user", content: "hi" })
		expect(history[1]).toMatchObject({ role: "assistant", content: "hello back" })
	})

	it("should forward streamed deltas", async () => {
		const { state, secrets } = makeStores()
		const store = new SubAgentProfileStore(state, secrets)
		const profile = await store.save({
			name: "s",
			role: "coder",
			connection: { baseUrl: "https://x/v1", modelName: "m" },
		})

		const encoder = new TextEncoder()
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"par"}}]}\n\n'))
				controller.enqueue(encoder.encode("data: [DONE]\n\n"))
				controller.close()
			},
		})
		const fetchImpl = (async () =>
			new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } })) as unknown as typeof fetch

		const manager = new SubAgentSessionManager(store, fetchImpl)
		const deltas: string[] = []
		const result = await manager.send(profile.id, "go", { onDelta: (d) => deltas.push(d) })

		expect(result.content).toBe("par")
		expect(deltas).toEqual(["par"])
	})

	it("should fail for missing profiles", async () => {
		const { manager } = await makeManager()

		const missing = await manager.send("no-such-id", "hi")
		expect(missing.ok).toBe(false)
		expect(missing.error).toContain("不存在")
	})

	it("should reject empty messages", async () => {
		const { manager, profile } = await makeManager()
		const result = await manager.send(profile.id, "   ")
		expect(result.ok).toBe(false)
		expect(result.error).toContain("为空")
	})

	it("should reject concurrent sends for the same profile", async () => {
		const { manager, profile } = await makeManager()

		// First send is in flight; start both before awaiting to hit the guard
		const first = manager.send(profile.id, "one")
		const second = manager.send(profile.id, "two")

		const results = await Promise.all([first, second])
		expect(results.filter((r) => r.ok).length).toBe(1)
		expect(results.some((r) => r.error?.includes("正在处理"))).toBe(true)
	})

	it("should dispose sessions", async () => {
		const { manager, profile } = await makeManager()
		await manager.send(profile.id, "hi")
		expect(manager.getHistory(profile.id).length).toBe(2)

		manager.dispose()
		expect(manager.getHistory(profile.id).length).toBe(0)
		expect(manager.isBusy(profile.id)).toBe(false)
	})
})