const API = 'http://localhost:3000/api/compare';
const HOSTS = ['amazon.in', 'amazon.com', 'flipkart.com', 'ebay.com', 'walmart.com', 'myntra.com', 'croma.com', 'reliancedigital.in'];
const MARKETS = { in: 'INR', us: 'USD', gb: 'GBP' };
const pending = new Map();
const recent = new Map();
function supported(url) {
  try { const u = new URL(url); return ['http:', 'https:'].includes(u.protocol) && HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h)); } catch { return false; }
}
function validProduct(p) {
  return p && typeof p.title === 'string' && p.title.trim().length >= 3 && p.title.length <= 300 && supported(p.url) && (p.price == null || (Number.isFinite(p.price) && p.price > 0 && p.price <= 1e12));
}
async function compare(product) {
  if (!validProduct(product)) throw new Error('No valid product detected on this page.');
  const settings = await chrome.storage.local.get({ country: 'in' });
  const country = Object.hasOwn(MARKETS, settings.country) ? settings.country : 'in';
  const sameCurrency = product.currency === MARKETS[country];
  const params = new URLSearchParams({ q: product.title.trim(), country });
  if (/^(?:\d{8}|\d{12,14})$/.test(product.gtin || '')) params.set('gtin', product.gtin);
  if (sameCurrency && product.price) params.set('currentPrice', product.price.toFixed(2));
  const key = params.toString();
  for (const [k,v] of recent) if (v.until < Date.now()) recent.delete(k);
  if (recent.has(key)) return { ...recent.get(key).data, priceComparable: sameCurrency };
  if (!pending.has(key)) {
    const task = (async () => {
      const response = await fetch(`${API}?${params}`, { signal: AbortSignal.timeout(25_000), cache: 'no-store', credentials: 'omit' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to compare prices.');
      if (!Array.isArray(data.deals)) throw new Error('Invalid response from Savely API.');
      if (recent.size >= 100) recent.delete(recent.keys().next().value);
      recent.set(key, { until: Date.now() + 60_000, data });
      return data;
    })();
    pending.set(key, task);
    task.finally(() => pending.delete(key)).catch(() => {});
  }
  return { ...await pending.get(key), priceComparable: sameCurrency };
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  const fromPopup = !sender.tab && sender.url === chrome.runtime.getURL('popup.html');
  const fromPage = sender.tab && sender.frameId === 0 && supported(sender.url);
  if (!fromPopup && !fromPage) return false;
  if (message?.type === 'COMPARE_PRODUCT') {
    if (fromPage && message.product?.url !== sender.url) { respond({ ok: false, error: 'Page changed. Please retry.' }); return false; }
    compare(message.product).then(data => respond({ ok: true, data })).catch(error => respond({ ok: false, error: error.name === 'TimeoutError' ? 'Search timed out. Please retry.' : error instanceof TypeError ? 'Start the Savely backend at localhost:3000, then retry.' : error.message }));
    return true;
  }
  if (message?.type === 'OPEN_DEALS' && fromPage) {
    chrome.action.openPopup().then(() => respond({ ok: true })).catch(() => {
      chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') + '?tab=' + sender.tab.id });
      respond({ ok: true });
    });
    return true;
  }
  return false;
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.country) {
    recent.clear();
    chrome.tabs.query({}).then(tabs => Promise.allSettled(tabs.filter(t => supported(t.url)).map(t => chrome.tabs.sendMessage(t.id, { type: 'COUNTRY_CHANGED' }))));
  }
});
