import type { NodeType } from './node.js';

/** Catalogue of node types, filled once at start up. */
export class NodeRegistry {
  private readonly nodes = new Map<string, NodeType>();

  constructor(types: readonly NodeType[]) {
    for (const node of types) {
      if (!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(node.id)) {
        throw new Error(`Invalid node id "${node.id}"`);
      }
      if (this.nodes.has(node.id)) {
        throw new Error(`Duplicate node id "${node.id}"`);
      }
      if (
        node.kind === 'condition' &&
        node.outputs.result?.type !== 'boolean'
      ) {
        throw new Error(
          `Condition "${node.id}" must publish a boolean "result"`,
        );
      }
      this.nodes.set(node.id, node);
    }
  }

  get(id: string): NodeType | undefined {
    return this.nodes.get(id);
  }

  all(): NodeType[] {
    return [...this.nodes.values()];
  }
}
