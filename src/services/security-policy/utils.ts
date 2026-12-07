/**
 * Security Policy Utilities
 * 
 * Provides command extraction, pattern matching, shell chaining detection,
 * and network access detection functions.
 */

import type { RawInput, CommandPattern } from "./types"

/**
 * Extract command from structured rawInput only.
 * Never extracts from free-text title or description fields.
 * 
 * @param rawInput - Structured input object from agent
 * @returns Extracted command string, or undefined if not found/invalid
 */
export function extractCommandFromRawInput(rawInput: RawInput | undefined): string | undefined {
	if (!rawInput || typeof rawInput !== "object") {
		return undefined
	}

	// Extract from structured command field, appending string args when present
	if (typeof rawInput.command === "string" && rawInput.command.trim().length > 0) {
		const base = rawInput.command.trim()
		if (Array.isArray(rawInput.args) && rawInput.args.length > 0) {
			const argStr = rawInput.args.filter((arg): arg is string => typeof arg === "string").join(" ")
			return argStr.length > 0 ? `${base} ${argStr}` : base
		}
		return base
	}

	// Fallback: reconstruct from args when no command field
	if (Array.isArray(rawInput.args) && rawInput.args.length > 0) {
		const argStr = rawInput.args.filter((arg): arg is string => typeof arg === "string").join(" ")
		if (argStr.length > 0) {
			return argStr
		}
	}

	return undefined
}

/**
 * Match a command against a glob/prefix pattern with word boundary rules.
 * 
 * Pattern syntax:
 * - "*" matches any sequence of characters
 * - "?" matches any single character
 * - Prefix matching: "git *" matches "git status", "git push"
 * - Word boundaries are applied only when the pattern starts/ends with a
 *   word character, so patterns beginning with non-word characters
 *   (e.g. ":(){:|:&};:") still match.
 * - Matching is case-insensitive.
 * 
 * @param command - Command string to match
 * @param pattern - Pattern string (e.g., "git *", "npm install")
 * @returns true if command matches pattern
 */
export function matchesPattern(command: string, pattern: string): boolean {
	// Normalize whitespace
	const normalizedCommand = command.trim().replace(/\s+/g, " ")
	const normalizedPattern = pattern.trim().replace(/\s+/g, " ")

	// Exact match
	if (normalizedCommand === normalizedPattern) {
		return true
	}

	// Convert glob pattern to regex
	// Escape special regex chars except * and ?
	const escapedPattern = normalizedPattern
		.replace(/[.+^${}()|[\]\\]/g, "\\$&") // Escape regex special chars
		.replace(/\*/g, ".*") // * -> .*
		.replace(/\?/g, ".") // ? -> .

	// Word boundaries only make sense when the pattern edge is a word char
	const needsLeadingBoundary = /^\w/.test(normalizedPattern)
	const needsTrailingBoundary = /\w$/.test(normalizedPattern)

	const prefix = needsLeadingBoundary ? "\\b" : "^"
	const suffix = needsTrailingBoundary ? "\\b" : "$"

	const regex = new RegExp(`^${prefix}${escapedPattern}${suffix}`, "i")
	return regex.test(normalizedCommand)
}

/**
 * Detect shell chaining / substitution metacharacters that can hide
 * additional commands behind a seemingly safe prefix. Includes command
 * substitution delimiters ($(...), backticks) so embedded commands are
 * split out for individual evaluation.
 */
