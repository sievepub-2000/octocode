/**
 * UI Performance Optimization Module
 * 
 * Implements rune-inspired optimizations:
 * - Live<T> bindings for high-frequency updates without view rebuild
 * - Spring-based analytic animations (physics instead of keyframes)
 * - Backdrop blur effects with GPU acceleration
 * - Data-oriented state management
 */

export { SpringAnimator, createSpringAnimator } from "./spring-animator"
export { LiveValue, createLiveValue } from "./live-value"
export type { SpringConfig, AnimationFrame, AnimationCallback, LiveValueSubscriber } from "./types"