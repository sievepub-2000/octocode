import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { SpringAnimator, createSpringAnimator } from "../spring-animator"
import type { AnimationFrame } from "../types"

describe("SpringAnimator", () => {
	beforeEach(() => {
		vi.useFakeTimers()
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	describe("animateTo", () => {
		it("should converge to target value", () => {
			const animator = new SpringAnimator({ stiffness: 100, damping: 20 })
			const frames: AnimationFrame[] = []
			animator.onAnimation((frame) => frames.push(frame))

			animator.animateTo(100)
			vi.advanceTimersByTime(10000)

			expect(animator.getCurrentValue()).toBeCloseTo(100, 2)
			expect(animator.isAnimating()).toBe(false)
			const lastFrame = frames[frames.length - 1]
			expect(lastFrame.complete).toBe(true)
			expect(lastFrame.value).toBeCloseTo(100, 2)
		})

		it("should jump directly with immediate mode", () => {
			const animator = new SpringAnimator()
			const frames: AnimationFrame[] = []
			animator.onAnimation((frame) => frames.push(frame))

			animator.animateTo(50, true)

			expect(animator.getCurrentValue()).toBe(50)
			expect(animator.isAnimating()).toBe(false)
			expect(frames.length).toBe(1)
			expect(frames[0].value).toBe(50)
			expect(frames[0].complete).toBe(true)
		})

		it("should redirect target mid-animation", () => {
			const animator = new SpringAnimator()
			animator.animateTo(100)
			vi.advanceTimersByTime(200)
			const midValue = animator.getCurrentValue()
			expect(midValue).toBeGreaterThan(0)
			expect(midValue).toBeLessThan(100)

			// Redirect to a new target
			animator.animateTo(200)
			vi.advanceTimersByTime(10000)

			expect(animator.getCurrentValue()).toBeCloseTo(200, 2)
		})
	})

	describe("stop and reset", () => {
		it("should freeze value on stop", () => {
			const animator = new SpringAnimator()
			animator.animateTo(100)
			vi.advanceTimersByTime(200)
			const frozenValue = animator.getCurrentValue()

			animator.stop()
			vi.advanceTimersByTime(10000)

			expect(animator.getCurrentValue()).toBe(frozenValue)
			expect(animator.isAnimating()).toBe(false)
		})

		it("should reset to initial state", () => {
			const animator = new SpringAnimator()
			animator.animateTo(100)
			vi.advanceTimersByTime(1000)

			animator.reset()

			expect(animator.getCurrentValue()).toBe(0)
			expect(animator.isAnimating()).toBe(false)

			// Advancing timers after reset must not change anything
			vi.advanceTimersByTime(1000)
			expect(animator.getCurrentValue()).toBe(0)
		})
	})

	describe("resilience", () => {
		it("should survive a throwing callback and keep animating", () => {
			const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
			const animator = new SpringAnimator({ stiffness: 100, damping: 20 })
			let frameCount = 0

			animator.onAnimation(() => {
				frameCount++
				if (frameCount === 2) {
					throw new Error("callback boom")
				}
			})

			animator.animateTo(100)
			vi.advanceTimersByTime(10000)

			// Animation completed despite the throwing callback
			expect(animator.isAnimating()).toBe(false)
			expect(animator.getCurrentValue()).toBeCloseTo(100, 2)
			expect(frameCount).toBeGreaterThan(2)
			expect(consoleSpy).toHaveBeenCalledWith("[SpringAnimator] Animation callback error:", expect.any(Error))
			consoleSpy.mockRestore()
		})
	})

	describe("factory function", () => {
		it("should create animator with defaults", () => {
			const animator = createSpringAnimator()
			expect(animator).toBeInstanceOf(SpringAnimator)
			expect(animator.getCurrentValue()).toBe(0)
		})

		it("should create animator with custom config", () => {
			const animator = createSpringAnimator({ stiffness: 200 })
			expect(animator).toBeInstanceOf(SpringAnimator)
		})
	})
})