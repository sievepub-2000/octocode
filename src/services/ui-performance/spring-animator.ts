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
	 * Schedule the next animation frame
	 */
	private scheduleFrame(): void {
		if (typeof requestAnimationFrame !== "undefined") {
			this.animationFrameId = requestAnimationFrame((timestamp) => this.tick(timestamp))
		} else {
			// Fallback for non-browser environments (testing)
			setTimeout(() => this.tick(Date.now()), 16)
		}
	}

	/**
	 * Animation tick - update physics simulation
	 */
	private tick(timestamp: number): void {
		if (!this.isRunning) return

		if (this.lastTimestamp === null) {
			this.lastTimestamp = timestamp
			this.scheduleFrame()
			return
		}

		// Calculate delta time in seconds
		const dt = Math.min((timestamp - this.lastTimestamp) / 1000, 0.064) // Cap at ~60ms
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

		// Emit frame
		this.emitFrame()

		// Check if animation is complete
		const distanceToTarget = Math.abs(this.targetValue - this.currentValue)
		const isComplete = distanceToTarget < this.config.precision && Math.abs(this.velocity) < this.config.precision

		if (isComplete) {
			this.currentValue = this.targetValue
			this.velocity = 0
			this.stop()
			this.emitFrame() // Final frame with exact value
		} else {
			this.scheduleFrame()
		}
	}

	/**
	 * Emit animation frame to callback
	 */
	private emitFrame(): void {
		if (this.callback) {
			const frame: AnimationFrame = {
				value: this.currentValue,
				velocity: this.velocity,
				timestamp: Date.now(),
				complete: !this.isRunning,
			}
			this.callback(frame)
		}
	}
}

/**
 * Factory function to create a spring animator
 */
export function createSpringAnimator(config?: SpringConfig): SpringAnimator {
	return new SpringAnimator(config)
}