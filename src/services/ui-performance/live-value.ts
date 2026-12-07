/**
 * Live Value - Reactive value binding for high-frequency updates
 * 
 * Based on rune's Live<T> pattern: enables 60-120Hz background-thread-driven
 * updates without requiring full view rebuilds. Subscribers are notified
 * only when values change, with optional batching.
 */

import type { LiveValueSubscriber } from "./types"

/**
 * Live Value class for reactive state management
 */
export class LiveValue<T> {
	private value: T
	private subscribers: Set<LiveValueSubscriber<T>> = new Set()
	private batchTimeout: NodeJS.Timeout | null = null
	private batchQueue: T[] = []
	private batchMode = false
	private batchDelayMs: number

	constructor(initialValue: T, batchDelayMs = 0) {
		this.value = initialValue
		this.batchDelayMs = batchDelayMs
	}

	/**
	 * Get the current value
	 */
	get(): T {
		return this.value
	}

	/**
	 * Set a new value and notify subscribers
	 * 
	 * @param newValue - New value
	 * @param force - If true, notify even if value hasn't changed (by reference)
	 */
	set(newValue: T, force = false): void {
		if (!force && this.isEqual(this.value, newValue)) {
			return
		}

		this.value = newValue

		if (this.batchMode) {
			this.queueBatchNotification(newValue)
		} else {
			this.notifySubscribers(newValue)
		}
	}

	/**
	 * Subscribe to value changes
	 * 
	 * @param callback - Callback function to call when value changes
	 * @returns Unsubscribe function
	 */
	subscribe(callback: LiveValueSubscriber<T>): () => void {
		this.subscribers.add(callback)

		// Return unsubscribe function
		return () => {
			this.subscribers.delete(callback)
		}
	}

	/**
	 * Enable batch mode - notifications will be coalesced
	 * 
	 * @param delayMs - Batch delay in milliseconds (default: 0 = immediate)
	 */
	enableBatching(delayMs = 0): void {
		this.batchMode = true
		this.batchDelayMs = delayMs
		this.batchQueue = []
	}

	/**
	 * Disable batch mode and flush pending notifications
	 */
	disableBatching(): void {
		this.batchMode = false

		if (this.batchTimeout) {
			clearTimeout(this.batchTimeout)
			this.batchTimeout = null
		}

		// Flush queued notifications
		if (this.batchQueue.length > 0) {
			const latestValue = this.batchQueue[this.batchQueue.length - 1]
			this.batchQueue = []
			this.notifySubscribers(latestValue)
		}
	}

	/**
	 * Remove all subscribers
	 */
	clearSubscribers(): void {
		this.subscribers.clear()
	}

	/**
	 * Get number of active subscribers
	 */
	getSubscriberCount(): number {
		return this.subscribers.size
	}

	/**
	 * Queue a batch notification
	 */
	private queueBatchNotification(value: T): void {
		this.batchQueue.push(value)

		if (!this.batchTimeout && this.batchDelayMs > 0) {
			this.batchTimeout = setTimeout(() => {
				this.flushBatch()
			}, this.batchDelayMs)
		}
	}

	/**
	 * Flush batched notifications
	 */
	private flushBatch(): void {
		if (this.batchTimeout) {
			clearTimeout(this.batchTimeout)
			this.batchTimeout = null
		}

		if (this.batchQueue.length === 0) {
			return
		}

		// Notify with the latest value only
		const latestValue = this.batchQueue[this.batchQueue.length - 1]
		this.batchQueue = []
		this.notifySubscribers(latestValue)
	}

	/**
	 * Notify all subscribers
	 */
	private notifySubscribers(value: T): void {
		for (const subscriber of this.subscribers) {
			try {
				subscriber(value)
			} catch (error) {
				console.error("[LiveValue] Subscriber error:", error)
			}
		}
	}

	/**
	 * Check if two values are equal (shallow comparison)
	 */
	private isEqual(a: T, b: T): boolean {
		if (a === b) return true

		// Handle primitives
		if (a == null || b == null) return false

		// Handle objects with shallow comparison
		if (typeof a === "object" && typeof b === "object") {
			const keysA = Object.keys(a as object)
			const keysB = Object.keys(b as object)

			if (keysA.length !== keysB.length) return false

			for (const key of keysA) {
				if (!(key in (b as object))) return false
				if ((a as Record<string, unknown>)[key] !== (b as Record<string, unknown>)[key]) {
					return false
				}
			}

			return true
		}

		return false
	}
}

/**
 * Factory function to create a live value
 */
export function createLiveValue<T>(initialValue: T, batchDelayMs = 0): LiveValue<T> {
	return new LiveValue(initialValue, batchDelayMs)
}