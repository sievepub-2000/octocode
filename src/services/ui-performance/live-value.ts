/**
 * Live Value - Reactive value binding for high-frequency updates
 * 
 * Based on rune's Live<T> pattern: enables 60-120Hz background-thread-driven
 * updates without requiring full view rebuilds. Subscribers are notified
 * only when values change, with optional batching.
 * 
 * Equality semantics:
 * - Primitives: strict equality
 * - Date/Map/Set: structural comparison (time / size + entries)
 * - Plain objects: shallow comparison of own keys
 * - Same object reference: always treated as changed, because in-place
 *   mutation followed by set(sameRef) is otherwise silently dropped
 */

import type { LiveValueSubscriber } from "./types"

/**
 * Live Value class for reactive state management
 */
export class LiveValue<T> {
	private value: T
	private subscribers: Set<LiveValueSubscriber<T>> = new Set()
	private batchTimeout: NodeJS.Timeout | null = null
	private batchedValue: { value: T } | null = null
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
	 * @param force - If true, notify even when the value compares equal
	 */
	set(newValue: T, force = false): void {
		if (!force && this.isEqual(this.value, newValue)) {
			return
		}

		this.value = newValue

		if (this.batchMode) {
			if (this.batchDelayMs <= 0) {
				// Zero-delay batching means immediate synchronous delivery
				this.notifySubscribers(newValue)
			} else {
				this.queueBatchNotification(newValue)
			}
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
	 * Enable batch mode - notifications are coalesced to the latest value.
	 * A delayMs of 0 (default) delivers notifications synchronously.
	 * 
	 * @param delayMs - Batch delay in milliseconds (default: 0 = immediate)
	 */
	enableBatching(delayMs = 0): void {
		// Cancel any pending batch from a previous window
		if (this.batchTimeout) {
			clearTimeout(this.batchTimeout)
			this.batchTimeout = null
		}
		this.batchedValue = null
		this.batchMode = true
		this.batchDelayMs = delayMs
	}

	/**
	 * Disable batch mode and flush any pending notification
	 */
	disableBatching(): void {
		this.batchMode = false

		if (this.batchTimeout) {
			clearTimeout(this.batchTimeout)
			this.batchTimeout = null
		}

		// Flush queued notification
		if (this.batchedValue) {
			const latestValue = this.batchedValue.value
			this.batchedValue = null
			this.notifySubscribers(latestValue)
		}
	}

	/**
	 * Remove all subscribers and cancel any pending batch notification
	 */
	clearSubscribers(): void {
		this.subscribers.clear()
		if (this.batchTimeout) {
			clearTimeout(this.batchTimeout)
			this.batchTimeout = null
		}
		this.batchedValue = null
	}

	/**
	 * Get number of active subscribers
	 */
	getSubscriberCount(): number {
		return this.subscribers.size
	}

	/**
	 * Queue a batch notification (only the latest value is retained)
	 */
	private queueBatchNotification(value: T): void {
		this.batchedValue = { value }

		if (!this.batchTimeout && this.batchDelayMs > 0) {
			this.batchTimeout = setTimeout(() => {
				this.flushBatch()
			}, this.batchDelayMs)
		}
	}

	/**
	 * Flush batched notification
	 */
	private flushBatch(): void {
		if (this.batchTimeout) {
			clearTimeout(this.batchTimeout)
			this.batchTimeout = null
		}

		if (!this.batchedValue) {
			return
		}

		// Notify with the latest value only
		const latestValue = this.batchedValue.value
		this.batchedValue = null
		this.notifySubscribers(latestValue)
	}

	/**
	 * Notify all subscribers. Errors in one subscriber never affect others.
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
	 * Compare two values for equality (see equality semantics in module header)
	 */
	private isEqual(a: T, b: T): boolean {
		if (a === b) {
			// Same reference: only trusted as unchanged for primitives.
			// Objects could have been mutated in place, so treat as changed.
			return typeof a !== "object" || a === null
		}

		if (a == null || b == null) return false

		// Date: compare by timestamp
		if (a instanceof Date || b instanceof Date) {
			return a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
		}

		// Map: compare size and entries
		if (a instanceof Map || b instanceof Map) {
			if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) return false
			for (const [key, value] of a) {
				if (!b.has(key) || !this.isEqual(value, b.get(key))) return false
			}
			return true
		}

		// Set: compare size and membership
		if (a instanceof Set || b instanceof Set) {
			if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) return false
			for (const value of a) {
				if (!b.has(value)) return false
			}
			return true
		}

		// Plain objects: shallow comparison
		if (typeof a === "object" && typeof b === "object") {
			const keysA = Object.keys(a)
			const keysB = Object.keys(b)

			if (keysA.length !== keysB.length) return false

			for (const key of keysA) {
				if (!Object.prototype.hasOwnProperty.call(b, key)) return false
				const valueA = (a as Record<string, unknown>)[key] as T
				const valueB = (b as Record<string, unknown>)[key] as T
				if (!this.isEqual(valueA, valueB)) {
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