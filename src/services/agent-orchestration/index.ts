/**
 * Agent Orchestration Module (MAF-inspired)
 * 
 * Multi-AI-agent cluster foundation based on Microsoft Agent Framework patterns:
 * - Graph-based workflow orchestration
 * - Middleware pipeline for cross-cutting concerns
 * - Declarative agent definitions
 * - Skills library for common tasks
 */

export { AgentOrchestrator, createAgentOrchestrator } from "./orchestrator"
export { MiddlewarePipeline, createMiddlewarePipeline } from "./middleware"
export type {
	AgentDefinition,
	AgentTask,
	WorkflowGraph,
	Middleware,
	MiddlewareContext,
	AgentClusterConfig,
} from "./types"