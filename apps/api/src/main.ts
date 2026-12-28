import 'reflect-metadata';
import type { Server } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp, GLOBAL_PREFIX } from './app.setup';
import { loadEnv } from './config/env';
import { startErrorReports } from './observability/error-reports';

async function bootstrap(): Promise<void> {
  try {
    process.loadEnvFile('.env');
  } catch {
    // .env is optional; variables may come from the real environment.
  }
  const env = loadEnv();
  startErrorReports(env);

  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  configureApp(app, env);

  // Longer than the front servers keep an idle connection (Node closes after 5 seconds by default):
  // otherwise a request can go out on a connection the API is just closing, and fail.
  const server = app.getHttpServer() as Server;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  await app.listen(env.PORT, env.HOST);
  const logger = app.get(Logger);
  logger.log(`API listening on http://localhost:${env.PORT}/${GLOBAL_PREFIX}/v1`);
  if (env.SWAGGER_ENABLED) {
    logger.log(`Swagger UI: http://localhost:${env.PORT}/${GLOBAL_PREFIX}/docs`);
  }
}

bootstrap().catch((err: unknown) => {
  // Logger may not exist yet (e.g., invalid env); write plainly and exit non-zero.
  console.error(err);
  process.exit(1);
});
