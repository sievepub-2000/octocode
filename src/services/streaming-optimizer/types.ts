/**
 * Streaming Optimizer Type Definitions
 */

/**
 * Configuration for streaming optimizer
 */
export interface StreamingConfig {
	/** Flush delay in milliseconds (default: 40ms) */
	flushDelayMs?: number
	/** Save coalescing window in milliseconds (default: 250ms) */
	saveCoalescingMs?: number
	/** Maximum batch size before forced flush (default: 100) */
	maxBatchSize?: number
	/** Enable debug logging */
	enableLogging?: boolean
}

/**
 * Batched update entry
 */
export interface BatchUpdate<T = unknown> {
	/** Unique update ID */
	id: string
	/** Update data */
	data: T
	/** Timestamp when queued */
	timestamp: number
	/** Whether this update has been flushed */
	flushed?: boolean
}

/**
 * Coalesced save entry
 */
export interface CoalescedSave {
	/** Save key (e.g., "task-123-history") */
	key: string
	/** Data to save */
	data: unknown
	/** Timestamp when queued */
	timestamp: number
	/** Number of times this save was coalesced */
	coalesceCount: number
}

/**
 * Flush result callback
 */
export type FlushCallback<T = unknown> = (updates: BatchUpdate<T>[]) => void | Promise<void>

/**
 * Save callback
 */
export type SaveCallback = (saves: CoalescedSave[]) => void | Promise<void>