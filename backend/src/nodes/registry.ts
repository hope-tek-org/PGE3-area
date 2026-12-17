import { isAbsolute } from 'node:path';
import type { NodeType } from './node.js';
import type { ServiceInfo } from './service.js';

/** Home of the nodes that belong to no third party. */
const CORE = 'core';
const COLOR = /^#[0-9a-f]{6}$/i;
const prefix = (node: NodeType) => node.id.split('.')[0];

function checkUrl(service: string, field: string, value: string) {
  let valid = false;
  try {
    valid = new URL(value).protocol === 'https:';
  } catch {}
  if (!valid)
    throw new Error(`Service "${service}": ${field} must be an https URL`);
}

/** Catalogue of services and node types, filled once at start up. */
export class NodeRegistry {
  private readonly nodes = new Map<string, NodeType>();
  private readonly infos = new Map<string, ServiceInfo>();

  constructor(types: readonly NodeType[], services: readonly ServiceInfo[]) {
    for (const info of services) this.addService(info, types);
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
      if (prefix(node) !== CORE && !this.infos.has(prefix(node))) {
        throw new Error(
          `Node "${node.id}" needs a service: add nodes/${prefix(node)}/service.ts to SERVICES`,
        );
      }
      this.nodes.set(node.id, node);
    }
  }

  private addService(info: ServiceInfo, types: readonly NodeType[]) {
    const { name } = info;
    if (!/^[a-z0-9_]+$/.test(name) || name === CORE) {
      throw new Error(`Invalid service name "${name}"`);
    }
    if (this.infos.has(name)) throw new Error(`Duplicate service "${name}"`);
    if (!types.some((node) => prefix(node) === name)) {
      throw new Error(`Service "${name}" has no node`);
    }
    if (!info.displayName.trim() || !info.description.trim()) {
      throw new Error(
        `Service "${name}": displayName and description are required`,
      );
    }
    if (!COLOR.test(info.color)) {
      throw new Error(`Service "${name}": color must look like "#3c3c3c"`);
    }
    if (!isAbsolute(info.icon) || !/\.(png|webp|svg|jpe?g)$/i.test(info.icon)) {
      throw new Error(
        `Service "${name}": icon must be the absolute path of a png, webp, svg or jpg file`,
      );
    }
    checkUrl(name, 'url', info.url);
    checkUrl(name, 'healthUrl', info.healthUrl);
    if (info.docsUrl) checkUrl(name, 'docsUrl', info.docsUrl);
    if (info.tokenHelpUrl) checkUrl(name, 'tokenHelpUrl', info.tokenHelpUrl);
    this.infos.set(name, info);
  }

  service(name: string): ServiceInfo | undefined {
    return this.infos.get(name);
  }

  services(): ServiceInfo[] {
    return [...this.infos.values()];
  }

  get(id: string): NodeType | undefined {
    return this.nodes.get(id);
  }

  all(): NodeType[] {
    return [...this.nodes.values()];
  }
}
