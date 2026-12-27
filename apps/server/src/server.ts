import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { getEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { registerDefaultOutboxHandlers } from './shared/outbox.handlers.js';
import { defaultOutboxWorker } from './shared/outbox.worker.js';
import { defaultScheduledWorker } from './shared/scheduled.worker.js';

async function bootstrap() {
  const env = getEnv();
  await connectDatabase(env.MONGODB_URI);

  registerDefaultOutboxHandlers(defaultOutboxWorker);

  if (env.NODE_ENV !== 'test') {
    defaultOutboxWorker.start();
    defaultScheduledWorker.start();
  }

  const server = createApp().listen(env.PORT, () => {
    logger.info({ port: env.PORT }, `MEDICORE server listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async () => {
    logger.info('Graceful shutdown initiated');
    defaultScheduledWorker.stop();
    await defaultOutboxWorker.stop();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => { logger.fatal({ err }, 'Server failed to start'); process.exit(1); });
