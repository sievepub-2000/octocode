/**
 * Streaming Performance Optimizer Implementation
 * 
 * Batches high-frequency updates and coalesces saves to reduce overhead.
 * Callback delivery is asynchronous (microtask) and ordered: dispatches are
 * chained so a slow callback never lets a newer snapshot overtake an older one.
 */

import type { StreamingConfig, BatchUpdate, CoalescedSave, FlushCallback, SaveCallback } from "./types"

const DEFAULT_CONFIG = {
	flushDelayMs: 40,
	saveCoalescingMs: 250,
	maxBatchSize: 100,
	enableLogging: false,
} as const

/**
 * Streaming Optimizer class
 */
export class StreamingOptimizer {
	private readonly flushDelayMs: number
	private readonly saveCoalescingMs: number
	private readonly maxBatchSize: number
	private readonly enableLogging: boolean

	private updateQueue: BatchUpdate<unknown>[] = []
	private saveQueue: Map<string, CoalescedSave> = new Map()
	private flushTimer: NodeJS.Timeout | null = null
	private saveTimer: NodeJS.Timeout | null = null
	private flushCallback: FlushCallback | null = null
	private saveCallback: SaveCallback | null = null
	/** Serial dispatch chains guarantee callback ordering across flushes */
	private flushChain: Promise<void> = Promise.resolve()
	private saveChain: Promise<void> = Promise.resolve()
	private disposed = false

	constructor(config?: StreamingConfig) {
		// Filter undefined values so explicit `undefined` never clobbers defaults
		this.flushDelayMs = config?.flushDelayMs ?? DEFAULT_CONFIG.flushDelayMs
		this.saveCoalescingMs = config?.saveCoalescingMs ?? DEFAULT_CONFIG.saveCoalescingMs
		this.maxBatchSize = config?.maxBatchSize ?? DEFAULT_CONFIG.maxBatchSize
		this.enableLogging = config?.enableLogging ?? DEFAULT_CONFIG.enableLogging
	}

	/**
	 * Set the callback for flushed updates
	 */
	onFlush(callback: FlushCallback): void {
		if (this.disposed) return
		this.flushCallback = callback
	}

	/**
	 * Set the callback for coalesced saves
	 */
	onSave(callback: SaveCallback): void {
		if (this.disposed) return
		this.saveCallback = callback
	}

	/**
	 * Queue an update for batching.
	 * Updates are flushed after flushDelayMs or when maxBatchSize is reached.
	 * 
	 * @param id - Unique update identifier
	 * @param data - Update data
	 */
	queueUpdate<T>(id: string, data: T): void {
		if (this.disposed) return

		const update: BatchUpdate<unknown> = {
			id,
			data,
			timestamp: Date.now(),
		}

		this.updateQueue.push(update)

		if (this.enableLogging) {
			console.log(`[StreamingOptimizer] Queued update ${id}, queue size: ${this.updateQueue.length}`)
		}

		// Force flush if batch size exceeded
		if (this.updateQueue.length >= this.maxBatchSize) {
			this.flushUpdates()
			return
		}

		// Schedule flush if not already scheduled
		if (!this.flushTimer) {
			this.flushTimer = setTimeout(() => {
				this.flushUpdates()
			}, this.flushDelayMs)
		}
	}

	/**
	 * Queue a save for coalescing.
	 * Multiple saves with the same key within saveCoalescingMs are merged.
	 * 
	 * @param key - Save key (e.g., "task-123-history")
	 * @param data - Data to save
	 */
	queueSave(key: string, data: unknown): void {
		if (this.disposed) return

		const existing = this.saveQueue.get(key)

		if (existing) {
			// Coalesce: update existing entry
			existing.data = data
			existing.timestamp = Date.now()
			existing.coalesceCount++

			if (this.enableLogging) {
				console.log(`[StreamingOptimizer] Coalesced save ${key}, count: ${existing.coalesceCount}`)
			}
		} else {
			// New save entry
			this.saveQueue.set(key, {
				key,
				data,
				timestamp: Date.now(),
				coalesceCount: 1,
			})

			if (this.enableLogging) {
				console.log(`[StreamingOptimizer] Queued save ${key}`)
			}
		}

		// Schedule save if not already scheduled
		if (!this.saveTimer) {
			this.saveTimer = setTimeout(() => {
				this.flushSaves()
			}, this.saveCoalescingMs)
		}
	}

	/**
	 * Flush all pending updates immediately.
	 * Delivery to the callback is asynchronous (microtask) and ordered.
	 */
	flushUpdates(): void {
		if (this.flushTimer) {
			clearTimeout(this.flushTimer)
			this.flushTimer = null
		}

		if (this.updateQueue.length === 0) {
			return
		}

		const updates = [...this.updateQueue]
		this.updateQueue = []

		if (this.enableLogging) {
			console.log(`[StreamingOptimizer] Flushing ${updates.length} updates`)
		}

		if (!this.flushCallback) {
			console.warn(`[StreamingOptimizer] Flush triggered without onFlush callback; dropping ${updates.length} updates`)
			return
		}

		const callback = this.flushCallback
		// Serial chain guarantees dispatch order even if a callback is slow
		this.flushChain = this.flushChain
			.then(() => callback(updates))
			.catch((err) => {
				console.error("[StreamingOptimizer] Flush callback error:", err)
			})
	}

	/**
	 * Flush all pending saves immediately.
	 * Delivery to the callback is asynchronous (microtask) and ordered so an
	 * older snapshot can never overwrite a newer one.
	 */
	flushSaves(): void {
		if (this.saveTimer) {
			clearTimeout(this.saveTimer)
			this.saveTimer = null
		}

		if (this.saveQueue.size === 0) {
			return
		}

		const saves = Array.from(this.saveQueue.values())
		this.saveQueue.clear()

		if (this.enableLogging) {
			console.log(`[StreamingOptimizer] Flushing ${saves.length} saves`)
		}

		if (!this.saveCallback) {
			console.warn(`[StreamingOptimizer] Save flush triggered without onSave callback; dropping ${saves.length} saves`)
			return
		}

		const callback = this.saveCallback
		// Serial chain guarantees dispatch order even if a callback is slow
		this.saveChain = this.saveChain
			.then(() => callback(saves))
			.catch((err) => {
				console.error("[StreamingOptimizer] Save callback error:", err)
			})
	}

	/**
	 * Get current queue sizes (for testing/monitoring)
	 */
	getQueueSizes(): { updates: number; saves: number } {
		return {
			updates: this.updateQueue.length,
			saves: this.saveQueue.size,
		}
	}

	/**
	 * Clear all queues without flushing (for cleanup)
	 */
	clear(): void {
		if (this.flushTimer) {
			clearTimeout(this.flushTimer)
			this.flushTimer = null
		}
		if (this.saveTimer) {
			clearTimeout(this.saveTimer)
			this.saveTimer = null
		}
		this.updateQueue = []
		this.saveQueue.clear()
	}

	/**
	 * Dispose of resources. After disposal, queueing and callback registration
	 * are ignored. Already-dispatched callbacks may still complete.
	 */
	dispose(): void {
		this.disposed = true
		this.clear()
		this.flushCallback = null
		this.saveCallback = null
	}
}

/**
 * Factory function to create a streaming optimizer
 */
export function createStreamingOptimizer(config?: StreamingConfig): StreamingOptimizer {
	return new StreamingOptimizer(config)
}