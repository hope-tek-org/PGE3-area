import { Global, Module } from '@nestjs/common';
import { NODE_TYPES } from './index.js';
import { NodeRegistry } from './registry.js';

@Global()
@Module({
  providers: [
    { provide: NodeRegistry, useFactory: () => new NodeRegistry(NODE_TYPES) },
  ],
  exports: [NodeRegistry],
})
export class NodesModule {}
