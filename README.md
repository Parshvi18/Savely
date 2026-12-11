# Savely

A build-free Chrome Manifest V3 extension and Node.js/Express price-comparison API. Node.js 22 or later and Chrome 127 or later are required. A SerpApi API key is required for live searches.

## Exact folder tree

```text
savely/
├── .gitignore
├── README.md
├── package.json
├── package-lock.json
├── backend/
│   ├── .env.example
│   ├── package.json
│   ├── src/
│   │   ├── app.js
│   │   ├── deals.js
│   │   └── server.js
│   └── test/
│       └── compare.test.js
└── extension/
    ├── manifest.json
    ├── background.js
    ├── content.js
    ├── popup.html
    ├── popup.css
    ├── popup.js
    ├── icons/
    │   ├── icon16.png
    │   ├── icon32.png
    │   ├── icon48.png
    │   └── icon128.png
    └── test/
        └── content.test.cjs
```

The ZIP includes every source file and the dependency lockfile. `backend/.env` and `node_modules/` are created locally and excluded from the archive. No API keys are bundled.

## 1. Start the backend

Install Node.js 22 or later from https://nodejs.org and create a SerpApi account at https://serpapi.com. Get your API key at https://serpapi.com/manage-api-key.

macOS/Linux:

```bash
unzip savely.zip
cd savely
cp backend/.env.example backend/.env
npm ci
```

Windows PowerShell (after extracting the archive):

```powershell
cd savely
Copy-Item backend/.env.example backend/.env
npm ci
```

Open `backend/.env` in your editor. Set `SERPAPI_KEY` to your real key. Leave the other local defaults:

```dotenv
PORT=3000
DEFAULT_COUNTRY=in
HOST=127.0.0.1
```

Keep your API key only in `backend/.env`. Then run:

```bash
npm start
```

The API runs at `http://localhost:3000`. For automatic restart during backend development, use `npm run dev` instead. Keep that terminal running.

In another terminal:

```bash
curl http://localhost:3000/health
curl --get http://localhost:3000/api/compare --data-urlencode "q=Apple iPhone 16 128GB" --data-urlencode "currentPrice=79900" --data-urlencode "country=in"
```

Use `curl.exe` on Windows if `curl` is a PowerShell alias. The health request returns `{"status":"ok"}`. The comparison request uses your SerpApi quota on a cache miss. Results depend on current Shopping listings; zero matches is a valid result.

## 2. Load the extension

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** at the top right.
3. Click **Load unpacked** and select the extracted `savely/extension` directory, which contains `manifest.json`.
4. Open Chrome's puzzle-piece menu and pin **Savely — Compare & Save**.
5. Visit a specific product on Amazon India/US, Flipkart, eBay US, Walmart US, Myntra, Croma, or Reliance Digital. Refresh tabs that were already open when you installed the extension.
6. Savely automatically reads the product and compares prices. When a cheaper matching listing exists, a dismissible badge appears at the bottom right. **View deals** opens the popup; if Chrome cannot open it, a standalone deals tab is opened.
7. Click the toolbar icon to see the product, page price and up to 10 matching stores. **Buy** opens the listing in a new tab. Some SerpApi links lead to Google Shopping product pages rather than directly to merchant checkout.
8. Change the country dropdown to **IN**, **US**, or **UK**. It is saved locally and also updates open supported product tabs. UK is sent to SerpApi as `gb`.

The backend defaults to India; the extension explicitly sends its selected country, initially India. A US page price is USD. Select US to calculate USD savings. Switching to India searches INR prices but hides cross-currency savings rather than inventing a conversion.

To restrict the API to your extension, copy its ID from `chrome://extensions` into `backend/.env`, for example using `EXTENSION_ORIGIN=chrome-extension://` followed by the actual ID. Restart the backend. Without this setting, local development allows Chrome extension origins. Requests without Origin, including curl, are also accepted.

## 3. Verify

From the `savely` directory:

```bash
npm test
npm run check
```

Tests use deterministic injected search results, never a real key. They cover price formats, accessories, overlap, price thresholds, currency, URL safety, deduplication, sorting, savings, cache reuse, concurrent requests, validation, upstream failures and structured-data/DOM scraping. `npm run check` checks extension JavaScript syntax.

Manual Chrome checks:

