import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Shared by main.ts and the tests, so both see the same application. */
export function setupApp(app: INestApplication) {
  app.enableShutdownHooks();
  // Number of reverse proxies in front of the server, to read the client address
  app
    .getHttpAdapter()
    .getInstance()
    .set('trust proxy', Number(process.env.TRUST_PROXY ?? 0));

  const config = new DocumentBuilder()
    .setTitle('AREA API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'openapi.json',
  });
  return document;
}
