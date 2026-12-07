import { describe, it, expect } from "vitest"
import { SubAgentProfileStore, secretKeyForProfile, type SubAgentStateStore, type SubAgentSecretStore } from "../store"
import { ROLE_PRESETS } from "../roles"
import type { SubAgentProfileInput } from "../types"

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

	return { state, secrets, stateMap, secretMap }
}

function baseInput(overrides?: Partial<SubAgentProfileInput>): SubAgentProfileInput {
	return {
		name: "测试代理",
		role: "coder",
		connection: { baseUrl: "https://api.example.com/v1", modelName: "qwen3" },
		...overrides,
	}
}

describe("SubAgentProfileStore", () => {
	it("should create a profile with role-default temperature", async () => {
		const { state, secrets } = makeStores()
		const store = new SubAgentProfileStore(state, secrets)

		const profile = await store.save(baseInput())

		expect(profile.id).toBeTruthy()
		expect(profile.connection.baseUrl).toBe("https://api.example.com/v1")
		expect(profile.connection.apiFormat).toBe("auto")
		// coder preset temperature is 0.2
		expect(profile.capabilities.temperature).toBe(ROLE_PRESETS.coder.temperature)
		expect(profile.enabled).toBe(true)
	})

	it("should keep manual temperature over role default", async () => {
		const { state, secrets } = makeStores()
		const store = new SubAgentProfileStore(state, secrets)

		const profile = await store.save(baseInput({ capabilities: { temperature: 0.9 } }))

		expect(profile.capabilities.temperature).toBe(0.9)
	})

	it("should store API keys in SecretStorage, never in the profile", async () => {
		const { state, secrets, secretMap } = makeStores()
		const store = new SubAgentProfileStore(state, secrets)

		const profile = await store.save(baseInput({ apiKey: "sk-secret-123" }))

		expect(profile.apiKeyStored).toBe(true)
		expect(secretMap.get(secretKeyForProfile(profile.id))).toBe("sk-secret-123")
		// The persisted profile JSON must not contain the key
		const persisted = JSON.stringify(store.list())
		expect(persisted).not.toContain("sk-secret-123")
	})

	it("should update an existing profile and keep its key when apiKey is empty", async () => {
		const { state, secrets, secretMap } = makeStores()
		const store = new SubAgentProfileStore(state, secrets)

		const created = await store.save(baseInput({ apiKey: "sk-keep" }))
		const updated = await store.save({ ...baseInput(), id: created.id, name: "改名了" })

		expect(updated.id).toBe(created.id)
		expect(updated.name).toBe("改名了")
		expect(secretMap.get(secretKeyForProfile(created.id))).toBe("sk-keep")
		expect(store.list().length).toBe(1)
	})

	it("should clear the API key on clearApiKey", async () => {
		const { state, secrets, secretMap } = makeStores()
		const store = new SubAgentProfileStore(state, secrets)

		const created = await store.save(baseInput({ apiKey: "sk-temp" }))
		await store.save({ ...baseInput(), id: created.id, clearApiKey: true })

		expect(secretMap.has(secretKeyForProfile(created.id))).toBe(false)
		expect(store.get(created.id)?.apiKeyStored).toBe(false)
	})

	it("should delete profile and its secret", async () => {
		const { state, secrets, secretMap } = makeStores()
		const store = new SubAgentProfileStore(state, secrets)

		const created = await store.save(baseInput({ apiKey: "sk-gone" }))
		await store.delete(created.id)

		expect(store.get(created.id)).toBeUndefined()
		expect(secretMap.has(secretKeyForProfile(created.id))).toBe(false)
	})

	it("should normalize baseUrl on save", async () => {
		const { state, secrets } = makeStores()
		const store = new SubAgentProfileStore(state, secrets)

		const profile = await store.save(baseInput({ connection: { baseUrl: "https://x.com/v1///", modelName: "m" } }))

		expect(profile.connection.baseUrl).toBe("https://x.com/v1")
	})
})