import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { getDatabaseStatus } from './config/database.js';
import { getEnv } from './config/env.js';
import { authenticate, requirePermission } from './middlewares/authenticate.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { createApiRateLimiter } from './middlewares/rateLimiter.js';
import { requestIdMiddleware } from './middlewares/requestId.js';
import { analyticsRouter } from './modules/analytics/analytics.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { complianceRouter } from './modules/compliance/compliance.routes.js';
import { customersRouter } from './modules/customers/customers.routes.js';
import { financeRouter } from './modules/finance/finance.routes.js';
import { gstRouter } from './modules/gst/gst.routes.js';
import { catalogRouter, inventoryRouter } from './modules/inventory/inventory.routes.js';
import { orgRouter } from './modules/org/org.routes.js';
import { purchasesRouter } from './modules/purchases/purchases.routes.js';
import { regulatoryRouter } from './modules/regulatory/regulatory.routes.js';
import { salesRouter } from './modules/sales/sales.routes.js';
import { ordersAdminRouter, storefrontRouter } from './modules/storefront/storefront.routes.js';
import { rolesRouter, usersRouter } from './modules/users/users.routes.js';
import { wholesaleRouter } from './modules/wholesale/wholesale.routes.js';
import { AppError } from './shared/errors/AppError.js';
import { registerDefaultOutboxHandlers } from './shared/outbox.handlers.js';
import { defaultOutboxWorker } from './shared/outbox.worker.js';
import { getPaymentGatewayStatus } from './shared/providers/payment.provider.js';
import { defaultScheduledWorker } from './shared/scheduled.worker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webDistDir = path.resolve(__dirname, '../../web/dist');
const webIndexHtml = path.join(webDistDir, 'index.html');

export function createApp(): Express {
  const env = getEnv();
  const app = express();
  registerDefaultOutboxHandlers(defaultOutboxWorker);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(helmet({ contentSecurityPolicy: false }));
  const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: allowedOrigins.length > 0 ? allowedOrigins : true, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));

  const api = `/api/${env.API_VERSION}`;
  app.use(api, createApiRateLimiter());

  app.get(`${api}/health`, (_req: Request, res: Response) => {
    const db = getDatabaseStatus();
    res.status(db.connected ? 200 : 503).json({
      success: db.connected,
      data: {
        status: db.connected ? 'ok' : 'degraded',
        uptimeSeconds: Math.floor(process.uptime()),
        database: db,
        scheduledWorker: defaultScheduledWorker.getStatus(),
        paymentGateway: getPaymentGatewayStatus(),
      },
    });
  });

  app.get(`${api}/health/outbox`, authenticate, requirePermission('settings.manage'), async (_req, res, next) => {
    try { res.json({ success: true, data: await defaultOutboxWorker.getHealth() }); } catch (err) { next(err); }
  });

  app.use(`${api}/storefront`, storefrontRouter);
  app.use(`${api}/auth`, authRouter);
  app.use(`${api}/org`, orgRouter);
  app.use(`${api}/users`, usersRouter);
  app.use(`${api}/roles`, rolesRouter);
  app.use(`${api}/catalog`, catalogRouter);
  app.use(`${api}/inventory`, inventoryRouter);
  app.use(`${api}/purchases`, purchasesRouter);
  app.use(`${api}/customers`, customersRouter);
  app.use(`${api}/wholesale`, wholesaleRouter);
  app.use(`${api}/sales`, salesRouter);
  app.use(`${api}/orders`, ordersAdminRouter);
  app.use(`${api}/finance`, financeRouter);
  app.use(`${api}/gst`, gstRouter);
  app.use(`${api}/regulatory`, regulatoryRouter);
  app.use(`${api}/compliance`, complianceRouter);
  app.use(`${api}/analytics`, analyticsRouter);

  // In production, serve the built Admin & POS React app on the same origin
  if (env.NODE_ENV === 'production' && fs.existsSync(webIndexHtml)) {
    app.use(express.static(webDistDir, { index: false, maxAge: '7d' }));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(webIndexHtml);
    });
  }

  app.use((_req, _res, next) => next(AppError.notFound('Endpoint not found')));
  app.use(errorHandler);
  return app;
}