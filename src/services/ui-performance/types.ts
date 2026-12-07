/**
 * UI Performance Type Definitions
 */

/**
 * Spring configuration for physics-based animations
 */
export interface SpringConfig {
	/** Stiffness (default: 100) */
	stiffness?: number
	/** Damping (default: 10) */
	damping?: number
	/** Mass (default: 1) */
	mass?: number
	/** Initial velocity (default: 0) */
	initialVelocity?: number
	/** Precision threshold - animation stops when close enough (default: 0.001) */
	precision?: number
}

/**
 * Animation frame data
 */
export interface AnimationFrame {
	/** Current value */
	value: number
	/** Current velocity */
	velocity: number
	/** Timestamp */
	timestamp: number
	/** Whether animation is complete */
	complete: boolean
}

/**
 * Animation callback
 */
export type AnimationCallback = (frame: AnimationFrame) => void

/**
 * Live value subscriber
 */
export type LiveValueSubscriber<T> = (value: T) => void