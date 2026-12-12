const $ = id => document.getElementById(id);
let product = null, request = 0;
function format(price, currency) { return Number.isFinite(price) ? new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'INR' }).format(price) : 'Unavailable'; }
function state(title, body, retry = false) {
  $('loading').hidden = true; $('results').hidden = true; $('state').hidden = false;
  $('state-title').textContent = title; $('state-body').textContent = body; $('retry').hidden = !retry;
}
function url(value) { try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; } }
async function load() {
  const token = ++request;
  $('state').hidden = true; $('results').hidden = true; $('loading').hidden = false;
  $('product').hidden = true;
  try {
    const tabParam = new URLSearchParams(location.search).get('tab');
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabParam && /^\d+$/.test(tabParam) ? await chrome.tabs.get(Number(tabParam)) : active;
    if (!tab?.id) { state('Ready when you are', 'Open a product on a supported store to compare prices.'); return; }
    let extracted;
    try { extracted = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PRODUCT_DATA' }); } catch { /* Unsupported pages have no content script. */ }
    if (token !== request) return;
    product = extracted?.product;
    if (!product) { state('Your next great find starts here', 'Open a product on Amazon, Flipkart, eBay, Walmart, Myntra, Croma or Reliance Digital. Refresh the page if you just installed Savely.'); return; }
    $('product').hidden = false; $('title').textContent = product.title; $('current-price').textContent = format(product.price, product.currency);
    const reply = await chrome.runtime.sendMessage({ type: 'COMPARE_PRODUCT', product });
    if (token !== request) return;
    if (!reply?.ok) { state('Couldn’t check prices', reply?.error || 'Please try again.', true); return; }
    render(reply.data);
  } catch { if (token === request) state('Something interrupted the search', 'Refresh the shopping page and try again.', true); }
}
function render(data) {
  $('loading').hidden = true;
  if (!data.deals.length) { state('No matching deals yet', 'Try another product or country. Savely filters out low-confidence matches.', true); return; }
  $('results').hidden = false;
  $('best').hidden = !(data.priceComparable && data.potentialSavings > 0);
  $('saving').textContent = `Save ${format(data.potentialSavings, data.currency)}`;
  $('best-detail').textContent = `${data.cheapestDeal.store} · ${data.cheapestDeal.formattedPrice}`;
  $('currency-note').hidden = data.priceComparable;
  $('currency-note').textContent = 'Showing prices in the selected country. Savings are hidden because the page price uses a different or unknown currency.';
  $('count').textContent = `${data.totalStoresFound} found · top ${data.deals.length}`;
  const list = $('deals'); list.replaceChildren();
  for (const deal of data.deals) {
    const card = document.createElement('article'); card.className = 'deal';
    const name = document.createElement('div'); name.className = 'store'; name.textContent = deal.store;
    const price = document.createElement('div'); price.className = 'price'; price.textContent = deal.formattedPrice;
    const delivery = document.createElement('div'); delivery.className = 'delivery'; delivery.textContent = deal.delivery;
    const info = document.createElement('div'); info.append(name, price);
    const buy = document.createElement('a'); buy.className = 'buy'; buy.textContent = 'Buy ↗'; buy.setAttribute('aria-label', `Buy at ${deal.store}`);
    const link = url(deal.link);
    if (link) { buy.href = link; buy.target = '_blank'; buy.rel = 'noopener noreferrer'; }
    else { buy.textContent = 'Unavailable'; buy.setAttribute('aria-disabled', 'true'); }
    card.append(info, delivery, buy); list.append(card);
  }
}
$('country').addEventListener('change', async () => { await chrome.storage.local.set({ country: $('country').value }); load(); });
$('retry').addEventListener('click', load);
(async () => { const { country } = await chrome.storage.local.get({ country: 'in' }); $('country').value = ['in', 'us', 'gb'].includes(country) ? country : 'in'; await load(); })().catch(() => state('Savely needs a refresh', 'Reload the extension from chrome://extensions.', true));
