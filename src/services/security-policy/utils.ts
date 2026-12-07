/**
 * Security Policy Utilities
 * 
 * Provides command extraction and pattern matching functions.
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
 * - Word boundaries: "npm" does NOT match "npmx" or "ynpm"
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

	// Add word boundary check for patterns without wildcards
	const needsWordBoundary = !normalizedPattern.includes("*") && !normalizedPattern.includes("?")
	
	const regexStr = needsWordBoundary
		? `^\\b${escapedPattern}\\b`
		: `^${escapedPattern}`

	const regex = new RegExp(regexStr, "i")
	return regex.test(normalizedCommand)
}

/**
 * Check if a command widens access (e.g., network operations)
 * Network operations should NEVER be auto-approved without explicit user consent.
 * 
 * @param rawInput - Structured input from agent
 * @returns true if this command widens access
 */
export function widensAccess(rawInput: RawInput | undefined): boolean {
	if (!rawInput) return false
	
	// Explicit flag takes precedence
	if (rawInput.widens_access === true) {
		return true
	}

	// Check for network-related commands
	const command = extractCommandFromRawInput(rawInput)
	if (!command) return false

	const networkPatterns = [
		/^curl\b/i,
		/^wget\b/i,
		/^ssh\b/i,
		/^scp\b/i,
		/^ftp\b/i,
		/^nc\b/i,
		/^netcat\b/i,
		/^ping\b/i,
		/^telnet\b/i,
		/^http\.?/i,
		/^https\.?/i,
	]

	return networkPatterns.some((pattern) => pattern.test(command))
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