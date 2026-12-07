/**
 * useDeltaBatcher — rune-inspired streaming delta coalescing
 * 
 * Accumulates streaming deltas in a ref and flushes them to React state at
 * a fixed interval (default 40ms, matching the streaming-optimizer pattern).
 * This prevents per-token re-render storms: 100 deltas/second collapse into
 * ~25 state updates/second regardless of token arrival rate.
 */

import { useCallback, useEffect, useRef, useState } from "react"

const DEFAULT_FLUSH_MS = 40

export interface DeltaBatcher {
	/** Current batched text */
	text: string
	/** Append a delta (buffered; flushed on the interval) */
	append: (delta: string) => void
	/** Flush pending deltas immediately */
	flush: () => void
	/** Reset to empty (e.g. when starting a new message) */
	reset: () => void
}

export function useDeltaBatcher(flushMs = DEFAULT_FLUSH_MS): DeltaBatcher {
	const [text, setText] = useState("")
	const bufferRef = useRef("")
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	const flush = useCallback(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current)
			timerRef.current = null
		}
		if (bufferRef.current.length > 0) {
			const pending = bufferRef.current
			bufferRef.current = ""
			setText((current) => current + pending)
		}
	}, [])

	const append = useCallback(
		(delta: string) => {
			bufferRef.current += delta
			if (!timerRef.current) {
				timerRef.current = setTimeout(() => {
					timerRef.current = null
					flush()
				}, flushMs)
			}
		},
		[flush, flushMs],
	)

	const reset = useCallback(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current)
			timerRef.current = null
		}
		bufferRef.current = ""
		setText("")
	}, [])

	// Flush any pending buffer on unmount to avoid lost tails
	useEffect(() => {
		return () => {
			if (timerRef.current) {
				clearTimeout(timerRef.current)
			}
			if (bufferRef.current.length > 0) {
				const pending = bufferRef.current
				bufferRef.current = ""
				setText((current) => current + pending)
			}
		}
	}, [])

	return { text, append, flush, reset }
}