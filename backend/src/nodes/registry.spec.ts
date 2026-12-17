import { existsSync } from 'node:fs';
import { compare } from './core/compare.js';
import { manual } from './core/manual.js';
import { NODE_TYPES, SERVICES } from './index.js';
import type { ReactionNode } from './node.js';
import { NodeRegistry } from './registry.js';
import type { ServiceInfo } from './service.js';

const reaction: ReactionNode = {
  kind: 'reaction',
  id: 'demo.say',
  description: 'Say',
  params: {},
  outputs: {},
  execute: async () => ({}),
};

const demo: ServiceInfo = {
  name: 'demo',
  displayName: 'Demo',
  description: 'A service',
  url: 'https://demo.example.com',
  healthUrl: 'https://demo.example.com/health',
  color: '#336699',
  icon: '/demo/icon.png',
};

const build = (service: Partial<ServiceInfo> = {}, nodes = [reaction]) =>
  new NodeRegistry(nodes, [{ ...demo, ...service }]);

describe('NodeRegistry services', () => {
  it('accepts the services and nodes of the application', () => {
    const registry = new NodeRegistry(NODE_TYPES, SERVICES);
    expect(registry.service('github')?.displayName).toBe('GitHub');
    expect(registry.services().map((s) => s.name)).toEqual(['github']);
  });

  it('finds the icon file of every service', () => {
    for (const { name, icon } of SERVICES) {
      expect(existsSync(icon), `${name}: ${icon}`).toBe(true);
    }
  });

  it.each([['icon.png'], ['/demo/icon.gif'], ['/demo/icon']])(
    'refuses the icon "%s"',
    (icon) => {
      expect(() => build({ icon })).toThrow('icon must be');
    },
  );

  it('needs no service for core nodes', () => {
    const registry = new NodeRegistry([compare, manual], []);
    expect(registry.services()).toEqual([]);
    expect(registry.service('core')).toBeUndefined();
  });

  it('refuses a node whose service is missing', () => {
    expect(() => new NodeRegistry([reaction], [])).toThrow(
      'Node "demo.say" needs a service',
    );
  });

  it('refuses a service without nodes', () => {
    expect(() => new NodeRegistry([compare], [demo])).toThrow('has no node');
  });

  it('refuses a duplicate service', () => {
    expect(() => new NodeRegistry([reaction], [demo, demo])).toThrow(
      'Duplicate service "demo"',
    );
  });

  it.each([['core'], ['Demo'], ['de.mo'], ['']])(
    'refuses the service name "%s"',
    (name) => {
      expect(() => build({ name })).toThrow('Invalid service name');
    },
  );

  it.each([
    ['displayName', ' '],
    ['description', ''],
  ])('refuses an empty %s', (field, value) => {
    expect(() => build({ [field]: value })).toThrow('required');
  });

  it.each([['336699'], ['#369'], ['blue'], ['#33669g']])(
    'refuses the color "%s"',
    (color) => {
      expect(() => build({ color })).toThrow('color');
    },
  );

  it.each(['url', 'healthUrl', 'docsUrl', 'tokenHelpUrl'])(
    'refuses a %s that is not https',
    (field) => {
      expect(() => build({ [field]: 'http://demo.example.com' })).toThrow(
        `${field} must be an https URL`,
      );
      expect(() => build({ [field]: 'demo.example.com' })).toThrow(field);
    },
  );

  it('accepts the optional links', () => {
    const registry = build({
      docsUrl: 'https://demo.example.com/docs',
      tokenHelpUrl: 'https://demo.example.com/tokens',
    });
    expect(registry.service('demo')?.docsUrl).toBe(
      'https://demo.example.com/docs',
    );
  });
});
