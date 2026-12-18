import { getUsageResponsePayload, loadCleanedDataset } from '../server/usageData.js';

const cleaned = loadCleanedDataset();

export default function handler(req, res) {
  const payload = getUsageResponsePayload(cleaned, req.query || {});
  res.status(200).json(payload);
}
