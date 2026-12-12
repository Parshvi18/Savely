import express from 'express';
import cors from 'cors';
import NodeCache from 'node-cache';
import { getJson } from 'serpapi';
import { cleanDeals, MARKETS, tokens } from './deals.js';

export function createApp({ apiKey = process.env.SERPAPI_KEY, defaultCountry = process.env.DEFAULT_COUNTRY || 'in', search = getJson, cache = new NodeCache({ stdTTL: 3600, checkperiod: 120, maxKeys: 2000 }), extensionOrigin = process.env.EXTENSION_ORIGIN } = {}) {
  const app = express();
  const pending = new Map(), hits = new Map();
  defaultCountry = defaultCountry.toLowerCase();
  if (defaultCountry === 'uk') defaultCountry = 'gb';
  if (!MARKETS[defaultCountry]) throw new Error('DEFAULT_COUNTRY must be in, us, gb, or uk.');
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
    const origin = req.get('origin');
    if (origin && !(extensionOrigin ? origin === extensionOrigin : /^chrome-extension:\/\/[a-p]{32}$/.test(origin))) return res.status(403).json({ error: 'Origin is not allowed.' });
    next();
  });
  app.use(cors({ origin: extensionOrigin || /^chrome-extension:\/\/[a-p]{32}$/, methods: ['GET'], credentials: false }));
  app.get('/health', (req,res) => res.json({ status: 'ok' }));
  app.get('/api/compare', async (req,res) => {
    const now = Date.now(), ip = req.ip;
    for (const [key, entry] of hits) if (entry.until <= now) hits.delete(key);
    const entry = hits.get(ip) || { count: 0, until: now + 60_000 };
    hits.set(ip, entry);
    if (++entry.count > 60) { res.set('Retry-After', String(Math.ceil((entry.until - now) / 1000))); return res.status(429).json({ error: 'Too many requests. Retry in a minute.' }); }
    const { q, gtin, currentPrice } = req.query;
    if (typeof q !== 'string' || q.trim().length < 3 || q.length > 300 || !tokens(q).length) return res.status(400).json({ error: 'q must be a product title between 3 and 300 characters.' });
    if (gtin !== undefined && (typeof gtin !== 'string' || !/^\d{8}$|^\d{12,14}$/.test(gtin))) return res.status(400).json({ error: 'gtin must contain 8, 12, 13, or 14 digits.' });
    let price;
    if (currentPrice !== undefined) {
      if (typeof currentPrice !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(currentPrice) || !Number.isFinite(Number(currentPrice)) || Number(currentPrice) <= 0 || Number(currentPrice) > 1e12) return res.status(400).json({ error: 'currentPrice must be a positive numeric price with at most two decimals.' });
      price = Number(currentPrice);
    }
    let country = req.query.country ?? defaultCountry;
    if (typeof country !== 'string' || !/^[a-z]{2}$/i.test(country)) return res.status(400).json({ error: 'country must be IN, US, or UK (GB also accepted).' });
    country = country.toLowerCase();
    if (country === 'uk') country = 'gb';
    if (!MARKETS[country]) return res.status(400).json({ error: 'Supported countries: IN, US, UK (GB).' });
    const query = q.trim().replace(/\s+/g, ' ');
    const key = JSON.stringify([query.toLowerCase(), gtin || '', country]);
    try {
      let rows = cache.get(key);
      if (rows === undefined) {
        if (!apiKey?.trim()) return res.status(503).json({ error: 'Configure SERPAPI_KEY on the backend first.' });
        if (!pending.has(key)) {
          // Bound concurrency and time; identical requests share one upstream call.
          if (pending.size >= 20) return res.status(503).json({ error: 'Search is busy. Please retry shortly.' });
          const task = (async () => {
            let timer;
            try {
              const data = await Promise.race([
                search({ engine: 'google_shopping', api_key: apiKey, q: gtin ? `${gtin} ${query}` : query, gl: country, hl: 'en' }),
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Search timed out')), 20_000); })
              ]);
              if (!data || data.error || (data.search_metadata?.status && data.search_metadata.status !== 'Success')) throw new Error('Upstream search failed');
              const results = Array.isArray(data.shopping_results) ? data.shopping_results : [];
              if (cache.keys().length >= 2000) cache.del(cache.keys()[0]);
              cache.set(key, results);
              return results;
            } finally { clearTimeout(timer); }
          })();
          pending.set(key, task);
          task.finally(() => pending.delete(key)).catch(() => {});
        }
        rows = await pending.get(key);
      }
      return res.json(cleanDeals(rows, { q: query, currentPrice: price, country }));
    } catch {
      // Never echo SerpApi errors: they may contain the API key or request URL.
      return res.status(502).json({ error: 'Price search is temporarily unavailable. Please retry.' });
    }
  });
  app.use((req,res) => res.status(404).json({ error: 'Route not found.' }));
  app.use((error,req,res,next) => { if (res.headersSent) return next(error); res.status(500).json({ error: 'Unexpected server error.' }); });
  return app;
}
