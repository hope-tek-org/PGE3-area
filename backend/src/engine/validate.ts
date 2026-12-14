import type { Field } from '../nodes/node.js';
import type { NodeRegistry } from '../nodes/registry.js';
import { checkParams, type Scope } from './params.js';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Structural validity of a workflow, checked when it is saved. Returns error messages. */
export function validateDefinition(
  definition: { trigger: unknown; steps: unknown },
  registry: NodeRegistry,
): string[] {
  const errors: string[] = [];
  const ids = new Set(['trigger']);
  const scope: Scope<Field> = new Map();

  const unknownKeys = (where: string, value: object, allowed: string[]) =>
    Object.keys(value)
      .filter((key) => !allowed.includes(key))
      .forEach((key) => errors.push(`${where}: unknown key "${key}"`));

  const { trigger, steps } = definition;
  if (!isObject(trigger) || !isObject(trigger.params)) {
    return ['trigger must be { type, params }'];
  }
  unknownKeys('trigger', trigger, ['type', 'params']);
  const action = registry.get(String(trigger.type));
  if (action?.kind !== 'action')
    return [`trigger: unknown action "${String(trigger.type)}"`];
  errors.push(
    ...checkParams(action, trigger.params, new Map()).map(
      (e) => `trigger: ${e}`,
    ),
  );
  scope.set('trigger', action.outputs);

  const walk = (
    list: unknown,
    path: Scope<Field>,
    inBranch: boolean,
    where: string,
  ) => {
    if (!Array.isArray(list) || list.length === 0) {
      errors.push(`${where} must be a non-empty list`);
      return;
    }
    list.forEach((step: unknown, index) => {
      if (!isObject(step) || !isObject(step.params)) {
        errors.push(`${where}[${index}] must be { id, type, params }`);
        return;
      }
      const id = String(step.id);
      if (typeof step.id !== 'string' || !/^[\w-]+$/.test(id) || ids.has(id)) {
        errors.push(`${where}[${index}]: id must be a unique word`);
        return;
      }
      ids.add(id);

      const node = registry.get(String(step.type));
      if (!node || node.kind === 'action') {
        errors.push(
          `${id}: unknown reaction or condition "${String(step.type)}"`,
        );
        return;
      }
      errors.push(
        ...checkParams(node, step.params, path).map((e) => `${id}: ${e}`),
      );
      path.set(id, node.outputs);

      if (node.kind === 'reaction') {
        unknownKeys(id, step, ['id', 'type', 'params']);
        return;
      }
      unknownKeys(id, step, ['id', 'type', 'params', 'then', 'else']);
      // Last top-level step only: this gives "at most one, never nested, no merge"
      if (inBranch) errors.push(`${id}: conditions cannot be nested`);
      else if (index !== list.length - 1)
        errors.push(`${id}: a condition must be the last step`);
      else {
        // A branch may be empty or absent ("do nothing"), but not both
        const lists: [string, unknown][] = [
          ['then', step.then ?? []],
          ['else', step.else ?? []],
        ];
        const bad = lists.filter(([, branch]) => !Array.isArray(branch));
        bad.forEach(([name]) => errors.push(`${id}.${name} must be a list`));
        if (
          !bad.length &&
          lists.every(([, b]) => (b as unknown[]).length === 0)
        )
          errors.push(`${id}: a condition needs at least one non-empty branch`);
        for (const [name, branch] of lists) {
          if (Array.isArray(branch) && branch.length > 0)
            walk(branch, new Map(path), true, `${id}.${name}`);
        }
      }
    });
  };
  walk(steps, scope, false, 'steps');
  return errors;
}
