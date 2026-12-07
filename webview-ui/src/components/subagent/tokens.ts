/**
 * Claude Design Tokens (from the official Claude DESIGN.md, getdesign.md)
 * 
 * Warm-canvas editorial style: cream canvas, terracotta accent, serif
 * display headings, humanist sans body. Used by the Sub-Agent panel so the
 * full window-element set follows one consistent Claude-style system.
 */

export const claudeTokens = {
	// Colors (light)
	canvas: "#faf9f5",
	surfaceSoft: "#f5f0e8",
	surfaceCard: "#efe9de",
	ink: "#141413",
	body: "#3d3d3a",
	bodyStrong: "#252523",
	muted: "#6c6a64",
	mutedSoft: "#8e8b82",
	hairline: "#e6dfd8",
	hairlineSoft: "#ebe6df",
	primary: "#cc785c",
	primaryActive: "#a9583e",
	primaryDisabled: "#e6dfd8",
	onPrimary: "#ffffff",
	success: "#5db872",
	warning: "#d4a017",
	error: "#c64545",
	// Colors (dark)
	surfaceDark: "#181715",
	surfaceDarkElevated: "#252320",
	surfaceDarkSoft: "#1f1e1b",
	onDark: "#faf9f5",
	onDarkSoft: "#a09d96",
} as const

/** Serif display stack (Copernicus/Tiempos fallbacks) */
export const serifStack = "Copernicus, 'Source Serif 4', Georgia, 'Times New Roman', serif"

/** Humanist sans body stack (Styrene/Inter fallbacks) */
export const sansStack = "'Styrene B', StyreneB, Inter, system-ui, -apple-system, sans-serif"

/** Shared Tailwind class strings for the panel's core elements */
export const claudeClasses = {
	/** Primary CTA button: terracotta fill, white label, 8px radius */
	buttonPrimary:
		"inline-flex items-center justify-center gap-1.5 rounded-lg px-4 h-9 text-sm font-medium text-white transition-colors duration-150 hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed",
	/** Secondary button: transparent with warm hairline border */
	buttonSecondary:
		"inline-flex items-center justify-center gap-1.5 rounded-lg px-4 h-9 text-sm font-medium transition-colors duration-150 border hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed",
	/** Card surface */
	card: "rounded-xl border",
	/** Form input */
	input: "w-full rounded-lg border px-3 h-9 text-sm outline-none transition-colors duration-150 focus:opacity-90",
	/** Uppercase caption label */
	caption: "text-[11px] font-medium uppercase tracking-[0.08em]",
} as const