/**
 * Sub-Agent Profile Store
 * 
 * Persistence per the unified standard:
 * - Profiles (JSON, no secrets) live in globalState under one key
 * - API keys live in SecretStorage under `subagent.apiKey.<profileId>`
 * - The profile only records `apiKeyStored: boolean`
 */

import { randomUUID } from "node:crypto"
import type { SubAgentProfile, SubAgentProfileInput } from "./types"
import { ROLE_PRESETS } from "./roles"
import { defaultCapabilities, normalizeBaseUrl } from "../model-providers/detect"

const PROFILES_STATE_KEY = "octocode.subAgentProfiles"
/** Schema version for the persisted envelope (Qwen review: versioned profiles) */
export const PROFILE_SCHEMA_VERSION = 1

interface ProfileEnvelope {
	version: number
	profiles: SubAgentProfile[]
}

/** Minimal state-store interface (adapts vscode.Memento / globalState) */
export interface SubAgentStateStore {
	get<T>(key: string): T | undefined
	update(key: string, value: unknown): Promise<void>
}

/** Minimal secret-store interface (adapts vscode.SecretStorage) */
export interface SubAgentSecretStore {
	get(key: string): Promise<string | undefined>
	store(key: string, value: string): Promise<void>
	delete(key: string): Promise<void>
}

export function secretKeyForProfile(profileId: string): string {
	return `subagent.apiKey.${profileId}`
}

export class SubAgentProfileStore {
	constructor(
		private readonly state: SubAgentStateStore,
		private readonly secrets: SubAgentSecretStore,
	) {}

	/**
	 * Read profiles from the versioned envelope. Bare arrays written by older
	 * versions are migrated in place (version 1).
	 */
	private readProfiles(): SubAgentProfile[] {
		const raw = this.state.get<ProfileEnvelope | SubAgentProfile[] | undefined>(PROFILES_STATE_KEY)
		if (!raw) return []
		if (Array.isArray(raw)) {
			// Legacy unversioned array: treat as version 1
			return raw
		}
		if (raw.version !== PROFILE_SCHEMA_VERSION) {
			// Future migrations hook in here; unknown newer versions are ignored
			// defensively rather than crashing the panel.
			return Array.isArray(raw.profiles) ? raw.profiles : []
		}
		return Array.isArray(raw.profiles) ? raw.profiles : []
	}

	private async writeProfiles(profiles: SubAgentProfile[]): Promise<void> {
		const envelope: ProfileEnvelope = { version: PROFILE_SCHEMA_VERSION, profiles }
		await this.state.update(PROFILES_STATE_KEY, envelope)
	}

	/** List all stored profiles (newest first) */
	list(): SubAgentProfile[] {
		return [...this.readProfiles()].sort((a, b) => b.createdAt - a.createdAt)
	}

	get(profileId: string): SubAgentProfile | undefined {
		return this.list().find((profile) => profile.id === profileId)
	}

	/** Resolve the API key for a profile from SecretStorage */
	async getApiKey(profileId: string): Promise<string | undefined> {
		return this.secrets.get(secretKeyForProfile(profileId))
	}

	/**
	 * Create or update a profile.
	 * - Missing id creates a new profile
	 * - Non-empty `apiKey` replaces the stored secret; `clearApiKey` removes it
	 * - Role preset temperature applies only when the input does not override it
	 */
	async save(input: SubAgentProfileInput): Promise<SubAgentProfile> {
		const profiles = this.readProfiles()
		const existing = input.id ? profiles.find((profile) => profile.id === input.id) : undefined
		const preset = ROLE_PRESETS[input.role] ?? ROLE_PRESETS.executor

		const id = existing?.id ?? randomUUID()

		// API key lifecycle
		if (input.clearApiKey) {
			await this.secrets.delete(secretKeyForProfile(id))
		} else if (input.apiKey && input.apiKey.length > 0) {
			await this.secrets.store(secretKeyForProfile(id), input.apiKey)
		}

		const profile: SubAgentProfile = {
			id,
			name: input.name.trim() || preset.label,
			role: input.role,
			systemPrompt: (input.systemPrompt ?? "").trim(),
			connection: {
				baseUrl: normalizeBaseUrl(input.connection.baseUrl),
				modelName: input.connection.modelName.trim(),
				apiKeyRef: input.clearApiKey ? undefined : (input.apiKey || existing ? secretKeyForProfile(id) : undefined),
				apiFormat: input.connection.apiFormat ?? existing?.connection.apiFormat ?? "auto",
				toolCallFormat: input.connection.toolCallFormat ?? existing?.connection.toolCallFormat ?? "auto",
			},
			capabilities: {
				...defaultCapabilities(),
				// Role temperature is the default unless explicitly provided
				...(input.capabilities?.temperature === undefined ? { temperature: preset.temperature } : {}),
				...input.capabilities,
			},
			apiKeyStored: input.clearApiKey ? false : Boolean(input.apiKey) || Boolean(existing?.apiKeyStored),
			enabled: input.enabled ?? existing?.enabled ?? true,
			createdAt: existing?.createdAt ?? Date.now(),
		}

		const next = existing ? profiles.map((p) => (p.id === id ? profile : p)) : [...profiles, profile]
		await this.writeProfiles(next)
		return profile
	}

	async delete(profileId: string): Promise<void> {
		const profiles = this.readProfiles()
		await this.writeProfiles(profiles.filter((profile) => profile.id !== profileId))
		await this.secrets.delete(secretKeyForProfile(profileId))
	}
}