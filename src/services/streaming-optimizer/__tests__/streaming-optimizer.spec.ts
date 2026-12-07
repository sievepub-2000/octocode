import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { StreamingOptimizer, createStreamingOptimizer } from "../optimizer"
import type { BatchUpdate, CoalescedSave } from "../types"

describe("StreamingOptimizer", () => {
	beforeEach(() => {
		vi.useFakeTimers()
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	describe("batching updates", () => {
		it("should batch multiple updates within flush delay", async () => {
			const optimizer = new StreamingOptimizer({ flushDelayMs: 40 })
			const flushed: BatchUpdate[] = []

			optimizer.onFlush((updates) => {
				flushed.push(...updates)
			})

			optimizer.queueUpdate("u1", { data: 1 })
			optimizer.queueUpdate("u2", { data: 2 })
			optimizer.queueUpdate("u3", { data: 3 })

			expect(optimizer.getQueueSizes().updates).toBe(3)

			await vi.advanceTimersByTimeAsync(40)

			expect(flushed.length).toBe(3)
			expect(optimizer.getQueueSizes().updates).toBe(0)
		})

		it("should force flush when max batch size reached", async () => {
			const optimizer = new StreamingOptimizer({ maxBatchSize: 3, flushDelayMs: 1000 })
			const flushed: BatchUpdate[] = []

			optimizer.onFlush((updates) => {
				flushed.push(...updates)
			})

			optimizer.queueUpdate("u1", {})
			optimizer.queueUpdate("u2", {})
			optimizer.queueUpdate("u3", {}) // This should trigger immediate flush

			// Callback delivery is async (promise-wrapped); let microtasks drain
			await vi.advanceTimersByTimeAsync(0)

			expect(flushed.length).toBe(3)
			expect(optimizer.getQueueSizes().updates).toBe(0)
		})

		it("should not flush if queue is empty", () => {
			const optimizer = new StreamingOptimizer()
			const flushCallback = vi.fn()

			optimizer.onFlush(flushCallback)
			optimizer.flushUpdates()

			expect(flushCallback).not.toHaveBeenCalled()
		})
	})

	describe("coalescing saves", () => {
		it("should coalesce saves with same key", async () => {
			const optimizer = new StreamingOptimizer({ saveCoalescingMs: 250 })
			const saved: CoalescedSave[] = []

			optimizer.onSave((saves) => {
				saved.push(...saves)
			})

			optimizer.queueSave("task-1", { version: 1 })
			optimizer.queueSave("task-1", { version: 2 })
			optimizer.queueSave("task-1", { version: 3 })

			expect(optimizer.getQueueSizes().saves).toBe(1)

			await vi.advanceTimersByTimeAsync(250)

			expect(saved.length).toBe(1)
			expect(saved[0].coalesceCount).toBe(3)
			expect(saved[0].data).toEqual({ version: 3 })
		})

		it("should keep different keys separate", async () => {
			const optimizer = new StreamingOptimizer({ saveCoalescingMs: 250 })
			const saved: CoalescedSave[] = []

			optimizer.onSave((saves) => {
				saved.push(...saves)
			})

			optimizer.queueSave("task-1", { data: "a" })
			optimizer.queueSave("task-2", { data: "b" })

			await vi.advanceTimersByTimeAsync(250)

			expect(saved.length).toBe(2)
		})

		it("should not save if queue is empty", () => {
			const optimizer = new StreamingOptimizer()
			const saveCallback = vi.fn()

			optimizer.onSave(saveCallback)
			optimizer.flushSaves()

			expect(saveCallback).not.toHaveBeenCalled()
		})
	})

	describe("lifecycle", () => {
		it("should clear queues on dispose", () => {
			const optimizer = new StreamingOptimizer()

			optimizer.queueUpdate("u1", {})
			optimizer.queueSave("s1", {})

			expect(optimizer.getQueueSizes().updates).toBe(1)
			expect(optimizer.getQueueSizes().saves).toBe(1)

			optimizer.dispose()

			expect(optimizer.getQueueSizes().updates).toBe(0)
			expect(optimizer.getQueueSizes().saves).toBe(0)
		})

		it("should handle callbacks that throw errors", async () => {
			const optimizer = new StreamingOptimizer({ flushDelayMs: 10 })
			const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

			optimizer.onFlush(() => {
				throw new Error("Callback error")
			})

			optimizer.queueUpdate("u1", {})
			
			await vi.advanceTimersByTimeAsync(10)

			expect(consoleSpy).toHaveBeenCalledWith(
				"[StreamingOptimizer] Flush callback error:",
				expect.any(Error),
			)

			consoleSpy.mockRestore()
		})
	})

	describe("factory function", () => {
		it("should create optimizer with default config", () => {
			const optimizer = createStreamingOptimizer()
			expect(optimizer).toBeInstanceOf(StreamingOptimizer)
		})

		it("should create optimizer with custom config", () => {
			const optimizer = createStreamingOptimizer({ flushDelayMs: 100 })
			expect(optimizer).toBeInstanceOf(StreamingOptimizer)
		})
	})
})
