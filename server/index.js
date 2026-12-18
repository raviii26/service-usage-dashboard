import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getUsageResponsePayload, loadCleanedDataset } from './usageData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export function createApp({ datasetPath = path.join(ROOT_DIR, 'data', 'service-usage.json') } = {}) {
  const app = express();
  const cleaned = loadCleanedDataset(datasetPath);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, records: cleaned.records.length });
  });

  app.get('/api/usage', (req, res) => {
    res.json(getUsageResponsePayload(cleaned, req.query));
  });

  const distDir = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const app = createApp();
  app.listen(port, () => {
    console.log(`Operations Dashboard listening on http://localhost:${port}`);
  });
}
