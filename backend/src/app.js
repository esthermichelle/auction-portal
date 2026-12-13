import express from 'express';
import { verifyDatabaseConnection } from './db/pool.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { notFoundHandler } from './middlewares/notFoundHandler.js';
import { auditRouter } from './modules/audit/audit.routes.js';

export const app = express();

app.use(express.json());

app.get('/health', async (_req, res) => {
  await verifyDatabaseConnection();
  res.status(200).json({ status: 'ok', db: 'connected' });
});

app.use('/api/admin', auditRouter);

app.use(notFoundHandler);
app.use(errorHandler);
