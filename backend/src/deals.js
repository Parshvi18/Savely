export const MARKETS = { in: { currency: 'INR', locale: 'en-IN' }, us: { currency: 'USD', locale: 'en-US' }, gb: { currency: 'GBP', locale: 'en-GB' } };
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'for', 'with', 'of', 'to', 'in', 'by', 'new', 'buy', 'online']);
const ACCESSORIES = ['case', 'cover', 'cable', 'charger', 'screen protector', 'adapter', 'sleeve', 'strap'];
export function tokens(value) {
  return [...new Set(String(value).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].filter(t => !STOP.has(t));
}
export function parsePrice(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== 'string') return null;
  let s = value.replace(/[\s\u00a0]/g, '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (comma >= 0) {
    s = /,\d{1,2}$/.test(s) && (s.match(/,/g) || []).length === 1 ? s.replace(',', '.') : s.replace(/,/g, '');
  } else if ((s.match(/\./g) || []).length > 1) {
    const parts = s.split('.');
    s = parts.at(-1).length === 2 ? parts.slice(0, -1).join('') + '.' + parts.at(-1) : parts.join('');
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}
export function safeUrl(value) {
  try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
function containsAccessory(title, word) {
  return new RegExp('\\b' + word.replace(/ /g, '\\s+') + '(?:s|es)?\\b', 'i').test(title);
}
function wrongCurrency(row, currency) {
  if (row.currency && String(row.currency).toUpperCase() !== currency) return true;
  const price = String(row.price || '');
  if (/(₹|\bINR\b|\bRs\.?)/i.test(price)) return currency !== 'INR';
  if (/(£|\bGBP\b)/i.test(price)) return currency !== 'GBP';
  if (/\$|\bUSD\b/i.test(price)) return currency !== 'USD' || /(?:CA|AU|C|A)\$/i.test(price);
  if (/€|\bEUR\b/i.test(price)) return true;
  return false;
}
export function cleanDeals(rows, { q, currentPrice, country }) {
  const market = MARKETS[country];
  const queryTokens = tokens(q);
  const byStore = new Map();
  for (const row of rows) {
    if (!row || typeof row.title !== 'string' || typeof row.source !== 'string') continue;
    const title = row.title.trim(), store = row.source.trim();
    const price = parsePrice(row.extracted_price) ?? parsePrice(row.price);
    const link = safeUrl(row.link) || safeUrl(row.product_link);
    if (!store || !title || price === null || !link || wrongCurrency(row, market.currency)) continue;
    if (currentPrice && price < currentPrice * 0.35) continue;
    if (ACCESSORIES.some(word => containsAccessory(title, word) && !containsAccessory(q, word))) continue;
    const resultTokens = new Set(tokens(title));
    const overlap = queryTokens.filter(t => resultTokens.has(t)).length / (queryTokens.length || 1);
    if (overlap < 0.4) continue;
    const deal = { title, store, price, formattedPrice: new Intl.NumberFormat(market.locale, { style: 'currency', currency: market.currency }).format(price), link, thumbnail: safeUrl(row.thumbnail) || '', delivery: typeof row.delivery === 'string' ? row.delivery : 'Delivery details at checkout' };
    const key = store.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
    if (!byStore.has(key) || price < byStore.get(key).price) byStore.set(key, deal);
  }
  const all = [...byStore.values()].sort((a,b) => a.price - b.price || a.store.localeCompare(b.store));
  const cheapestDeal = all[0] || null;
  return { query: q, cheapestDeal, potentialSavings: cheapestDeal && currentPrice ? Math.max(0, Math.round((currentPrice - cheapestDeal.price) * 100) / 100) : 0, totalStoresFound: all.length, deals: all.slice(0, 10), country, currency: market.currency };
}
