/**
 * Sub-Agent Panel — right-side conversational surface (Claude design style)
 * 
 * Agent selector, chat I/O window with rune-style 40ms delta batching,
 * cancel/clear controls, and an embedded profile editor. Users control
 * sub-agents directly through this conversation surface.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { SubAgentProfileView } from "@roo-code/types"
import { vscode } from "../../utils/vscode"
import { claudeTokens, claudeClasses, serifStack, sansStack } from "./tokens"
import { useDeltaBatcher } from "./useDeltaBatcher"
import { ProfileEditor } from "./ProfileEditor"

interface ChatEntry {
	role: "user" | "assistant"
	content: string
}

const COLLAPSE_KEY = "octocode.subagentPanel.collapsed"

function useIsDark(): boolean {
	const [isDark, setIsDark] = useState(
		() => document.body.classList.contains("vscode-dark") || document.body.classList.contains("vscode-high-contrast"),
	)
	useEffect(() => {
		const observer = new MutationObserver(() => {
			setIsDark(document.body.classList.contains("vscode-dark") || document.body.classList.contains("vscode-high-contrast"))
		})
		observer.observe(document.body, { attributes: true, attributeFilter: ["class"] })
		return () => observer.disconnect()
	}, [])
	return isDark
}

export function SubAgentPanel() {
	const isDark = useIsDark()
	const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === "1")
	const [profiles, setProfiles] = useState<SubAgentProfileView[]>([])
	const [selectedId, setSelectedId] = useState("")
	const [histories, setHistories] = useState<Record<string, ChatEntry[]>>({})
	const [input, setInput] = useState("")
	const [busy, setBusy] = useState(false)
	const [editorOpen, setEditorOpen] = useState(false)
	const [editingProfile, setEditingProfile] = useState<SubAgentProfileView | null>(null)
	const streamBatcher = useDeltaBatcher()
	const scrollRef = useRef<HTMLDivElement>(null)

	const selectedProfile = useMemo(
		() => profiles.find((p) => p.id === selectedId) ?? profiles.find((p) => p.enabled) ?? profiles[0] ?? null,
		[profiles, selectedId],
	)
	const history = selectedProfile ? (histories[selectedProfile.id] ?? []) : []

	const toggleCollapsed = useCallback(() => {
		setCollapsed((current) => {
			localStorage.setItem(COLLAPSE_KEY, current ? "0" : "1")
			return !current
		})
	}, [])

	// Request the profile list on mount
	useEffect(() => {
		vscode.postMessage({ type: "subagentListRequest" } as Parameters<typeof vscode.postMessage>[0])
	}, [])

	// Listen for host messages
	useEffect(() => {
		const handler = (event: MessageEvent) => {
			const message = event.data as {
				type?: string
				subagentProfiles?: SubAgentProfileView[]
				subagentChatDelta?: { profileId: string; delta: string }
				subagentChatResponse?: { profileId: string; content: string; error?: string; cancelled?: boolean }
			}
			if (!message?.type) return

			if (message.type === "subagentListResponse" && message.subagentProfiles) {
				setProfiles(message.subagentProfiles)
			}

			if (message.type === "subagentChatDelta" && message.subagentChatDelta?.delta) {
				streamBatcher.append(message.subagentChatDelta.delta)
			}

			if (message.type === "subagentChatResponse" && message.subagentChatResponse) {
				const { profileId, content, error, cancelled } = message.subagentChatResponse
				streamBatcher.flush()
				setBusy(false)
				if (profileId) {
					setHistories((current) => {
						const entries = current[profileId] ?? []
						const finalContent = content || (error ? "⚠️ " + error : cancelled ? "（已取消）" : "")
						if (!finalContent) return current
						return { ...current, [profileId]: [...entries, { role: "assistant", content: finalContent }] }
					})
				}
			}
		}
		window.addEventListener("message", handler)
		return () => window.removeEventListener("message", handler)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	// Auto-scroll on new content
	useEffect(() => {
		const node = scrollRef.current
		if (node) node.scrollTop = node.scrollHeight
	}, [history.length, streamBatcher.text])

	const send = useCallback(() => {
		const text = input.trim()
		if (!text || !selectedProfile || busy) return
		setInput("")
		setBusy(true)
		streamBatcher.reset()
		setHistories((current) => ({
			...current,
			[selectedProfile.id]: [...(current[selectedProfile.id] ?? []), { role: "user", content: text }],
		}))
		vscode.postMessage({
			type: "subagentChatRequest",
			subagentProfileId: selectedProfile.id,
			subagentMessage: text,
		} as Parameters<typeof vscode.postMessage>[0])
	}, [input, selectedProfile, busy, streamBatcher])

	const cancel = useCallback(() => {
		if (selectedProfile) {
			vscode.postMessage({ type: "subagentChatCancel", subagentProfileId: selectedProfile.id } as Parameters<typeof vscode.postMessage>[0])
		}
		setBusy(false)
	}, [selectedProfile])

	const openEditor = useCallback((profile: SubAgentProfileView | null) => {
		setEditingProfile(profile)
		setEditorOpen(true)
	}, [])

	// Theme-aware palette
	const canvas = isDark ? claudeTokens.surfaceDark : claudeTokens.canvas
	const card = isDark ? claudeTokens.surfaceDarkElevated : "#ffffff"
	const userBubble = isDark ? claudeTokens.surfaceDarkSoft : claudeTokens.surfaceSoft
	const assistantBubble = isDark ? claudeTokens.surfaceDarkElevated : claudeTokens.surfaceCard
	const text = isDark ? claudeTokens.onDark : claudeTokens.ink
	const muted = isDark ? claudeTokens.onDarkSoft : claudeTokens.muted
	const hairline = isDark ? "#3a3833" : claudeTokens.hairline

	if (collapsed) {
		return (
			<div
				className="flex h-full items-start justify-center border-l py-3"
				style={{ width: 40, borderColor: hairline, background: canvas }}
				data-testid="subagent-panel-collapsed">
				<button
					type="button"
					title="展开子代理面板"
					className="rounded-lg px-1 py-2 text-xs"
					style={{ color: muted, writingMode: "vertical-rl", fontFamily: sansStack }}
					onClick={toggleCollapsed}>
					子代理
				</button>
			</div>
		)
	}

	return (
		<div
			className="flex h-full min-h-0 flex-col border-l"
			style={{ width: 360, borderColor: hairline, background: canvas, fontFamily: sansStack, color: text }}
			data-testid="subagent-panel">
			<div className="flex items-center justify-between gap-2 px-3 py-2" style={{ borderBottom: "1px solid " + hairline }}>
				<h2 className="text-sm font-medium" style={{ fontFamily: serifStack, color: text }}>
					子代理
				</h2>
				<div className="flex items-center gap-1">
					<button
						type="button"
						title="新建子代理"
						className="rounded-lg px-2 py-1 text-xs"
						style={{ background: claudeTokens.primary, color: claudeTokens.onPrimary }}
						onClick={() => openEditor(null)}>
						+ 新建
					</button>
					<button
						type="button"
						title="收起面板"
						className="rounded-lg px-2 py-1 text-xs"
						style={{ color: muted }}
						onClick={toggleCollapsed}>
						≫
					</button>
				</div>
			</div>

			<div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: "1px solid " + hairline }}>
				<select
					className="h-8 flex-1 rounded-lg border px-2 text-sm outline-none"
					style={{ background: card, borderColor: hairline, color: text }}
					value={selectedProfile?.id ?? ""}
					onChange={(e) => setSelectedId(e.target.value)}>
					{profiles.length === 0 && <option value="">（暂无子代理）</option>}
					{profiles.map((profile) => (
						<option key={profile.id} value={profile.id} disabled={!profile.enabled}>
							{profile.name}
							{profile.enabled ? "" : "（已停用）"}
						</option>
					))}
				</select>
				{selectedProfile && (
					<button
						type="button"
						title="编辑当前子代理"
						className="rounded-lg border px-2 py-1 text-xs"
						style={{ borderColor: hairline, color: muted }}
						onClick={() => openEditor(selectedProfile)}>
						配置
					</button>
				)}
			</div>

			{editorOpen ? (
				<div className="min-h-0 flex-1">
					<ProfileEditor profile={editingProfile} isDark={isDark} onClose={() => setEditorOpen(false)} />
				</div>
			) : (
				<>
					<div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
						{history.length === 0 && !busy && (
							<div className="mt-8 text-center text-xs" style={{ color: muted }}>
								{selectedProfile ? "发送消息开始与「" + selectedProfile.name + "」对话" : "先创建一个子代理"}
							</div>
						)}
						<div className="flex flex-col gap-2">
							{history.map((entry, index) => (
								<div
									key={index}
									className="max-w-[85%] rounded-xl px-3 py-2 text-sm"
									style={{
										alignSelf: entry.role === "user" ? "flex-end" : "flex-start",
										background: entry.role === "user" ? userBubble : assistantBubble,
										border: "1px solid " + hairline,
										color: text,
										whiteSpace: "pre-wrap",
									}}>
									{entry.content}
								</div>
							))}
							{busy && streamBatcher.text && (
								<div
									className="max-w-[85%] rounded-xl px-3 py-2 text-sm"
									style={{
										alignSelf: "flex-start",
										background: assistantBubble,
										border: "1px solid " + hairline,
										color: text,
										whiteSpace: "pre-wrap",
									}}>
									{streamBatcher.text}
									<span className="ml-1 inline-block animate-pulse" style={{ color: claudeTokens.primary }}>
										▍
									</span>
								</div>
							)}
							{busy && !streamBatcher.text && (
								<div className="text-xs" style={{ color: muted }}>
									思考中…
								</div>
							)}
						</div>
					</div>

					<div className="flex items-end gap-2 px-3 py-2" style={{ borderTop: "1px solid " + hairline }}>
						<textarea
							className="max-h-32 min-h-9 flex-1 rounded-lg border px-3 py-2 text-sm outline-none"
							style={{ background: card, borderColor: hairline, color: text, resize: "none" }}
							rows={1}
							value={input}
							placeholder={selectedProfile ? "对「" + selectedProfile.name + "」说…" : "请先创建子代理"}
							disabled={!selectedProfile || busy}
							onChange={(e) => setInput(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && !e.shiftKey) {
									e.preventDefault()
									send()
								}
							}}
						/>
						{busy ? (
							<button type="button" className={claudeClasses.buttonSecondary} style={{ borderColor: claudeTokens.error, color: claudeTokens.error }} onClick={cancel}>
								取消
							</button>
						) : (
							<button
								type="button"
								className={claudeClasses.buttonPrimary}
								style={{ background: claudeTokens.primary }}
								disabled={!selectedProfile || !input.trim()}
								onClick={send}>
								发送
							</button>
						)}
						{selectedProfile && history.length > 0 && (
							<button
								type="button"
								title="清空对话"
								className="rounded-lg border px-2 py-1 text-xs"
								style={{ borderColor: hairline, color: muted }}
								onClick={() => {
									vscode.postMessage({
										type: "subagentClearHistory",
										subagentProfileId: selectedProfile.id,
									} as Parameters<typeof vscode.postMessage>[0])
									setHistories((current) => ({ ...current, [selectedProfile.id]: [] }))
								}}>
								清屏
							</button>
						)}
					</div>
				</>
			)}
		</div>
	)
}