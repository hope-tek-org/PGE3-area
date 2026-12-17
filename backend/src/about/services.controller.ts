import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { NodeRegistry } from '../nodes/registry.js';
import { ErrorDto } from '../responses.js';

@Controller('services')
export class ServicesController {
  constructor(private readonly registry: NodeRegistry) {}

  @Get(':name/icon')
  @ApiOkResponse({
    content: { 'image/*': { schema: { type: 'string', format: 'binary' } } },
  })
  @ApiNotFoundResponse({ type: ErrorDto })
  icon(@Param('name') name: string, @Res() response: Response) {
    const service = this.registry.service(name);
    if (!service) {
      throw new NotFoundException(
        `No service "${name}": see GET /about.json for the list`,
      );
    }
    response.set('Cache-Control', 'public, max-age=86400');
    response.sendFile(service.icon);
  }
}