export function hasShellChaining(command: string): boolean {
	return /&&|\|\||[;|&\n`()]/.test(command)
}

/**
 * Split a chained command into individual segments.
 * 
 * Splits on chaining operators and command-substitution boundaries while:
 * - respecting single/double quotes and backslash escapes
 * - treating `$(` substitutions as nested units: the text inside the
 *   parentheses is extracted and recursively split so payloads like
 *   `rm -rf $(echo /)` yield the inner command as its own segment
 *   (audit C3, GLM review — naive paren splitting hid the payload)
 * 
 * Falls back to the original command when no chaining is present.
 */
export function splitShellCommands(command: string): string[] {
	const segments: string[] = []

	const scan = (text: string): void => {
		let current = ""
		let quote: "'" | '"' | "`" | null = null
		let i = 0

		while (i < text.length) {
			const ch = text[i]

			// Backslash escape: consume the next character literally
			if (ch === "\\" && i + 1 < text.length) {
				current += ch + text[i + 1]
				i += 2
				continue
			}

			if (quote) {
				current += ch
				if (ch === quote) quote = null
				i++
				continue
			}

			if (ch === "'" || ch === '"' || ch === "`") {
				quote = ch
				current += ch
				i++
				continue
			}

			// Command substitution `$(`: close the current segment, then scan
			// the substitution body (balanced parens, quote-aware) recursively
			if (ch === "$" && text[i + 1] === "(") {
				segments.push(current)
				current = ""

				let depth = 1
				let body = ""
				let j = i + 2
				let bodyQuote: "'" | '"' | null = null
				while (j < text.length && depth > 0) {
					const bodyCh = text[j]
					if (bodyQuote) {
						body += bodyCh
						if (bodyCh === bodyQuote) bodyQuote = null
						j++
						continue
					}
					if (bodyCh === "'" || bodyCh === '"') {
						bodyQuote = bodyCh
						body += bodyCh
						j++
						continue
					}
					if (bodyCh === "(") depth++
					if (bodyCh === ")") {
						depth--
						if (depth === 0) break
					}
					body += bodyCh
					j++
				}
				scan(body)
				i = j + 1
				continue
			}

			if (";&|()\n".includes(ch)) {
				segments.push(current)
				current = ""
				i++
				continue
			}

			current += ch
			i++
		}

		segments.push(current)
	}

	scan(command)
	return segments.map((segment) => segment.trim()).filter((segment) => segment.length > 0)
}

/**
 * Network-related command patterns for widens_access detection.
 * Note: detection is heuristic and checks the first token (after stripping
 * common wrapper prefixes like sudo/xargs). Commands like `bash -c "wget ..."`
 * cannot be detected without executing them; callers should treat
 * unknown commands conservatively via the policy default decision.
 */
const NETWORK_COMMAND_PATTERNS: RegExp[] = [
	/^curl\b/i,
	/^wget\b/i,
	/^ssh\b/i,
	/^scp\b/i,
	/^ftp\b/i,
	/^nc\b/i,
	/^netcat\b/i,
	/^ping\b/i,
	/^telnet\b/i,
	/^https?:\/\//i,
	/^git\s+(push|fetch|pull|clone)\b/i,
	/^pip\d?\s+download\b/i,
	/^npm\s+(install|i)\b/i,
]

/**
 * Normalize a command for network detection by stripping wrappers that can
 * hide the real binary (audit C2, GLM review):
 * - environment assignments: `FOO=bar curl ...`
 * - wrapper commands and their flags/numeric args: sudo/doas/nohup/nice/setsid/time/env/xargs/command
 * - path prefixes on the binary: `/usr/bin/curl`, `./wget`
 */
export function normalizeForNetworkDetection(command: string): string {
	let effective = command.trim()

	// Strip leading environment assignments (VAR=value, quoted or not)
	effective = effective.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, "")

	const wrapperPattern =
		/^(?:sudo|doas|nohup|nice|setsid|timeout|time|env|xargs|command)(?:\s+(?:-{1,2}[A-Za-z][\w-]*(?:=\S*)?|\d+))*\s+/i

	let changed = true
	while (changed) {
		changed = false

		// Strip one round of wrapper prefixes (loop handles stacked wrappers)
		const strippedWrappers = effective.replace(wrapperPattern, "")
		if (strippedWrappers !== effective) {
			effective = strippedWrappers
			changed = true
		}

		// Reduce the binary to its basename (/usr/bin/curl -> curl, ./wget -> wget)
		const firstSpace = effective.indexOf(" ")
		const firstToken = firstSpace === -1 ? effective : effective.slice(0, firstSpace)
		if (firstToken.includes("/")) {
			const basename = firstToken.split("/").pop() || firstToken
			effective = basename + (firstSpace === -1 ? "" : effective.slice(firstSpace))
			changed = true
		}
	}

	return effective
}

/**
 * Check if a command widens access (e.g., network operations)
 * Network operations should NEVER be auto-approved without explicit user consent.
 * 
 * SECURITY NOTE: rawInput.widens_access is agent-supplied data and can lie.
 * An explicit `true` forces widening, but an explicit `false` does NOT
 * suppress heuristic detection — heuristics always run on a normalized form
 * of the command (wrappers, env assignments and path prefixes stripped).
 * 
 * LIMITATION (audit C4): the analyzer sees the joined command string, not the
 * executor's argv. If the executor runs argv-style (no shell), separator
 * characters inside args are literal data and segment analysis is
 * over-conservative (worst-wins keeps this safe, never a bypass). If the
 * executor builds a quoted shell string, analysis may over-block. Callers
 * needing exact semantics should pass structured argv to the executor.
 * 
 * @param rawInput - Structured input from agent
 * @returns true if this command widens access
 */
export function widensAccess(rawInput: RawInput | undefined): boolean {
	if (!rawInput) return false

	// Explicit true takes precedence (heuristic false cannot suppress detection)
	if (rawInput.widens_access === true) {
		return true
	}

	const command = extractCommandFromRawInput(rawInput)
	if (!command) return false

	const effective = normalizeForNetworkDetection(command)

	return NETWORK_COMMAND_PATTERNS.some((pattern) => pattern.test(effective))
}

/**
 * Find the first matching pattern for a command.
 * Returns the pattern with highest priority (first in list that matches).
 * 
 * @param command - Command string to match
 * @param patterns - Array of command patterns (ordered by priority)
 * @returns Matching pattern, or undefined if no match
 */
export function findMatchingPattern(
	command: string,
	patterns: CommandPattern[],
): CommandPattern | undefined {
	for (const pattern of patterns) {
		if (matchesPattern(command, pattern.pattern)) {
			return pattern
		}
	}
	return undefined
}