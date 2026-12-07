import { describe, it, expect } from "vitest"
import {
	MiddlewarePipeline,
	createMiddlewarePipeline,
	createLoggingMiddleware,
	createErrorHandlingMiddleware,
	createTimingMiddleware,
} from "../middleware"
import type { AgentDefinition, AgentTask, Middleware, MiddlewareContext } from "../types"

function makeContext(): MiddlewareContext {
	const task: AgentTask = { id: "task-1", agentId: "agent-1", input: "test input" }
	const agent: AgentDefinition = { id: "agent-1", name: "Test Agent" }
	return {
		task,
		agent,
		state: {},
		timing: { startTime: Date.now() },
		errors: [],
		metadata: {},
	}
}

describe("MiddlewarePipeline", () => {
	it("should execute middlewares in order", async () => {
		const pipeline = new MiddlewarePipeline()
		const order: string[] = []

		const mw1: Middleware = async (_context, next) => {
			order.push("mw1-before")
			const result = await next()
			order.push("mw1-after")
			return result
		}
		const mw2: Middleware = async (_context, next) => {
			order.push("mw2-before")
			const result = await next()
			order.push("mw2-after")
			return result
		}

		pipeline.use(mw1)
		pipeline.use(mw2)

		await pipeline.execute(makeContext())

		expect(order).toEqual(["mw1-before", "mw2-before", "mw2-after", "mw1-after"])
	})

	it("should pass context through unchanged when no middlewares", async () => {
		const pipeline = new MiddlewarePipeline()
		const context = makeContext()
		const result = await pipeline.execute(context)
		expect(result).toBe(context)
	})

	it("should track middleware count", () => {
		const pipeline = new MiddlewarePipeline()
		expect(pipeline.getMiddlewareCount()).toBe(0)
		pipeline.use(async (ctx, next) => next())
		expect(pipeline.getMiddlewareCount()).toBe(1)
		pipeline.clear()
		expect(pipeline.getMiddlewareCount()).toBe(0)
	})

	it("should pass context transformations downstream", async () => {
		const pipeline = new MiddlewarePipeline()
		const seenByDownstream: string[] = []

		const transformer: Middleware = async (context, next) =>
			next({ ...context, metadata: { ...context.metadata, transformed: true } })
		const observer: Middleware = async (context, next) => {
			seenByDownstream.push(String(context.metadata.transformed))
			return next()
		}

		pipeline.use(transformer)
		pipeline.use(observer)

		const result = await pipeline.execute(makeContext())

		expect(result.metadata.transformed).toBe(true)
		// Downstream middleware must see the transformed context
		expect(seenByDownstream).toEqual(["true"])
	})

	it("should propagate errors to callers", async () => {
		const pipeline = new MiddlewarePipeline()
		pipeline.use(async () => {
			throw new Error("middleware failure")
		})

		await expect(pipeline.execute(makeContext())).rejects.toThrow("middleware failure")
	})
})

describe("built-in middlewares", () => {
	it("logging middleware should log start and completion", async () => {
		const logs: string[] = []
		const logger = (message: string) => logs.push(message)
		const mw = createLoggingMiddleware(logger)

		const context = makeContext()
		await mw(context, async () => context)

		expect(logs.length).toBe(2)
		expect(logs[0]).toContain("Starting task task-1")
		expect(logs[1]).toContain("Completed task task-1")
	})

	it("timing middleware should record duration", async () => {
		const mw = createTimingMiddleware()
		const context = makeContext()

		// Contract: next() takes no arguments; downstream context is closed over
		const result = await mw(context, async () => context)

		expect(result.timing.startTime).toBeGreaterThan(0)
		expect(result.timing.endTime).toBeGreaterThanOrEqual(result.timing.startTime)
		expect(result.timing.duration).toBeGreaterThanOrEqual(0)
	})

	it("timing middleware should record duration even when downstream throws", async () => {
		const mw = createTimingMiddleware()
		const context = makeContext()

		await expect(
			mw(context, async () => {
				throw new Error("downstream failure")
			}),
		).rejects.toThrow("downstream failure")

		expect(context.timing.endTime).toBeGreaterThanOrEqual(context.timing.startTime)
		expect(context.timing.duration).toBeGreaterThanOrEqual(0)
	})

	it("error handling middleware should record and rethrow", async () => {
		const mw = createErrorHandlingMiddleware()
		const context = makeContext()

		await expect(
			mw(context, async () => {
				throw new Error("boom")
			}),
		).rejects.toThrow("boom")

		expect(context.errors.length).toBe(1)
		expect(context.errors[0].message).toBe("boom")
	})
})

describe("factory function", () => {
	it("should create pipeline with middlewares", () => {
		const mw: Middleware = async (ctx, next) => next()
		const pipeline = createMiddlewarePipeline([mw, mw])
		expect(pipeline.getMiddlewareCount()).toBe(2)
	})

	it("should create empty pipeline", () => {
		const pipeline = createMiddlewarePipeline()
		expect(pipeline.getMiddlewareCount()).toBe(0)
	})
})