/**
 * Contract shared by every node type. See HOWTOCONTRIBUTE.md.
 * The engine and the scheduler only know these interfaces, never a concrete node.
 */
export type ValueType = 'string' | 'number' | 'boolean' | 'string[]' | 'any';

/** Declaration of one parameter or one published output. */
export interface Field {
  type: ValueType;
  description: string;
  required?: boolean;
  default?: unknown;
  enum?: readonly string[];
}

export type Fields = Record<string, Field>;
export type Values = Record<string, unknown>;

/** Everything a node may use from the outside world. */
export interface NodeContext {
  env(name: string): string | undefined;
  fetch: typeof fetch;
  /** The workflow owner's token for this node's service. */
  token?: string;
}

interface BaseNode {
  /** "<service>.<name>", unique and stable: it is stored in saved workflows. */
  id: string;
  description: string;
  params: Fields;
  outputs: Fields;
  /** The node acts for the user: `context.token` is set before `execute`. */
  requiresConnection?: boolean;
  /** Third party this service depends on, reported by /health. */
  healthUrl?: string;
  /**
   * Checks beyond types. Returns error messages.
   * On save it only receives literal params (not {{ references }}).
   */
  validate?(params: Values): string[];
}

/** One occurrence of an action: what happened, and the values it publishes. */
export interface TriggerEvent {
  /** Stable for this occurrence: it is never processed twice per workflow. */
  id: string;
  outputs: Values;
}

/**
 * An event inside a service, detected by polling it. An action never acts:
 * it only reports what happened, and the user decides what follows.
 */
export interface ActionNode extends BaseNode {
  kind: 'action';
  /**
   * Events that happened at or after `since`, oldest first. The same event may
   * be returned by several polls: the engine runs each event id only once.
   * Throw to report that the service cannot be asked.
   */
  poll(
    params: Values,
    context: NodeContext,
    since: Date,
  ): Promise<TriggerEvent[]>;
  /** Outputs for "run now": a real, recent event, or throw if there is none. */
  sample(params: Values, context: NodeContext): Promise<Values>;
}

interface Executable extends BaseNode {
  /** Receives params already type-checked, with references resolved. Throw to fail the run. */
  execute(params: Values, context: NodeContext): Promise<Values>;
}

export interface ReactionNode extends Executable {
  kind: 'reaction';
}

/** Must publish a boolean `result`, which selects the `then` or `else` branch. */
export interface ConditionNode extends Executable {
  kind: 'condition';
}

export type NodeType = ActionNode | ReactionNode | ConditionNode;
