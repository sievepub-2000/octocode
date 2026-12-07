import * as fs from "fs"
import * as path from "path"
import * as vscode from "vscode"

/**
 * Restored editor tabs can outlive the files they point at.
 *
 * The workbench persists open editors in its memento and reopens every one of
 * them on startup. When a file was deleted meanwhile (temporary scripts, moved
 * projects), each stale tab fails with "无法找到文件，因此无法打开编辑器" —
 * a stream of error toasts that has nothing to do with OctoCode itself but is
 * experienced as part of starting the product.
 *
 * This runs during activation, before the window finishes opening, and closes
 * tabs whose target file no longer exists. Dirty tabs are never touched: an
 * unsaved buffer must survive even if its file is gone, and VS Code keeps it
 * in memory regardless.
 */

const FILE_EDITOR_INPUT = "workbench.editors.files.fileEditorInput"

interface SerializedEditor {
	id?: string
	value?: string
}

interface SerializedLeaf {
	type?: string
	data?: {
		locked?: boolean
		editors?: SerializedEditor[]
		[id: string]: unknown
	}
}

interface SerializedBranch {
	type?: string
	data?: SerializedNode[]
}

type SerializedNode = SerializedBranch | SerializedLeaf

function fileExists(fsPath: string): boolean {
	try {
		return fs.statSync(fsPath).isFile()
	} catch {
		return false
	}
}

/** Extract the fsPath from a serialized file editor input value, if any. */
function serializedEditorPath(editor: SerializedEditor): string | undefined {
	if (editor.id !== FILE_EDITOR_INPUT || typeof editor.value !== "string") return undefined
	try {
		const parsed = JSON.parse(editor.value) as { resourceJSON?: { fsPath?: string } }
		const fsPath = parsed.resourceJSON?.fsPath
		return typeof fsPath === "string" && fsPath.length > 0 ? fsPath : undefined
	} catch {
		return undefined
	}
}

/**
 * Closes every open editor tab whose file no longer exists on disk.
 *
 * Returns the number of tabs closed. Never throws: a failure here must not
 * block activation, and the workbench degrades gracefully (the error toast
 * appears) even if this cannot run.
 */
export function closeMissingFileTabs(outputChannel: vscode.OutputChannel): number {
	let closed = 0
	try {
		for (const group of vscode.window.tabGroups.all) {
			for (const tab of group.tabs) {
				if (tab.isDirty) continue
				const input = tab.input
				if (!(input instanceof vscode.TabInputText)) continue
				if (input.uri.scheme !== "file") continue
				if (fileExists(input.uri.fsPath)) continue
				closed += 1
				// Close the specific tab; fall back to closing the active editor.
				void Promise.resolve(vscode.window.tabGroups.close(tab, true)).catch(() => undefined)
			}
		}
		if (closed > 0) {
			outputChannel.appendLine(`[startup] Closed ${closed} editor tab(s) referencing missing files`)
		}
	} catch (error) {
		outputChannel.appendLine(`[startup] Missing-file tab cleanup skipped: ${String(error)}`)
	}
	return closed
}

/**
 * Prunes serialized editor state that references missing files.
 *
 * The workbench memento (`memento/workbench.parts.editor` in the workspace
 * state database) is the source tabs are restored from; closing live tabs is
 * not enough because the persisted grid is rewritten on shutdown from what is
 * open, but a crash or force-quit leaves the stale grid behind and the next
 * start replays it. This rewrites the stored grid in place, dropping entries
 * whose file is gone, so even a hard-killed session self-heals.
 *
 * `stateStoragePath` is the directory containing `state.vscdb` for the current
 * workspace (the extension's `workspaceState` backing store lives beside it).
 * Returns the number of pruned entries, or 0 when nothing was changed.
 */
export function pruneMissingEditorsFromMemento(
	stateStoragePath: string,
	outputChannel: vscode.OutputChannel,
): number {
	const dbPath = path.join(stateStoragePath, "state.vscdb")
	if (!fs.existsSync(dbPath)) return 0

	let removed = 0
	try {
		// node:sqlite is built into the Node.js runtime (v22.5+, stable in v24);
		// the extension host runs on Electron's Node, so no native dependency
		// needs bundling. The workbench may hold the database; a locked file is
		// tolerated and simply skipped — the live-tab cleanup covers that case.
		// eslint-disable-next-line @typescript-eslint/no-var-requires
		const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite")
		const db = new DatabaseSync(dbPath)
		try {
			const row = db
				.prepare("SELECT value FROM ItemTable WHERE key = ?")
				.get("memento/workbench.parts.editor") as { value?: Buffer | string } | undefined
			if (!row?.value) return 0
			const raw = typeof row.value === "string" ? row.value : row.value.toString("utf8")
			const parsed = JSON.parse(raw) as {
				editorpart?: { state?: { serializedGrid?: { root?: SerializedNode } } }
			}
			const root = parsed.editorpart?.state?.serializedGrid?.root
			if (!root) return 0

			const walk = (node: SerializedNode): void => {
				if (node.type === "branch" && Array.isArray((node as SerializedBranch).data)) {
					const branch = node as SerializedBranch
					const children = branch.data ?? []
					branch.data = children.filter((child) => {
						if (child.type === "leaf") {
							const leaf = child as SerializedLeaf
							const editors = leaf.data?.editors ?? []
							const kept = editors.filter((editor) => {
								const fsPath = serializedEditorPath(editor)
								if (fsPath && !fileExists(fsPath)) {
									removed += 1
									return false
								}
								return true
							})
							if (leaf.data) leaf.data.editors = kept
							// Keep the leaf when it still has editors or is locked (webview panes).
							return kept.length > 0 || leaf.data?.locked === true
						}
						walk(child)
						return true
					})
				}
			}
			walk(root)

			if (removed > 0) {
				const next = JSON.stringify(parsed)
				db.prepare("UPDATE ItemTable SET value = ? WHERE key = ?").run(
					next,
					"memento/workbench.parts.editor",
				)
				outputChannel.appendLine(
					`[startup] Pruned ${removed} persisted editor entr(y/ies) referencing missing files`,
				)
			}
		} finally {
			db.close()
		}
	} catch (error) {
		// A locked or unreadable database is normal while the workbench holds it;
		// the live-tab cleanup above covers the common case.
		outputChannel.appendLine(`[startup] Editor memento prune skipped: ${String(error)}`)
	}
	return removed
}