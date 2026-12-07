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
	 * Execute the middleware pipeline
	 * 
	 * @param initialContext - Initial context to pass through pipeline
	 * @returns Final context after all middlewares have executed
	 */
	async execute(initialContext: MiddlewareContext): Promise<MiddlewareContext> {
		let context = initialContext

		// Build the chain of middlewares
		const chain = this.middlewares.reduceRight<() => Promise<MiddlewareContext>>(
			(next, middleware) => {
				return () => middleware(context, next)
			},
			async () => context, // Terminal handler
		)

		// Execute the chain
		context = await chain()

		return context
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
 * Create a middleware for timing metrics
 */
export function createTimingMiddleware(): Middleware {
	return async (context, next) => {
		context.timing.startTime = Date.now()

		const result = await next()

		context.timing.endTime = Date.now()
		context.timing.duration = context.timing.endTime - context.timing.startTime

		return result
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