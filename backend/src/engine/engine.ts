import type { NodeContext, NodeType, Values } from '../nodes/node.js';
import type { NodeRegistry } from '../nodes/registry.js';
import type { StepDefinition, WorkflowDefinition } from './definition.js';
import { resolveParams, type Scope } from './params.js';

export interface StepResult {
  id: string;
  type: string;
  status: 'success' | 'failed';
  outputs?: Values;
  error?: string;
}

export interface ExecutionResult {
  status: 'success' | 'failed';
  steps: StepResult[];
}

/**
 * Walks the chain in order and stops at the first failure.
 * `trigger` provides what the action published: the event that started the run.
 */
export async function executeWorkflow(
  definition: WorkflowDefinition,
  registry: NodeRegistry,
  contextFor: (node: NodeType) => Promise<NodeContext>,
  trigger: () => Promise<Values>,
): Promise<ExecutionResult> {
  const scope: Scope<unknown> = new Map();
  const results: StepResult[] = [];
  const { type } = definition.trigger;

  try {
    const outputs = await trigger();
    scope.set('trigger', outputs);
    results.push({ id: 'trigger', type, status: 'success', outputs });
  } catch (error) {
    results.push({
      id: 'trigger',
      type,
      status: 'failed',
      error: (error as Error).message,
    });
    return { status: 'failed', steps: results };
  }

  const queue: StepDefinition[] = [...definition.steps];
  for (let step = queue.shift(); step; step = queue.shift()) {
    const { id, type } = step;
    try {
      const node: NodeType | undefined = registry.get(type);
      if (!node) throw new Error(`Unknown node type "${type}"`);
      if (node.kind === 'action')
        throw new Error(`"${type}" is an action: it can only start a workflow`);
      const params = resolveParams(node, step.params, scope);
      const outputs = await node.execute(params, await contextFor(node));
      scope.set(id, outputs);
      results.push({ id, type, status: 'success', outputs });
      if (node.kind === 'condition') {
        // The chosen branch runs next. A branch may be empty or absent.
        queue.unshift(...((outputs.result ? step.then : step.else) ?? []));
      }
    } catch (error) {
      results.push({
        id,
        type,
        status: 'failed',
        error: (error as Error).message,
      });
      return { status: 'failed', steps: results };
    }
  }
  return { status: 'success', steps: results };
}
