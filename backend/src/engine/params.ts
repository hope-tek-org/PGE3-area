import type { Field, NodeType, ValueType, Values } from '../nodes/node.js';

/** Own keys only: `constructor` or `toString` are never published values. */
function own<T>(values: Record<string, T> | undefined, key: string) {
  return values && Object.hasOwn(values, key) ? values[key] : undefined;
}

const REFERENCE = /\{\{\s*([\w-]+)\.(\w+)\s*\}\}/g;
const WHOLE_REFERENCE = /^\{\{\s*([\w-]+)\.(\w+)\s*\}\}$/;

/** Outputs visible to a node, by node id. */
export type Scope<T> = Map<string, Record<string, T>>;

function matches(value: unknown, type: ValueType): boolean {
  switch (type) {
    case 'string[]':
      return Array.isArray(value) && value.every((v) => typeof v === 'string');
    case 'any':
      return ['string', 'number', 'boolean'].includes(typeof value);
    case 'number':
      return Number.isFinite(value);
    default:
      return typeof value === type;
  }
}

function hasReference(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasReference);
  return typeof value === 'string' && value.includes('{{');
}

function checkReferences(
  value: unknown,
  field: Field,
  scope: Scope<Field>,
): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((v) =>
      checkReferences(v, { ...field, type: 'string' }, scope),
    );
  }
  if (typeof value !== 'string') return [];

  const errors: string[] = [];
  const rest = value.replace(REFERENCE, (match, node: string, key: string) => {
    const output = own(scope.get(node), key);
    const whole = WHOLE_REFERENCE.test(value);
    if (!output) errors.push(`unknown reference ${match}`);
    else if (
      field.type !== 'any' &&
      field.type !== (whole ? output.type : 'string')
    ) {
      errors.push(`${match} does not fit type ${field.type}`);
    }
    return '';
  });
  if (rest.includes('{{')) errors.push(`malformed reference in "${value}"`);
  return errors;
}

/** Validation on save (with a scope) and before execution (values already resolved). */
export function checkParams(
  node: NodeType,
  params: Values,
  scope?: Scope<Field>,
): string[] {
  const errors: string[] = [];
  const literals: Values = {};

  for (const name of Object.keys(params)) {
    if (!Object.hasOwn(node.params, name))
      errors.push(`unknown param "${name}"`);
  }
  for (const [name, field] of Object.entries(node.params)) {
    const value = params[name] ?? field.default;
    if (value === undefined) {
      if (field.required) errors.push(`missing param "${name}"`);
    } else if (scope && hasReference(value)) {
      errors.push(...checkReferences(value, field, scope));
    } else if (!matches(value, field.type)) {
      errors.push(`"${name}" must be of type ${field.type}`);
    } else if (field.enum && !field.enum.includes(value as string)) {
      errors.push(`"${name}" must be one of: ${field.enum.join(', ')}`);
    } else {
      literals[name] = value;
    }
  }
  return errors.length ? errors : (node.validate?.(literals) ?? []);
}

export function withDefaults(node: NodeType, params: Values): Values {
  return Object.fromEntries(
    Object.entries(node.params).map(([name, field]) => [
      name,
      params[name] ?? field.default,
    ]),
  );
}

/** Replaces references with data. A value that is one reference keeps its type. */
function resolve(value: unknown, scope: Scope<unknown>): unknown {
  if (Array.isArray(value)) return value.map((v) => resolve(v, scope));
  if (typeof value !== 'string') return value;

  const read = (node: string, key: string) => {
    const found = own(scope.get(node), key);
    if (found === undefined || found === null)
      throw new Error(`Missing value ${node}.${key}`);
    return found;
  };
  const whole = WHOLE_REFERENCE.exec(value);
  if (whole) return read(whole[1], whole[2]);
  // Single pass: substituted data is never interpreted again
  return value.replace(
    REFERENCE,
    (_, node: string, key: string) => `${read(node, key) as string}`,
  );
}

export function resolveParams(
  node: NodeType,
  params: Values,
  scope: Scope<unknown>,
): Values {
  const resolved: Values = {};
  for (const [name, field] of Object.entries(node.params)) {
    const value = params[name] ?? field.default;
    if (value !== undefined) resolved[name] = resolve(value, scope);
  }
  const errors = checkParams(node, resolved);
  if (errors.length) throw new Error(errors.join('; '));
  return resolved;
}
