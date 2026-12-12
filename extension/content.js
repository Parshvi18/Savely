(() => {
  'use strict';
  const CURRENCIES = { '₹': 'INR', 'INR': 'INR', 'Rs': 'INR', '$': 'USD', 'USD': 'USD', '£': 'GBP', 'GBP': 'GBP' };
  const TITLE = ['#productTitle', '.B_NuCI', 'h1 span.VU-ZEz', 'h1.VU-ZEz', 'h1.x-item-title__mainTitle', '[itemprop="name"]', '.pdp-title', 'h1'];
  const PRICE = ['#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen', '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen', '#priceblock_ourprice', '#priceblock_dealprice', '.Nx9bqj.CxhGGd', '._30jeq3._16Jk6d', '.x-price-primary', '[itemprop="price"]', '[data-testid="price-wrap"]', '.pdp-price strong', '.amount', '.new-price'];
  let current = null, fingerprint = '', badge = null, generation = 0, timer, lastUrl = location.href;
  let dismissed = '', failedAt = 0;
  const text = el => el?.getAttribute('content') || el?.textContent?.trim() || '';
  const first = selectors => { for (const s of selectors) { const value = text(document.querySelector(s)); if (value) return value; } return ''; };
  function number(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
    let s = String(value || '').replace(/[^\d.,]/g, '');
    if (!s) return null;
    if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (s.includes(',')) s = /,\d{1,2}$/.test(s) && s.indexOf(',') === s.lastIndexOf(',') ? s.replace(',', '.') : s.replace(/,/g, '');
    const n = Number(s);
    return Number.isFinite(n) && n > 0 && n <= 1e12 ? Math.round(n * 100) / 100 : null;
  }
  function currency(raw) {
    const s = String(raw || '').trim();
    if (CURRENCIES[s]) return CURRENCIES[s];
    if (/₹|\bINR\b|\bRs\.?/i.test(s)) return 'INR';
    if (/£|\bGBP\b/.test(s)) return 'GBP';
    if (/\$|\bUSD\b/.test(s)) return 'USD';
    return null;
  }
  function productNodes(root) {
    const out = [];
    function walk(value, depth = 0) {
      if (!value || typeof value !== 'object' || depth > 15) return;
      if (Array.isArray(value)) { value.forEach(v => walk(v, depth + 1)); return; }
      const types = [].concat(value['@type'] || []);
      if (types.some(t => /^(?:https?:\/\/schema.org\/)?Product$/i.test(t))) out.push(value);
      // Deliberately ignore ItemList recommendations and related products.
      for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'hasVariant']) walk(value[key], depth + 1);
    }
    walk(root);
    return out;
  }
  function isProductPath() {
    const p = location.pathname;
    const h = location.hostname;
    if (/amazon\./.test(h)) return /\/(?:dp|gp\/product)\/[A-Z0-9]{10}(?:\/|$)/i.test(p);
    if (/flipkart/.test(h)) return /\/p\//.test(p);
    if (/ebay/.test(h)) return /\/itm\//.test(p);
    if (/walmart/.test(h)) return /\/ip\//.test(p);
    if (/myntra/.test(h)) return /\/\d+\/buy/.test(p);
    if (/croma|reliancedigital/.test(h)) return /\/(?:p|product)\//.test(p);
    return false;
  }
  function scrape() {
    let schema = null;
    for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
      if (el.textContent.length > 2_000_000) continue;
      try { schema = productNodes(JSON.parse(el.textContent)).find(p => typeof p.name === 'string'); } catch { /* Some stores include malformed structured data. */ }
      if (schema) break;
    }
    const ogType = document.querySelector('meta[property="og:type"]')?.content || '';
    if (!schema && !isProductPath() && !/product/i.test(ogType)) return null;
    const title = String(schema?.name || first(TITLE)).replace(/\s+/g, ' ').trim().slice(0, 300);
    if (title.length < 3) return null;
    let offer = Array.isArray(schema?.offers) ? schema.offers[0] : schema?.offers;
    // Aggregate offers are price ranges; do not treat the lowest variant as the selected price.
    if ([].concat(offer?.['@type'] || []).includes('AggregateOffer')) offer = null;
    const domPrice = first(PRICE);
    const metaPrice = document.querySelector('meta[property="product:price:amount"], meta[property="og:price:amount"]')?.content;
    const price = number(offer?.price ?? offer?.priceSpecification?.price) ?? number(domPrice) ?? number(metaPrice);
    const metaCurrency = document.querySelector('meta[property="product:price:currency"], meta[property="og:price:currency"], [itemprop="priceCurrency"]');
    const inferred = location.hostname.endsWith('.in') || /flipkart|myntra|croma/.test(location.hostname) ? 'INR' : 'USD';
    const money = currency(offer?.priceCurrency || text(metaCurrency)) || currency(domPrice) || inferred;
    let gtin = String(schema?.gtin13 || schema?.gtin || schema?.gtin12 || schema?.gtin14 || schema?.gtin8 || '').trim();
    if (!/^(?:\d{8}|\d{12,14})$/.test(gtin)) gtin = '';
    return { title, price, currency: money, gtin, sku: String(schema?.sku || '').slice(0, 100), url: location.href };
  }
  function removeBadge() { badge?.remove(); badge = null; }
  function showBadge(data, key) {
    removeBadge();
    if (dismissed === key || !data.priceComparable || !(data.potentialSavings > 0) || !data.cheapestDeal) return;
    badge = document.createElement('div');
    badge.setAttribute('data-savely', '');
    badge.style.cssText = 'all:initial!important;position:fixed!important;bottom:24px!important;right:24px!important;z-index:2147483647!important;display:block!important;max-width:calc(100vw - 32px)!important;';
    const shadow = badge.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = ':host{color-scheme:light}*{box-sizing:border-box}.pill{font:14px/1.5 system-ui,sans-serif;background:#102f27;color:#fff;border:1px solid #326454;border-radius:20px;padding:16px;box-shadow:0 12px 40px #0003;width:320px;max-width:calc(100vw - 32px)}strong{display:block;color:#b9f6d2;font-size:12px;letter-spacing:.1em;margin-bottom:5px}p{margin:0 0 12px}button{cursor:pointer;border:0;border-radius:9px;padding:9px 13px;font:600 12px system-ui;background:#c9f782;color:#12392a}button:last-child{background:transparent;color:#c7ded6;margin-left:8px}button:focus-visible{outline:2px solid white;outline-offset:3px}';
    const pill = document.createElement('section'); pill.className = 'pill'; pill.setAttribute('role', 'status');
    const brand = document.createElement('strong'); brand.textContent = 'SAVELY • BETTER DEAL FOUND';
    const message = document.createElement('p');
    const saving = new Intl.NumberFormat(undefined, { style: 'currency', currency: data.currency }).format(data.potentialSavings);
    message.textContent = `Savely found it ${saving} cheaper at ${data.cheapestDeal.store}!`;
    const view = document.createElement('button'); view.textContent = 'View deals'; view.addEventListener('click', () => { chrome.runtime.sendMessage({ type: 'OPEN_DEALS' }).catch(() => {}); });
    const close = document.createElement('button'); close.textContent = 'Dismiss'; close.addEventListener('click', () => { dismissed = key; removeBadge(); });
    pill.append(brand, message, view, close); shadow.append(style, pill); document.documentElement.append(badge);
  }
  async function scan(force = false) {
    const product = scrape();
    const key = JSON.stringify(product);
    if (!force && key === fingerprint && (!failedAt || Date.now() - failedAt < 60_000)) return;
    const token = ++generation;
    current = product; fingerprint = key; failedAt = 0; removeBadge();
    if (!product) return;
    try {
      const reply = await chrome.runtime.sendMessage({ type: 'COMPARE_PRODUCT', product });
      if (token !== generation || location.href !== product.url) return;
      if (reply?.ok) showBadge(reply.data, key); else failedAt = Date.now();
    } catch { failedAt = Date.now(); }
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (message?.type === 'GET_PRODUCT_DATA') { current = scrape(); respond({ product: current }); }
    if (message?.type === 'COUNTRY_CHANGED') { dismissed = ''; scan(true); }
    return false;
  });
  const observer = new MutationObserver(records => {
    if (records.every(r => r.target === badge || (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(n => n.nodeType === 1 && n.hasAttribute('data-savely'))))) return;
    clearTimeout(timer); timer = setTimeout(() => scan(), 700);
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['content'] });
  // Also detect history API navigation that changes neither title nor DOM immediately.
  setInterval(() => { if (lastUrl !== location.href) { lastUrl = location.href; dismissed = ''; scan(true); } }, 1000);
  scan();
})();
