import 'dotenv/config';
import express from 'express';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { ExactSvmScheme } from '@x402/svm/exact/server';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { fetchKimpSnapshot, filterAndSortRecords } from './kimp.js';

const app = express();
const PORT = Number(process.env.PORT || 4020);
const PAY_TO_EVM = process.env.X402_PAY_TO_EVM || '0x99999999237697756C8f7933A7c849F267ee7349';
const PAY_TO_SOLANA = process.env.X402_PAY_TO_SOLANA || '3VdRemV8svZY9nW2aYDYzcYhWLk7QagDauGnKx2jRVhH';
const FACILITATOR_URL = process.env.FACILITATOR_URL || 'https://facilitator.payai.network';

const facilitatorClient = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
const resourceServer = new x402ResourceServer(facilitatorClient)
  .register('eip155:8453', new ExactEvmScheme())
  .register('solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', new ExactSvmScheme());

function buildAccepts(priceUsd) {
  return [
    { scheme: 'exact', price: priceUsd, network: 'eip155:8453', payTo: PAY_TO_EVM },
    { scheme: 'exact', price: priceUsd, network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', payTo: PAY_TO_SOLANA }
  ];
}

app.get('/', (req, res) => {
  res.json({
    name: 'Korea Crypto Kimchi Premium and Arbitrage x402 API',
    version: '1.0.0',
    protocol: 'x402',
    networks: ['eip155:8453 (Base USDC)', 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp (Solana USDC)'],
    endpoints: {
      freeSample: 'GET /api/v1/kimp/sample',
      fullFeed: { method: 'GET', path: '/api/v1/kimp', price: '$0.005 USDC' },
      arbitrageAlerts: { method: 'GET', path: '/api/v1/kimp/alerts', price: '$0.003 USDC' }
    }
  });
});

app.get('/health', (req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

app.get('/api/v1/kimp/sample', async (req, res) => {
  try {
    const snapshot = await fetchKimpSnapshot();
    const sample = filterAndSortRecords(snapshot, { symbols: ['BTC', 'ETH', 'SOL'], limit: 3 });
    res.json({
      observedAt: snapshot.observedAt,
      usdtKrwRate: snapshot.usdtKrwRate,
      note: 'Free 3-symbol sample. Pay $0.005 USDC via x402 at GET /api/v1/kimp for full feed.',
      data: sample
    });
  } catch (err) {
    res.status(502).json({ error: 'Upstream exchange fetch failed', detail: err.message });
  }
});

app.use(paymentMiddleware({
  'GET /api/v1/kimp': {
    description: 'Real-time Korea Crypto Kimchi Premium (Upbit and Bithumb vs Binance USDT) and domestic spread feed',
    mimeType: 'application/json',
    accepts: buildAccepts('$0.005')
  },
  'GET /api/v1/kimp/alerts': {
    description: 'High Kimchi Premium and Upbit-Bithumb domestic spread arbitrage alerts',
    mimeType: 'application/json',
    accepts: buildAccepts('$0.003')
  }
}, resourceServer));

app.get('/api/v1/kimp', async (req, res) => {
  try {
    const snapshot = await fetchKimpSnapshot();
    const symbols = typeof req.query.symbols === 'string' ? req.query.symbols.split(',') : [];
    const minVolumeKrw = req.query.minVolumeKrw ? Number(req.query.minVolumeKrw) : 1000000000;
    const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'kimchiPremiumUpbitPct';
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    const data = filterAndSortRecords(snapshot, { symbols, minVolumeKrw, sortBy, limit });
    res.json({ observedAt: snapshot.observedAt, usdtKrwRate: snapshot.usdtKrwRate, count: data.length, data });
  } catch (err) {
    res.status(502).json({ error: 'Upstream exchange fetch failed', detail: err.message });
  }
});

app.get('/api/v1/kimp/alerts', async (req, res) => {
  try {
    const snapshot = await fetchKimpSnapshot();
    const thresholdPct = req.query.thresholdPct ? Number(req.query.thresholdPct) : 2.0;
    const minVolumeKrw = req.query.minVolumeKrw ? Number(req.query.minVolumeKrw) : 2000000000;
    const alerts = snapshot.records
      .filter((r) => r.upbitVolume24hKrw >= minVolumeKrw)
      .filter((r) => Math.abs(r.kimchiPremiumUpbitPct ?? 0) >= thresholdPct || Math.abs(r.domesticSpreadPct ?? 0) >= 0.8)
      .sort((a, b) => Math.abs(b.kimchiPremiumUpbitPct ?? 0) - Math.abs(a.kimchiPremiumUpbitPct ?? 0))
      .slice(0, 30);
    res.json({ observedAt: snapshot.observedAt, usdtKrwRate: snapshot.usdtKrwRate, thresholdPct, count: alerts.length, alerts });
  } catch (err) {
    res.status(502).json({ error: 'Upstream exchange fetch failed', detail: err.message });
  }
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log('x402 KR Kimp API listening on :' + PORT));
}

export default app;
