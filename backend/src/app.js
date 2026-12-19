import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { verifyDatabaseConnection } from './db/pool.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { notFoundHandler } from './middlewares/notFoundHandler.js';
import { createRateLimiters } from './middlewares/rateLimiters.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { bidsRouter } from './modules/bids/bids.routes.js';
import { governmentBodiesRouter } from './modules/government-bodies/government-bodies.routes.js';
import { listingsRouter } from './modules/listings/listings.routes.js';
import { itemsRouter } from './modules/lots/items.routes.js';
import { lotsRouter } from './modules/lots/lots.routes.js';
import { participationsRouter } from './modules/participations/participations.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { releasePassesRouter } from './modules/release-passes/release-passes.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { sessionsRouter } from './modules/sessions/sessions.routes.js';
import { storageSitesRouter } from './modules/storage-sites/storage-sites.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { createPdfRenderer } from './pdf/pdf-renderer.js';
import {
  createLocalPhotoStorage,
  PHOTO_URL_PATH,
} from './storage/photo-storage.js';

export function createApp({
  config = env,
  rateLimitOverrides,
  registerRoutes,
  pdfRenderer,
  photoStorage,
} = {}) {
  const app = express();

  // Share per-app config and rate limiters on app.locals so middlewares,
  // routes, and controllers stay plain exports without factory chains.
  app.locals.config = config;

  //env: development/ production => rate limiting enabled with defaults
  //env: test => either limiting is disabled or override options are provided
  app.locals.rateLimiters = createRateLimiters({
    enabled: Boolean(rateLimitOverrides) || config.nodeEnv !== 'test',
    overrides: rateLimitOverrides ?? {},
  });

  // Headless Chrome for release-pass PDFs; it only starts on the first PDF.
  app.locals.pdfRenderer = pdfRenderer ?? createPdfRenderer();

  app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) =>
        callback(null, Boolean(origin && config.corsOrigins.includes(origin))),
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    }),
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '16kb' }));

  // Item photos (local disk for now; see src/storage/photo-storage.js).
  // Served to the frontend on another origin, so allow cross-origin <img>.
  app.locals.photoStorage =
    photoStorage ??
    createLocalPhotoStorage({
      uploadsDir: config.uploadsDir,
      publicApiUrl: config.publicApiUrl,
    });
  if (app.locals.photoStorage.itemsDir) {
    app.use(
      PHOTO_URL_PATH,
      express.static(app.locals.photoStorage.itemsDir, {
        index: false,
        dotfiles: 'ignore',
        redirect: false,
        maxAge: '365d',
        immutable: true,
        setHeaders: (res) => {
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        },
      }),
    );
  }

  app.get('/health', async (_req, res) => {
    await verifyDatabaseConnection();
    res.status(200).json({ status: 'ok', db: 'connected' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/audit-logs', auditRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/storage-sites', storageSitesRouter);
  app.use('/api/government-bodies', governmentBodiesRouter);
  app.use('/api/lots', lotsRouter);
  app.use('/api/items', itemsRouter);
  app.use('/api', participationsRouter);
  app.use('/api', paymentsRouter);
  app.use('/api', releasePassesRouter);
  app.use('/api', listingsRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/sessions', sessionsRouter);
  app.use('/api/listings', bidsRouter);

  if (typeof registerRoutes === 'function') {
    registerRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
