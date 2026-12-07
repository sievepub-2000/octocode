/**
 * Streaming Performance Optimizer
 * 
 * Implements batched updates and coalesced persistence based on OpenIDEA patterns:
 * - 40ms flush delay for batching updates
 * - 250ms save coalescing for persistence
 * - Reduces UI jank and I/O overhead during high-frequency agent updates
 */

export { StreamingOptimizer, createStreamingOptimizer } from "./optimizer"
export type { StreamingConfig, BatchUpdate, CoalescedSave, FlushCallback, SaveCallback } from "./types"