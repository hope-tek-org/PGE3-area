import type { ActionNode } from '../node.js';

const triggeredAt = () => ({ triggered_at: new Date().toISOString() });

export const manual: ActionNode = {
  kind: 'action',
  id: 'core.manual',
  description: 'Start only when the user asks for it',
  params: {},
  outputs: {
    triggered_at: { type: 'string', description: 'Start time (ISO 8601)' },
  },

  // Never happens by itself: POST /workflows/:id/run starts it
  poll: async () => [],
  sample: async () => triggeredAt(),
};
