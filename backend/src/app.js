import express from 'express';
import { verifyDatabaseConnection } from './db/pool.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { notFoundHandler } from './middlewares/notFoundHandler.js';
import { itemsRouter } from './modules/lots/items.routes.js';
import { lotsRouter } from './modules/lots/lots.routes.js';
import { referenceRouter } from './modules/lots/reference.routes.js';

export const app = express();

app.use(express.json());

app.get('/health', async (_req, res) => {
  await verifyDatabaseConnection();
  res.status(200).json({ status: 'ok', db: 'connected' });
});

app.use('/api/lots', lotsRouter);
app.use('/api/items', itemsRouter);
app.use('/api', referenceRouter);

app.use(notFoundHandler);
app.use(errorHandler);
