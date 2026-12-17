import { Controller, Get, Ip } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import type { NodeType } from '../nodes/node.js';
import type { ServiceInfo } from '../nodes/service.js';
import { NodeRegistry } from '../nodes/registry.js';
import { AboutDto } from '../responses.js';

const describe = ({
  id,
  description,
  params,
  outputs,
  requiresConnection = false,
}: NodeType) => ({
  name: id.split('.')[1],
  type: id,
  description,
  params,
  outputs,
  requiresConnection,
});

const details = (info?: ServiceInfo) =>
  info && {
    display_name: info.displayName,
    description: info.description,
    url: info.url,
    color: info.color,
    icon_url: `/services/${info.name}/icon`,
    docs_url: info.docsUrl,
    token_help_url: info.tokenHelpUrl,
  };

/** Generated from the registry: there is no second catalogue. */
@Controller()
export class AboutController {
  constructor(private readonly registry: NodeRegistry) {}

  @Get('about.json')
  @ApiOkResponse({ type: AboutDto })
  about(@Ip() host: string) {
    const nodes = this.registry.all();
    const services = new Map<string, NodeType[]>();
    for (const node of nodes.filter((n) => n.kind !== 'condition')) {
      const service = node.id.split('.')[0];
      services.set(service, [...(services.get(service) ?? []), node]);
    }
    return {
      client: { host },
      server: {
        current_time: Math.floor(Date.now() / 1000),
        services: [...services].map(([name, list]) => ({
          name,
          ...details(this.registry.service(name)),
          actions: list.filter((n) => n.kind === 'action').map(describe),
          reactions: list.filter((n) => n.kind === 'reaction').map(describe),
        })),
        conditions: nodes.filter((n) => n.kind === 'condition').map(describe),
      },
    };
  }
}
