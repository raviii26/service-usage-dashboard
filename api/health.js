import { loadCleanedDataset } from '../server/usageData.js';

const cleaned = loadCleanedDataset();

export default function handler(_req, res) {
  res.status(200).json({ ok: true, records: cleaned.records.length });
}
