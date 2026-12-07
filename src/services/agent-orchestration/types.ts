/**
 * Agent Orchestration Type Definitions (MAF-inspired)
 */

/**
 * Agent definition - declarative configuration
 */
export interface AgentDefinition {
	/** Unique agent ID */
	id: string
	/** Agent name/type */
	name: string
	/** System prompt or instructions */
	systemPrompt?: string
	/** Available tools/skills */
	tools?: string[]
	/** Maximum iterations */
	maxIterations?: number
	/** Timeout in milliseconds */
	timeoutMs?: number
	/** Metadata */
	metadata?: Record<string, unknown>
}

/**
 * Agent task execution request
 */
export interface AgentTask {
	/** Task ID */
	id: string
	/** Agent ID to execute */
	agentId: string
	/** User input/prompt */
	input: string
	/** Context data */
	context?: Record<string, unknown>
	/** Whether this is a continuation */
	isContinuation?: boolean
	/** Parent task ID (for sub-agents) */
	parentTaskId?: string
}

/**
 * Workflow graph node
 */
export interface WorkflowNode {
	/** Node ID */
	id: string
	/** Agent ID to execute at this node */
	agentId: string
	/** Node type */
	type: "agent" | "condition" | "parallel" | "loop"
	/** Conditions for branching */
	conditions?: Record<string, unknown>
	/** Next node IDs */
	nextNodes?: string[]
}

/**
 * Workflow graph definition
 */
export interface WorkflowGraph {
	/** Graph ID */
	id: string
	/** Nodes in the graph */
	nodes: WorkflowNode[]
	/** Entry node ID */
	entryNode: string
	/** Global variables */
	variables?: Record<string, unknown>
}

/**
 * Middleware context passed through pipeline
 */
export interface MiddlewareContext {
	/** Current task */
	task: AgentTask
	/** Agent definition */
	agent: AgentDefinition
	/** Execution state */
	state: Record<string, unknown>
	/** Timing information */
	timing: {
		startTime: number
		endTime?: number
		duration?: number
	}
	/** Errors encountered */
	errors: Error[]
	/** Custom metadata */
	metadata: Record<string, unknown>
}

/**
 * Middleware next handler. Optionally accepts a transformed context to pass
 * downstream; when called without arguments the current context continues.
 */
export type MiddlewareNext = (ctx?: MiddlewareContext) => Promise<MiddlewareContext>

/**
 * Middleware function
 */
export type Middleware = (
	context: MiddlewareContext,
	next: MiddlewareNext,
) => Promise<MiddlewareContext>

/**
 * Agent cluster configuration
 */
export interface AgentClusterConfig {
	/** Cluster name */
	name: string
	/** Available agents */
	agents: AgentDefinition[]
	/** Workflow graphs */
	workflows?: WorkflowGraph[]
	/** Middleware pipeline */
	middleware?: Middleware[]
	/** Maximum concurrent tasks */
	maxConcurrentTasks?: number
	/** Global timeout */
	globalTimeoutMs?: number
}

/**
 * Task execution result
 */
export interface TaskResult {
	/** Task ID */
	taskId: string
	/** Success status */
	success: boolean
	/** Output from agent */
	output?: unknown
	/** Error if failed */
	error?: string
	/** Execution time in ms */
	executionTimeMs: number
	/** Number of iterations */
	iterations: number
	/** Metadata */
	metadata?: Record<string, unknown>
}