import fs from "fs"
import os from "os"
import path from "path"
import * as vscode from "vscode"
import { closeMissingFileTabs, pruneMissingEditorsFromMemento } from "../restoreMissingEditors"

describe("restoreMissingEditors", () => {
	let root: string
	let output: { appendLine: ReturnType<typeof vi.fn> }

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), "octocode-restore-"))
		output = { appendLine: vi.fn() }
	})

	afterEach(() => {
		vi.restoreAllMocks()
		fs.rmSync(root, { recursive: true, force: true })
	})

	describe("closeMissingFileTabs", () => {
		it("closes tabs whose file is gone and keeps existing ones", async () => {
			const existing = path.join(root, "exists.ts")
			fs.writeFileSync(existing, "content")
			const missing = path.join(root, "gone.ts")

			const makeTab = (fsPath: string, dirty = false) => ({
				input: new vscode.TabInputText(vscode.Uri.file(fsPath)),
				isDirty: dirty,
				isPreview: false,
				label: path.basename(fsPath),
			})
			const kept = makeTab(existing)
			const stale = makeTab(missing)
			const dirtyStale = makeTab(missing, true)

			Object.defineProperty(vscode.window.tabGroups, "all", {
				configurable: true,
				value: [{ viewColumn: 1, tabs: [kept, stale, dirtyStale] }],
			})
			const closeSpy = vi.spyOn(vscode.window.tabGroups, "close").mockResolvedValue(true)

			const closed = closeMissingFileTabs(output as unknown as vscode.OutputChannel)

			expect(closed).toBe(1) // only the clean stale tab; dirty is preserved
			expect(closeSpy).toHaveBeenCalledTimes(1)
			expect(closeSpy).toHaveBeenCalledWith(stale, true)
		})

		it("never throws when tabGroups is unavailable", () => {
			Object.defineProperty(vscode.window, "tabGroups", {
				configurable: true,
				get() {
					throw new Error("no tab groups")
				},
			})
			expect(() => closeMissingFileTabs(output as unknown as vscode.OutputChannel)).not.toThrow()
		})
	})

	describe("pruneMissingEditorsFromMemento", () => {
		it("removes serialized entries for missing files and keeps the rest", async () => {
			const { DatabaseSync } = await import("node:sqlite")
			const existing = path.join(root, "keep.ts")
			fs.writeFileSync(existing, "x")
			const gone = path.join(root, "gone.ts")

			const fileEditor = (fsPath: string) => ({
				id: "workbench.editors.files.fileEditorInput",
				value: JSON.stringify({ resourceJSON: { fsPath } }),
			})
			const webviewEditor = {
				id: "workbench.editors.webviewInput",
				value: JSON.stringify({ viewType: "mainThreadWebview-octocode.TabPanelProvider" }),
			}

			const grid = {
				editorpart: {
					state: {
						serializedGrid: {
							root: {
								type: "branch",
								data: [
									{
										type: "leaf",
										data: {
											id: 100,
											locked: true,
											editors: [webviewEditor, fileEditor(existing), fileEditor(gone)],
										},
									},
									{
										type: "leaf",
										data: { id: 101, locked: false, editors: [fileEditor(gone)] },
									},
								],
							},
						},
					},
				},
			}

			const dbPath = path.join(root, "state.vscdb")
			const db = new DatabaseSync(dbPath)
			db.exec("CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)")
			db.prepare("INSERT INTO ItemTable (key, value) VALUES (?, ?)").run(
				"memento/workbench.parts.editor",
				JSON.stringify(grid),
			)
			db.close()

			const removed = pruneMissingEditorsFromMemento(root, output as unknown as vscode.OutputChannel)
			expect(removed).toBe(2)

			const db2 = new DatabaseSync(dbPath)
			const row = db2
				.prepare("SELECT value FROM ItemTable WHERE key = ?")
				.get("memento/workbench.parts.editor") as { value: Buffer }
			const parsed = JSON.parse(row.value.toString("utf8"))
			db2.close()

			const root2 = parsed.editorpart.state.serializedGrid.root
			expect(root2.data).toHaveLength(1) // the all-missing leaf is dropped entirely
			const editors = root2.data[0].data.editors
			expect(editors).toHaveLength(2) // webview + existing file
			expect(editors[0].id).toBe("workbench.editors.webviewInput")
			expect(JSON.parse(editors[1].value).resourceJSON.fsPath).toBe(existing)
		})

		it("returns 0 and does not throw when the database is missing", () => {
			expect(pruneMissingEditorsFromMemento(path.join(root, "nope"), output as unknown as vscode.OutputChannel)).toBe(0)
		})

		it("returns 0 when no entries reference missing files", async () => {
			const { DatabaseSync } = await import("node:sqlite")
			const existing = path.join(root, "keep.ts")
			fs.writeFileSync(existing, "x")
			const grid = {
				editorpart: {
					state: {
						serializedGrid: {
							root: {
								type: "branch",
								data: [
									{
										type: "leaf",
										data: {
											id: 1,
											locked: true,
											editors: [
												{
													id: "workbench.editors.files.fileEditorInput",
													value: JSON.stringify({ resourceJSON: { fsPath: existing } }),
												},
											],
										},
									},
								],
							},
						},
					},
				},
			}
			const dbPath = path.join(root, "state.vscdb")
			const db = new DatabaseSync(dbPath)
			db.exec("CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)")
			db.prepare("INSERT INTO ItemTable (key, value) VALUES (?, ?)").run(
				"memento/workbench.parts.editor",
				JSON.stringify(grid),
			)
			db.close()

			expect(pruneMissingEditorsFromMemento(root, output as unknown as vscode.OutputChannel)).toBe(0)
		})
	})
})