import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { csrfOriginCheck } from './src/server/permissions.ts';
import { authAndAdminRouter } from './src/server/routes/authAndAdmin.ts';
import { catalogAndInventoryRouter } from './src/server/routes/catalogAndInventory.ts';
import { posAndSalesRouter } from './src/server/routes/posAndSales.ts';
import { purchasesAndPartnersRouter } from './src/server/routes/purchasesAndPartners.ts';
import { maintenanceAndFinanceRouter } from './src/server/routes/maintenanceAndFinance.ts';
import { installmentsAndIntegrationsRouter } from './src/server/routes/installmentsAndIntegrations.ts';
import { entityCrudRouter } from './src/server/routes/entityCrud.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  // CSRF Origin validation on cookie-authenticated mutations
  app.use(csrfOriginCheck);

  // Health check (does NOT probe DB eagerly on boot)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'Jacob Store ERP' });
  });

  // Mount all modular ERP API routers
  app.use('/api', authAndAdminRouter);
  app.use('/api', catalogAndInventoryRouter);
  app.use('/api', posAndSalesRouter);
  app.use('/api', purchasesAndPartnersRouter);
  app.use('/api', maintenanceAndFinanceRouter);
  app.use('/api', installmentsAndIntegrationsRouter);
  app.use('/api', entityCrudRouter);

  // 404 for unknown API routes
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'المسار المطلوب غير موجود.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Jacob Store ERP listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Jacob Store ERP server:', err);
  process.exit(1);
});
