import type { ConditionNode } from '../node.js';

const NUMERIC = ['greater_than', 'less_than'];
const TEXT = ['contains', 'not_contains'];

export const compare: ConditionNode = {
  kind: 'condition',
  id: 'core.compare',
  description: 'Compare two values',
  params: {
    left: { type: 'any', required: true, description: 'Value to test' },
    operator: {
      type: 'string',
      required: true,
      enum: ['equals', 'not_equals', ...TEXT, ...NUMERIC],
      description:
        'Comparison. contains / not_contains look for a text inside another, ignoring case',
    },
    right: {
      type: 'any',
      required: true,
      description: 'Value to compare with',
    },
  },
  outputs: { result: { type: 'boolean', description: 'Outcome' } },

  validate({ operator, left, right }) {
    const known = (v: unknown) => v !== undefined;
    if (NUMERIC.includes(operator as string))
      return [left, right].some((v) => known(v) && typeof v !== 'number')
        ? [`${String(operator)} needs numbers`]
        : [];
    if (TEXT.includes(operator as string)) {
      if ([left, right].some((v) => known(v) && typeof v !== 'string'))
        return [`${String(operator)} needs text`];
      if (right === '') return [`${String(operator)} needs a non-empty text`];
    }
    return [];
  },

  async execute({ left, operator, right }) {
    switch (operator) {
      case 'equals':
        return { result: left === right };
      case 'not_equals':
        return { result: left !== right };
      case 'contains':
      case 'not_contains': {
        const found = (left as string)
          .toLowerCase()
          .includes((right as string).toLowerCase());
        return { result: operator === 'contains' ? found : !found };
      }
      case 'greater_than':
        return { result: (left as number) > (right as number) };
      default:
        return { result: (left as number) < (right as number) };
    }
  },
};
