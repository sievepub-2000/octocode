/**
 * Spring Animator - Physics-based animation using analytic springs
 * 
 * Based on rune framework patterns: replaces keyframe animations with
 * physics simulation for smoother, more natural motion.
 */

import type { SpringConfig, AnimationFrame, AnimationCallback } from "./types"

const DEFAULT_CONFIG: Required<SpringConfig> = {
	stiffness: 100,
	damping: 10,
	mass: 1,
	initialVelocity: 0,
	precision: 0.001,
}

/**
 * Spring Animator class for physics-based UI animations
 */
export class SpringAnimator {
	private config: Required<SpringConfig>
	private currentValue: number
	private targetValue: number
	private velocity: number
	private animationFrameId: number | null = null
	private fallbackTimerId: NodeJS.Timeout | null = null
	private lastTimestamp: number | null = null
	private callback: AnimationCallback | null = null
	private isRunning = false

	constructor(config?: SpringConfig) {
		this.config = { ...DEFAULT_CONFIG, ...config }
		this.currentValue = 0
		this.targetValue = 0
		this.velocity = this.config.initialVelocity
	}

	/**
	 * Set the callback for animation frames
	 */
	onAnimation(callback: AnimationCallback): void {
		this.callback = callback
	}

	/**
	 * Animate to a target value
	 * 
	 * @param target - Target value to animate to
	 * @param immediate - If true, skip animation and jump directly
	 */
	animateTo(target: number, immediate = false): void {
		this.targetValue = target

		if (immediate) {
			this.currentValue = target
			this.velocity = 0
			this.stop()
			this.emitFrame()
			return
		}

		if (!this.isRunning) {
			this.start()
		}
	}

	/**
	 * Get current animated value
	 */
	getCurrentValue(): number {
		return this.currentValue
	}

	/**
	 * Check if animation is currently running
	 */
	isAnimating(): boolean {
		return this.isRunning
	}

	/**
	 * Stop animation immediately
	 */
	stop(): void {
		this.isRunning = false
		this.lastTimestamp = null

		if (this.animationFrameId !== null) {
			cancelAnimationFrame(this.animationFrameId)
			this.animationFrameId = null
		}
		if (this.fallbackTimerId !== null) {
			clearTimeout(this.fallbackTimerId)
			this.fallbackTimerId = null
		}
	}

	/**
	 * Reset to initial state
	 */
	reset(): void {
		this.stop()
		this.currentValue = 0
		this.targetValue = 0
		this.velocity = this.config.initialVelocity
		this.lastTimestamp = null
	}

	/**
	 * Start the animation loop
	 */
	private start(): void {
		this.isRunning = true
		this.lastTimestamp = null
		this.scheduleFrame()
	}

	/**
	 * Schedule the next animation frame, tracking the handle so stop()
	 * can cancel it in either environment.
	 */
	private scheduleFrame(): void {
		if (typeof requestAnimationFrame !== "undefined") {
			this.animationFrameId = requestAnimationFrame((timestamp) => this.tick(timestamp))
		} else {
			// Fallback for non-browser environments (testing)
			this.fallbackTimerId = setTimeout(() => this.tick(Date.now()), 16)
		}
	}

	/**
	 * Animation tick - update physics simulation
	 */
	private tick(timestamp: number): void {
		if (!this.isRunning) return

		this.fallbackTimerId = null

		if (this.lastTimestamp === null) {
			this.lastTimestamp = timestamp
			this.scheduleFrame()
			return
		}

		// Delta time in seconds, capped for stability. Semi-implicit Euler
		// stays stable for dt < 2*sqrt(mass/stiffness); use half that bound
		// (also capped at 64ms) so high-stiffness configs cannot diverge.
		const stabilityBound = Math.sqrt(this.config.mass / this.config.stiffness)
		const maxDt = Math.min(0.064, stabilityBound * 0.5)
		const dt = Math.min((timestamp - this.lastTimestamp) / 1000, maxDt)
		this.lastTimestamp = timestamp

		// Spring physics: F = -kx - cv
		// a = F/m
		const displacement = this.currentValue - this.targetValue
		const springForce = -this.config.stiffness * displacement
		const dampingForce = -this.config.damping * this.velocity
		const acceleration = (springForce + dampingForce) / this.config.mass

		// Update velocity and position
		this.velocity += acceleration * dt
		this.currentValue += this.velocity * dt

		// Check if animation is complete
		const distanceToTarget = Math.abs(this.targetValue - this.currentValue)
		const isComplete = distanceToTarget < this.config.precision && Math.abs(this.velocity) < this.config.precision

		if (isComplete) {
			this.currentValue = this.targetValue
			this.velocity = 0
			this.isRunning = false
			// Emit final frame; a throwing callback must not leave isRunning stuck
			this.emitFrame()
			return
		}

		// Schedule next frame before emitting so a throwing callback
		// cannot kill the animation loop
		this.scheduleFrame()
		this.emitFrame()
	}

	/**
	 * Emit animation frame to callback. Errors are contained so they can
	 * never break the animation loop.
	 */
	private emitFrame(): void {
		if (!this.callback) return

		const frame: AnimationFrame = {
			value: this.currentValue,
			velocity: this.velocity,
			timestamp: Date.now(),
			complete: !this.isRunning,
		}

		try {
			this.callback(frame)
		} catch (error) {
			console.error("[SpringAnimator] Animation callback error:", error)
		}
	}
}

/**
 * Factory function to create a spring animator
 */
export function createSpringAnimator(config?: SpringConfig): SpringAnimator {
	return new SpringAnimator(config)
}