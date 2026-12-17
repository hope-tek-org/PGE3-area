import { Global, Module } from '@nestjs/common';
import { NODE_TYPES, SERVICES } from './index.js';
import { NodeRegistry } from './registry.js';

@Global()
@Module({
  providers: [
    {
      provide: NodeRegistry,
      useFactory: () => new NodeRegistry(NODE_TYPES, SERVICES),
    },
  ],
  exports: [NodeRegistry],
})
export class NodesModule {}
