import type { Values } from '../nodes/node.js';

export interface TriggerDefinition {
  type: string;
  params: Values;
}

export interface StepDefinition {
  id: string;
  type: string;
  params: Values;
  /** Conditions only */
  then?: StepDefinition[];
  else?: StepDefinition[];
}

export interface WorkflowDefinition {
  trigger: TriggerDefinition;
  steps: StepDefinition[];
}
