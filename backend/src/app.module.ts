import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AboutController } from './about/about.controller.js';
import { AccountModule } from './account/account.module.js';
import { ConnectionsModule } from './connections/connections.module.js';
import { AppController } from './app.controller.js';
import { ServicesController } from './about/services.controller.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { NodesModule } from './nodes/nodes.module.js';
import { WorkflowsModule } from './workflows/workflows.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.getOrThrow<string>('DATABASE_URL'),
        autoLoadEntities: true,
        // Fail instead of waiting forever for an unreachable database
        extra: { connectionTimeoutMillis: 5_000 },
        // Creates/updates tables automatically: development only
        synchronize: config.get('DB_SYNC') === 'true',
      }),
    }),
    AuthModule,
    NodesModule,
    WorkflowsModule,
    ConnectionsModule,
    AccountModule,
    HealthModule,
  ],
  controllers: [AppController, AboutController, ServicesController],
})
export class AppModule {}
