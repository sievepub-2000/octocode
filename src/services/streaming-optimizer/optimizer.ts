/**
 * Streaming Performance Optimizer Implementation
 * 
 * Batches high-frequency updates and coalesces saves to reduce overhead.
 */

import type { StreamingConfig, BatchUpdate, CoalescedSave, FlushCallback, SaveCallback } from "./types"

const DEFAULT_CONFIG: Required<StreamingConfig> = {
	flushDelayMs: 40,
	saveCoalescingMs: 250,
	maxBatchSize: 100,
	enableLogging: false,
}

/**
 * Streaming Optimizer class
 */
export class StreamingOptimizer {
	private config: Required<StreamingConfig>
	private updateQueue: BatchUpdate[] = []
	private saveQueue: Map<string, CoalescedSave> = new Map()
	private flushTimer: NodeJS.Timeout | null = null
	private saveTimer: NodeJS.Timeout | null = null
	private flushCallback: FlushCallback | null = null
	private saveCallback: SaveCallback | null = null

	constructor(config?: StreamingConfig) {
		this.config = { ...DEFAULT_CONFIG, ...config }
	}

	/**
	 * Set the callback for flushed updates
	 */
	onFlush(callback: FlushCallback): void {
		this.flushCallback = callback
	}

	/**
	 * Set the callback for coalesced saves
	 */
	onSave(callback: SaveCallback): void {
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
		const update: BatchUpdate<T> = {
			id,
			data,
			timestamp: Date.now(),
		}

		this.updateQueue.push(update as BatchUpdate)

		if (this.config.enableLogging) {
			console.log(`[StreamingOptimizer] Queued update ${id}, queue size: ${this.updateQueue.length}`)
		}

		// Force flush if batch size exceeded
		if (this.updateQueue.length >= this.config.maxBatchSize) {
			this.flushUpdates()
			return
		}

		// Schedule flush if not already scheduled
		if (!this.flushTimer) {
			this.flushTimer = setTimeout(() => {
				this.flushUpdates()
			}, this.config.flushDelayMs)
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
		const existing = this.saveQueue.get(key)

		if (existing) {
			// Coalesce: update existing entry
			existing.data = data
			existing.timestamp = Date.now()
			existing.coalesceCount++

			if (this.config.enableLogging) {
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

			if (this.config.enableLogging) {
				console.log(`[StreamingOptimizer] Queued save ${key}`)
			}
		}

		// Schedule save if not already scheduled
		if (!this.saveTimer) {
			this.saveTimer = setTimeout(() => {
				this.flushSaves()
			}, this.config.saveCoalescingMs)
		}
	}

	/**
	 * Flush all pending updates immediately.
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

		if (this.config.enableLogging) {
			console.log(`[StreamingOptimizer] Flushing ${updates.length} updates`)
		}

		if (this.flushCallback) {
			const callback = this.flushCallback
			// Wrap in a promise chain so synchronous throws are also caught
			Promise.resolve()
				.then(() => callback(updates))
				.catch((err) => {
					console.error("[StreamingOptimizer] Flush callback error:", err)
				})
		}
	}

	/**
	 * Flush all pending saves immediately.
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

		if (this.config.enableLogging) {
			console.log(`[StreamingOptimizer] Flushing ${saves.length} saves`)
		}

		if (this.saveCallback) {
			const callback = this.saveCallback
			// Wrap in a promise chain so synchronous throws are also caught
			Promise.resolve()
				.then(() => callback(saves))
				.catch((err) => {
					console.error("[StreamingOptimizer] Save callback error:", err)
				})
		}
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
	 * Dispose of resources
	 */
	dispose(): void {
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