- On a supported product page, confirm the popup title and current price match the selected product.
- On a supported site's home/search page without a main Product entity, confirm the empty state appears.
- Stop the backend and open an uncached product: confirm a useful error appears. Restart it and choose **Try again**.
- Verify saved country by closing and reopening the popup.
- On a product with positive savings, check the badge, dismiss it and confirm it stays dismissed for that product during the current page session.
- Follow a product link within a store that uses client-side navigation; confirm the title and results update.
- Click **Buy** and verify the actual product variant, final price and shipping on the destination site.

Use the **service worker** inspection link in `chrome://extensions` for background errors. Inspect the popup with a right click → **Inspect**. Reload the extension and refresh the shopping tab after changing extension code.

## API

`GET /api/compare`

| Parameter | Rules |
| --- | --- |
| `q` | Required product title, 3–300 characters |
| `gtin` | Optional barcode, 8 or 12–14 digits; prepended to the title for search |
| `currentPrice` | Optional positive decimal, max two decimal places, in the selected market's currency |
| `country` | Optional `in`, `us`, `gb` or `uk`; defaults to `DEFAULT_COUNTRY` |

Every success returns `query`, `cheapestDeal` (or null), `potentialSavings`, `totalStoresFound`, and `deals`, plus `country` and `currency`. Deals contain `title`, `store`, numeric `price`, `formattedPrice`, `link`, `thumbnail`, and `delivery`. Results are sorted ascending, with the lowest-price listing per normalized store name. `totalStoresFound` counts all filtered stores; `deals` includes at most 10.

Filters require 40% overlap of distinct meaningful title tokens, exclude accessory terms absent from the original query, and reject prices below 35% of `currentPrice` when available. Explicitly foreign currencies and unsafe/non-HTTP links are rejected. Savings are nonnegative and exclude shipping, coupons, duties, membership discounts and tax differences.

An in-memory one-hour cache stores raw Shopping rows by normalized title, barcode and country; filtering and savings are recalculated for every current price. Identical concurrent searches share an upstream call. Capacity is 2,000 searches with bounded concurrency; restarts clear the cache. Errors are never cached. The worker also briefly reuses identical successful responses for 60 seconds.

HTTP errors: 400 invalid parameters; 403 disallowed Origin; 429 rate limit (60 comparisons/IP/minute); 502 upstream failure/timeout; 503 missing API key or search capacity reached. Health does not consume SerpApi quota.

## Architecture and privacy

`content.js` extracts JSON-LD Product objects/graphs first, then known DOM selectors. SKU is retained as metadata but is never passed off as a GTIN. Aggregate lowPrice is not treated as the selected variant price. Dynamic DOM changes and URL navigation trigger re-detection. The savings notification uses a closed Shadow DOM, safe text nodes and explicit button listeners.

`background.js` validates internal messages and makes fixed-destination localhost API requests. This avoids cross-origin requests from a content script. The popup uses the same worker, renders untrusted product/store strings with `textContent`, and permits only HTTP(S) purchase links.

On supported product pages the extension automatically sends the title, barcode when available, selected country and a same-currency current price to your local backend, which sends the search terms and country to SerpApi/Google Shopping. The page URL and SKU are not sent to the backend. Product data and recent results are held in memory; only the selected country is saved to Chrome local storage. No analytics or affiliate tracking is included. Third-party purchase links may carry the provider's own parameters.

## Deployment limits

This is a complete local MVP, not a guarantee of exact product equivalence or worldwide cheapest prices. Shopping result coverage is provider-dependent. Token matching cannot guarantee model/storage/color/condition equivalence. Site markup, consent pages and anti-bot pages can prevent extraction. Review the variant, seller, shipping, stock and checkout total before buying.

For a public service, deploy behind TLS with authentication, account quotas and shared persistent rate limiting/cache. The current process-local limiter is appropriate for a single local process; it is not a distributed abuse defense. Do not expose your SerpApi key or bind the unauthenticated API publicly. Set a reviewed extension Origin. Update `API` in `background.js`, backend host permissions and the manifest's `connect-src` to your HTTPS service. The local extension endpoint is fixed at port 3000; changing PORT alone requires updating those three extension settings.

The code has no build step. The locked dependency set is in `package-lock.json`; use `npm ci` for repeatable installs. A real SerpApi search and live Chrome storefront verification still require your API key and local browser session.

References: [SerpApi JavaScript SDK](https://serpapi.com/integrations/javascript), [Shopping response fields](https://serpapi.com/shopping-results), [Chrome cross-origin networking](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests), [Chrome popup API](https://developer.chrome.com/docs/extensions/reference/api/action).
