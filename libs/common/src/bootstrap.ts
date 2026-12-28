import {
  type INestApplication,
  Logger,
  RequestMethod,
  type Type,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ErrorEnvelopeFilter } from './errors/error-envelope.filter';
import { createValidationPipe } from './errors/validation';
import { requestIdMiddleware } from './http/request-id.middleware';

export interface ServiceOptions {
  /** Service name, e.g. "auth". */
  name: string;
  /** Port used when PORT is not set (3001–3006). */
  defaultPort: number;
}

/** Shared HTTP setup. Tests call this too, so they run with production settings. */
export function configureApp(app: INestApplication): INestApplication {
  app.use(requestIdMiddleware);
  app.setGlobalPrefix('v1', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ErrorEnvelopeFilter());
  return app;
}

/**
 * Starts a FarmWise service the same way everywhere:
 * `/v1` prefix (except /health), request IDs, validation, error envelope,
 * Swagger at /docs, port from PORT.
 */
export async function bootstrapService(
  module: Type<unknown>,
  opts: ServiceOptions,
): Promise<void> {
  const app = configureApp(
    await NestFactory.create(module, { logger: ['error', 'warn', 'log'] }),
  );
  app.enableShutdownHooks();
  // Local Chrome runs the Flutter web app on another localhost port.
  if (process.env.NODE_ENV !== 'production') {
    app.enableCors({ origin: /^http:\/\/(?:localhost|127\.0\.0\.1):8095$/ });
  }

  const doc = new DocumentBuilder()
    .setTitle(`FarmWise ${opts.name}`)
    .setVersion('0.2')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, doc),
  );

  const port = Number(process.env.PORT ?? opts.defaultPort);
  await app.listen(port, process.env.HOST ?? '0.0.0.0');
  new Logger(opts.name).log(`listening on :${port}`);
}
