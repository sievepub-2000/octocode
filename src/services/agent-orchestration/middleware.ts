/**
 * Middleware Pipeline for Agent Orchestration
 * 
 * Implements MAF-style middleware pipeline for cross-cutting concerns:
 * - Logging, metrics, error handling
 * - Authentication/authorization
 * - Rate limiting
 * - Caching
 */

import type { Middleware, MiddlewareContext } from "./types"

/**
 * Middleware Pipeline class
 */
export class MiddlewarePipeline {
	private middlewares: Middleware[] = []

	/**
	 * Add a middleware to the pipeline
	 */
	use(middleware: Middleware): void {
		this.middlewares.push(middleware)
	}

	/**
	 * Remove all middlewares
	 */
	clear(): void {
		this.middlewares = []
	}

	/**
	 * Get number of middlewares in pipeline
	 */
	getMiddlewareCount(): number {
		return this.middlewares.length
	}

	/**
	 * Execute the middleware pipeline.
	 * 
	 * Context flows through the chain via return values: a middleware that
	 * returns a transformed context passes it to downstream middlewares and
	 * becomes the result of execute().
	 * 
	 * @param initialContext - Initial context to pass through pipeline
	 * @returns Final context produced by the chain
	 */
	async execute(initialContext: MiddlewareContext): Promise<MiddlewareContext> {
		const dispatch = (index: number): ((ctx: MiddlewareContext) => Promise<MiddlewareContext>) => {
			if (index >= this.middlewares.length) {
				// Terminal handler: pass the context through unchanged
				return async (ctx) => ctx
			}
			const middleware = this.middlewares[index]
			// next(optionalCtx) lets a middleware transform the context for
			// downstream; the chain result flows back up through return values
			return (ctx) => middleware(ctx, (override) => dispatch(index + 1)(override ?? ctx))
		}

		return dispatch(0)(initialContext)
	}
}

/**
 * Create a middleware for logging
 */
export function createLoggingMiddleware(logger?: (message: string, data?: unknown) => void): Middleware {
	return async (context, next) => {
		const start = Date.now()
		const log = logger || console.log

		log(`[Agent Middleware] Starting task ${context.task.id}`)

		try {
			const result = await next()
			const duration = Date.now() - start

			log(`[Agent Middleware] Completed task ${context.task.id} in ${duration}ms`)

			return result
		} catch (error) {
			const duration = Date.now() - start
			log(`[Agent Middleware] Failed task ${context.task.id} after ${duration}ms:`, error)
			throw error
		}
	}
}

/**
 * Create a middleware for error handling
 */
export function createErrorHandlingMiddleware(): Middleware {
	return async (context, next) => {
		try {
			return await next()
		} catch (error) {
			context.errors.push(error instanceof Error ? error : new Error(String(error)))
			
			// Re-throw or handle gracefully based on policy
			throw error
		}
	}
}

/**
 * Create a middleware for timing metrics.
 * endTime/duration are recorded even when downstream throws, because
 * failed-task duration is exactly what monitoring needs most.
 */
export function createTimingMiddleware(): Middleware {
	return async (context, next) => {
		context.timing.startTime = Date.now()

		try {
			return await next()
		} finally {
			context.timing.endTime = Date.now()
			context.timing.duration = context.timing.endTime - context.timing.startTime
		}
	}
}

/**
 * Factory function to create a middleware pipeline
 */
export function createMiddlewarePipeline(middlewares?: Middleware[]): MiddlewarePipeline {
	const pipeline = new MiddlewarePipeline()
	
	if (middlewares) {
		for (const middleware of middlewares) {
			pipeline.use(middleware)
		}
	}

	return pipeline
}