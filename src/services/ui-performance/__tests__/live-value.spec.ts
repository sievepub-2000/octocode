import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { LiveValue, createLiveValue } from "../live-value"

describe("LiveValue", () => {
	beforeEach(() => {
		vi.useFakeTimers()
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	describe("get and set", () => {
		it("should return initial value", () => {
			const lv = new LiveValue(42)
			expect(lv.get()).toBe(42)
		})

		it("should notify subscribers on change", () => {
			const lv = new LiveValue(0)
			const seen: number[] = []
			lv.subscribe((v) => seen.push(v))

			lv.set(1)
			lv.set(2)

			expect(seen).toEqual([1, 2])
			expect(lv.get()).toBe(2)
		})

		it("should not notify when value unchanged", () => {
			const lv = new LiveValue(5)
			const callback = vi.fn()
			lv.subscribe(callback)

			lv.set(5)

			expect(callback).not.toHaveBeenCalled()
		})

		it("should notify with force flag even when equal", () => {
			const lv = new LiveValue(5)
			const callback = vi.fn()
			lv.subscribe(callback)

			lv.set(5, true)

			expect(callback).toHaveBeenCalledTimes(1)
		})

		it("should use shallow equality for objects", () => {
			const lv = new LiveValue({ a: 1, b: 2 })
			const callback = vi.fn()
			lv.subscribe(callback)

			// Same shallow shape and values -> no notification
			lv.set({ a: 1, b: 2 })
			expect(callback).not.toHaveBeenCalled()

			// Different value -> notification
			lv.set({ a: 1, b: 3 })
			expect(callback).toHaveBeenCalledTimes(1)
		})
	})

	describe("subscribe management", () => {
		it("should unsubscribe correctly", () => {
			const lv = new LiveValue(0)
			const callback = vi.fn()
			const unsubscribe = lv.subscribe(callback)

			lv.set(1)
			unsubscribe()
			lv.set(2)

			expect(callback).toHaveBeenCalledTimes(1)
			expect(lv.getSubscriberCount()).toBe(0)
		})

		it("should isolate subscriber errors", () => {
			const lv = new LiveValue(0)
			const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
			const goodCallback = vi.fn()

			lv.subscribe(() => {
				throw new Error("subscriber error")
			})
			lv.subscribe(goodCallback)

			lv.set(1)

			// The healthy subscriber still receives the update
			expect(goodCallback).toHaveBeenCalledTimes(1)
			expect(consoleSpy).toHaveBeenCalledWith("[LiveValue] Subscriber error:", expect.any(Error))
			consoleSpy.mockRestore()
		})

		it("should clear all subscribers", () => {
			const lv = new LiveValue(0)
			lv.subscribe(vi.fn())
			lv.subscribe(vi.fn())

			expect(lv.getSubscriberCount()).toBe(2)
			lv.clearSubscribers()
			expect(lv.getSubscriberCount()).toBe(0)
		})
	})

	describe("batching", () => {
		it("should coalesce notifications in batch mode", () => {
			const lv = new LiveValue(0)
			const seen: number[] = []
			lv.subscribe((v) => seen.push(v))

			lv.enableBatching(50)
			lv.set(1)
			lv.set(2)
			lv.set(3)

			// Nothing delivered yet
			expect(seen).toEqual([])

			vi.advanceTimersByTime(50)

			// Only the latest value delivered
			expect(seen).toEqual([3])
		})

		it("should flush pending batch on disableBatching", () => {
			const lv = new LiveValue(0)
			const seen: number[] = []
			lv.subscribe((v) => seen.push(v))

			lv.enableBatching(1000)
			lv.set(1)
			lv.set(2)

			lv.disableBatching()

			expect(seen).toEqual([2])

			// Subsequent sets are immediate again
			lv.set(3)
			expect(seen).toEqual([2, 3])
		})
	})

	describe("equality regressions", () => {
		it("should detect Date value changes", () => {
			const lv = new LiveValue(new Date(1000))
			const callback = vi.fn()
			lv.subscribe(callback)

			lv.set(new Date(2000))
			expect(callback).toHaveBeenCalledTimes(1)

			// Equal timestamp -> no notification
			lv.set(new Date(2000))
			expect(callback).toHaveBeenCalledTimes(1)
		})

		it("should detect Map value changes", () => {
			const lv = new LiveValue(new Map([["a", 1]]))
			const callback = vi.fn()
			lv.subscribe(callback)

			lv.set(new Map([["a", 1]]))
			expect(callback).not.toHaveBeenCalled()

			lv.set(new Map([["a", 2]]))
			expect(callback).toHaveBeenCalledTimes(1)
		})

		it("should notify on same object reference (in-place mutation)", () => {
			const state = { count: 0 }
			const lv = new LiveValue(state)
			const callback = vi.fn()
			lv.subscribe(callback)

			state.count = 1
			lv.set(state)

			expect(callback).toHaveBeenCalledTimes(1)
		})

		it("should deliver synchronously with enableBatching(0)", () => {
			const lv = new LiveValue(0)
			const seen: number[] = []
			lv.subscribe((v) => seen.push(v))

			lv.enableBatching(0)
			lv.set(1)

			expect(seen).toEqual([1])
		})
	})

	describe("factory function", () => {
		it("should create live value with initial value", () => {
			const lv = createLiveValue("hello")
			expect(lv.get()).toBe("hello")
		})
	})
})