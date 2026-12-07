/**
 * Sub-Agent Profile Editor — Claude-style configuration form
 * 
 * Role preset cards, model connection fields, one-click auto-detection,
 * and a collapsible advanced section for manual overrides (format, tool
 * calls, context window, temperature, max tokens).
 */

import { useCallback, useEffect, useRef, useState } from "react"
import type {
	SubAgentProfileView,
	SubAgentProfilePayload,
	SubAgentProbeReport,
	SubAgentRoleName,
} from "@roo-code/types"
import { vscode } from "../../utils/vscode"
import { claudeTokens, claudeClasses, serifStack, sansStack } from "./tokens"

const ROLE_OPTIONS: { role: SubAgentRoleName; label: string; description: string }[] = [
	{ role: "coder", label: "代码编写与错误修复", description: "编写代码、修复缺陷、重构与审查" },
	{ role: "planner", label: "规划调研分析总结", description: "任务规划、技术调研、方案分析与总结" },
	{ role: "executor", label: "日常工作执行", description: "日常任务、自动化操作与流程跟进" },
]

interface ProfileEditorProps {
	profile: SubAgentProfileView | null
	isDark: boolean
	onClose: () => void
}

export function ProfileEditor({ profile, isDark, onClose }: ProfileEditorProps) {
	const [name, setName] = useState("")
	const [role, setRole] = useState<SubAgentRoleName>("coder")
	const [modelName, setModelName] = useState("")
	const [baseUrl, setBaseUrl] = useState("")
	const [apiKey, setApiKey] = useState("")
	const [clearApiKey, setClearApiKey] = useState(false)
	const [systemPrompt, setSystemPrompt] = useState("")
	const [enabled, setEnabled] = useState(true)
	const [apiFormat, setApiFormat] = useState<"auto" | "openai" | "anthropic">("auto")
	const [toolCallFormat, setToolCallFormat] = useState<"auto" | "openai" | "anthropic" | "none">("auto")
	const [contextWindow, setContextWindow] = useState(0)
	const [temperature, setTemperature] = useState(0.3)
	const [maxTokens, setMaxTokens] = useState(0)
	const [showAdvanced, setShowAdvanced] = useState(false)
	const [probeState, setProbeState] = useState<"idle" | "probing">("idle")
	const [probeReport, setProbeReport] = useState<SubAgentProbeReport | null>(null)
	const probeRequestId = useRef("")

	useEffect(() => {
		if (profile) {
			setName(profile.name)
			setRole(profile.role)
			setModelName(profile.connection.modelName)
			setBaseUrl(profile.connection.baseUrl)
			setSystemPrompt(profile.systemPrompt)
			setEnabled(profile.enabled)
			setApiFormat(profile.connection.apiFormat ?? "auto")
			setToolCallFormat(profile.connection.toolCallFormat ?? "auto")
			setContextWindow(profile.capabilities.contextWindow ?? 0)
			setTemperature(profile.capabilities.temperature ?? 0.3)
			setMaxTokens(profile.capabilities.maxTokens ?? 0)
		} else {
			setName("")
			setRole("coder")
			setModelName("")
			setBaseUrl("")
			setSystemPrompt("")
			setEnabled(true)
			setApiFormat("auto")
			setToolCallFormat("auto")
			setContextWindow(0)
			setTemperature(0.3)
			setMaxTokens(0)
		}
		setApiKey("")
		setClearApiKey(false)
		setProbeReport(null)
		setProbeState("idle")
	}, [profile])

	useEffect(() => {
		const handler = (event: MessageEvent) => {
			const message = event.data as { type?: string; subagentProbe?: { requestId: string; report: SubAgentProbeReport } }
			if (message?.type === "subagentProbeResponse" && message.subagentProbe?.requestId === probeRequestId.current) {
				setProbeState("idle")
				setProbeReport(message.subagentProbe.report)
			}
		}
		window.addEventListener("message", handler)
		return () => window.removeEventListener("message", handler)
	}, [])

	const runProbe = useCallback(() => {
		const requestId = "probe-" + Date.now()
		probeRequestId.current = requestId
		setProbeState("probing")
		setProbeReport(null)
		vscode.postMessage({
			type: "subagentProbeRequest",
			subagentProbe: { requestId, baseUrl, apiKey: apiKey || undefined },
		} as Parameters<typeof vscode.postMessage>[0])
	}, [baseUrl, apiKey])

	const applySuggestions = useCallback(() => {
		if (!probeReport?.ok) return
		if (apiFormat === "auto" && probeReport.suggestedConnection.apiFormat) {
			setApiFormat(probeReport.suggestedConnection.apiFormat)
		}
		if (toolCallFormat === "auto" && probeReport.suggestedConnection.toolCallFormat) {
			setToolCallFormat(probeReport.suggestedConnection.toolCallFormat)
		}
		if (contextWindow === 0 && probeReport.suggestedCapabilities.contextWindow) {
			setContextWindow(probeReport.suggestedCapabilities.contextWindow)
		}
		if (probeReport.models.length > 0 && !modelName) {
			setModelName(probeReport.models[0])
		}
	}, [probeReport, apiFormat, toolCallFormat, contextWindow, modelName])

	const save = useCallback(() => {
		const payload: SubAgentProfilePayload = {
			id: profile?.id,
			name: name.trim() || ROLE_OPTIONS.find((r) => r.role === role)?.label || "子代理",
			role,
			systemPrompt: systemPrompt.trim(),
			connection: { baseUrl: baseUrl.trim(), modelName: modelName.trim(), apiFormat, toolCallFormat },
			apiKey: apiKey || undefined,
			clearApiKey: clearApiKey || undefined,
			capabilities: { contextWindow, supportsTools: toolCallFormat !== "none", temperature, maxTokens },
			enabled,
		}
		vscode.postMessage({ type: "subagentSaveProfile", subagentProfile: payload } as Parameters<typeof vscode.postMessage>[0])
		onClose()
	}, [profile, name, role, systemPrompt, baseUrl, modelName, apiFormat, toolCallFormat, apiKey, clearApiKey, contextWindow, temperature, maxTokens, enabled, onClose])

	const remove = useCallback(() => {
		if (profile) {
			vscode.postMessage({ type: "subagentDeleteProfile", subagentProfileId: profile.id } as Parameters<typeof vscode.postMessage>[0])
			onClose()
		}
	}, [profile, onClose])

	const canvas = isDark ? claudeTokens.surfaceDark : claudeTokens.canvas
	const card = isDark ? claudeTokens.surfaceDarkElevated : claudeTokens.surfaceCard
	const text = isDark ? claudeTokens.onDark : claudeTokens.ink
	const muted = isDark ? claudeTokens.onDarkSoft : claudeTokens.muted
	const hairline = isDark ? "#3a3833" : claudeTokens.hairline

	const inputStyle = {
		background: isDark ? claudeTokens.surfaceDarkSoft : "#ffffff",
		borderColor: hairline,
		color: text,
	} as const

	return (
		<div
			className="flex h-full flex-col overflow-y-auto"
			style={{ background: canvas, color: text, fontFamily: sansStack }}
			data-testid="subagent-profile-editor">
			<div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: "1px solid " + hairline }}>
				<h2 className="text-base" style={{ fontFamily: serifStack, color: text }}>
					{profile ? "编辑子代理" : "新建子代理"}
				</h2>
				<button type="button" className={claudeClasses.buttonSecondary} style={{ borderColor: hairline, color: muted }} onClick={onClose}>
					关闭
				</button>
			</div>

			<div className="flex flex-col gap-4 px-4 py-4">
				<div>
					<div className={claudeClasses.caption} style={{ color: muted, marginBottom: 6 }}>
						默认角色
					</div>
					<div className="flex flex-col gap-2">
						{ROLE_OPTIONS.map((option) => {
							const selected = role === option.role
							return (
								<button
									key={option.role}
									type="button"
									onClick={() => setRole(option.role)}
									className="rounded-xl border px-3 py-2 text-left transition-colors duration-150"
									style={{
										background: selected ? (isDark ? claudeTokens.surfaceDarkSoft : claudeTokens.surfaceSoft) : card,
										borderColor: selected ? claudeTokens.primary : hairline,
									}}>
									<div className="text-sm font-medium" style={{ color: text }}>
										{option.label}
									</div>
									<div className="text-xs" style={{ color: muted }}>
										{option.description}
									</div>
								</button>
							)
						})}
					</div>
				</div>

				<label className="flex flex-col gap-1">
					<span className={claudeClasses.caption} style={{ color: muted }}>
						名称
					</span>
					<input className={claudeClasses.input} style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：修复专家" />
				</label>

				<label className="flex flex-col gap-1">
					<span className={claudeClasses.caption} style={{ color: muted }}>
						模型名称
					</span>
					<input className={claudeClasses.input} style={inputStyle} value={modelName} onChange={(e) => setModelName(e.target.value)} placeholder="例如：qwen3-32b / glm53 / gpt-4o" />
				</label>

				<label className="flex flex-col gap-1">
					<span className={claudeClasses.caption} style={{ color: muted }}>
						模型地址
					</span>
					<input className={claudeClasses.input} style={inputStyle} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="例如：http://2.2.2.2:8000/v1" />
				</label>

				<label className="flex flex-col gap-1">
					<span className={claudeClasses.caption} style={{ color: muted }}>
						API Key {profile?.apiKeyStored ? "（已存储，留空保持不变）" : ""}
					</span>
					<input
						className={claudeClasses.input}
						style={inputStyle}
						type="password"
						value={apiKey}
						onChange={(e) => {
							setApiKey(e.target.value)
							setClearApiKey(false)
						}}
						placeholder={profile?.apiKeyStored ? "••••••••" : "sk-...（本地服务可留空）"}
					/>
					{profile?.apiKeyStored && (
						<label className="mt-1 flex items-center gap-2 text-xs" style={{ color: muted }}>
							<input type="checkbox" checked={clearApiKey} onChange={(e) => setClearApiKey(e.target.checked)} />
							清除已存储的 Key
						</label>
					)}
				</label>

				<div className="rounded-xl border p-3" style={{ borderColor: hairline, background: card }}>
					<div className="flex items-center justify-between">
						<div>
							<div className="text-sm font-medium" style={{ color: text }}>
								自动识别
							</div>
							<div className="text-xs" style={{ color: muted }}>
								探测接口格式、模型列表与能力建议
							</div>
						</div>
						<button
							type="button"
							className={claudeClasses.buttonPrimary}
							style={{ background: claudeTokens.primary }}
							onClick={runProbe}
							disabled={probeState === "probing" || !baseUrl.trim()}>
							{probeState === "probing" ? "探测中…" : "开始探测"}
						</button>
					</div>
					{probeReport && (
						<div className="mt-2 text-xs" style={{ color: probeReport.ok ? claudeTokens.success : claudeTokens.error }}>
							{probeReport.ok ? "✓ " + probeReport.notes.join("；") : "✗ " + (probeReport.error ?? "探测失败")}
							{probeReport.ok && probeReport.models.length > 0 && (
								<div className="mt-1" style={{ color: muted }}>
									模型：{probeReport.models.slice(0, 5).join("、")}
									{probeReport.models.length > 5 ? " …" : ""}
								</div>
							)}
							{probeReport.ok && (
								<button type="button" className="mt-1 underline" style={{ color: claudeTokens.primary }} onClick={applySuggestions}>
									应用建议（仅填充未手动配置的项）
								</button>
							)}
						</div>
					)}
				</div>

				<div className="rounded-xl border" style={{ borderColor: hairline, background: card }}>
					<button
						type="button"
						className="flex w-full items-center justify-between px-3 py-2 text-sm"
						style={{ color: text }}
						onClick={() => setShowAdvanced((current) => !current)}>
						<span>高级配置（手工覆盖）</span>
						<span style={{ color: muted }}>{showAdvanced ? "−" : "+"}</span>
					</button>
					{showAdvanced && (
						<div className="flex flex-col gap-3 px-3 pb-3">
							<label className="flex flex-col gap-1">
								<span className={claudeClasses.caption} style={{ color: muted }}>
									API 格式
								</span>
								<select className={claudeClasses.input} style={inputStyle} value={apiFormat} onChange={(e) => setApiFormat(e.target.value as typeof apiFormat)}>
									<option value="auto">自动</option>
									<option value="openai">OpenAI 兼容</option>
									<option value="anthropic">Anthropic</option>
								</select>
							</label>
							<label className="flex flex-col gap-1">
								<span className={claudeClasses.caption} style={{ color: muted }}>
									工具调用格式
								</span>
								<select className={claudeClasses.input} style={inputStyle} value={toolCallFormat} onChange={(e) => setToolCallFormat(e.target.value as typeof toolCallFormat)}>
									<option value="auto">自动</option>
									<option value="openai">OpenAI tools</option>
									<option value="anthropic">Anthropic tools</option>
									<option value="none">禁用</option>
								</select>
							</label>
							<label className="flex flex-col gap-1">
								<span className={claudeClasses.caption} style={{ color: muted }}>
									上下文大小（0 = 默认）
								</span>
								<input className={claudeClasses.input} style={inputStyle} type="number" min={0} value={contextWindow} onChange={(e) => setContextWindow(Number(e.target.value) || 0)} />
							</label>
							<label className="flex flex-col gap-1">
								<span className={claudeClasses.caption} style={{ color: muted }}>
									温度（{temperature.toFixed(2)}）
								</span>
								<input type="range" min={0} max={2} step={0.05} value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} />
							</label>
							<label className="flex flex-col gap-1">
								<span className={claudeClasses.caption} style={{ color: muted }}>
									最大输出 Token（0 = 默认）
								</span>
								<input className={claudeClasses.input} style={inputStyle} type="number" min={0} value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value) || 0)} />
							</label>
						</div>
					)}
				</div>

				<label className="flex items-center gap-2 text-sm" style={{ color: text }}>
					<input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
					启用该子代理
				</label>

				<label className="flex flex-col gap-1">
					<span className={claudeClasses.caption} style={{ color: muted }}>
						系统提示词（留空使用角色默认）
					</span>
					<textarea
						className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
						style={{ ...inputStyle, minHeight: 72, resize: "vertical" }}
						value={systemPrompt}
						onChange={(e) => setSystemPrompt(e.target.value)}
						placeholder="覆盖角色默认提示词…"
					/>
				</label>

				<div className="flex items-center justify-between gap-2 pt-1">
					{profile ? (
						<button type="button" className={claudeClasses.buttonSecondary} style={{ borderColor: claudeTokens.error, color: claudeTokens.error }} onClick={remove}>
							删除
						</button>
					) : (
						<span />
					)}
					<div className="flex gap-2">
						<button type="button" className={claudeClasses.buttonSecondary} style={{ borderColor: hairline, color: muted }} onClick={onClose}>
							取消
						</button>
						<button
							type="button"
							className={claudeClasses.buttonPrimary}
							style={{ background: claudeTokens.primary }}
							onClick={save}
							disabled={!baseUrl.trim() || !modelName.trim()}>
							保存
						</button>
					</div>
				</div>
			</div>
		</div>
	)
}