import { test } from 'node:test';
import assert from 'node:assert/strict';
import NodeCache from 'node-cache';
import { createApp } from '../src/app.js';
import { cleanDeals, parsePrice } from '../src/deals.js';
const row = (source, price, title = 'Apple iPhone 16 128GB', extra = {}) => ({ source, price, title, link: 'https://example.com/product', ...extra });
const options = { q: 'Apple iPhone 16 128GB', country: 'in', currentPrice: 80000 };
test('normalizes Indian, US and decimal comma prices', () => {
  for (const [input, expected] of [['₹1,29,999.00',129999], ['$1,234.56',1234.56], ['€1.234,56',1234.56], ['129,99',129.99], ['',null], ['free',null], [-2,null]]) assert.equal(parsePrice(input), expected);
});
test('removes accessories, suspicious prices, unrelated titles, unsafe links and foreign currency', () => {
  const result = cleanDeals([row('A','₹65,000'), row('B','₹35,000','Apple iPhone 16 case'), row('C','₹10,000'), row('D','₹60,000','Samsung Galaxy Watch'), row('E','₹60,000',undefined,{link:'javascript:alert(1)'}), row('F','$600')], options);
  assert.deepEqual(result.deals.map(d => d.store), ['A']); assert.equal(result.potentialSavings,15000);
});
test('accessories explicitly requested are allowed and overlap threshold is enforced', () => {
  const result = cleanDeals([row('A',500,'Apple iPhone case'), row('B',600,'Universal screen protector')], {q:'Apple iPhone case',country:'in'});
  assert.equal(result.deals.length,1); assert.equal(result.deals[0].store,'A');
});
test('deduplicates stores keeping cheapest, sorts, and counts beyond top 10', () => {
  const rows = Array.from({length:12}, (_,i) => row('Store '+i,50000+i*100));
  rows.push(row(' STORE 0 ',49000));
  const result = cleanDeals(rows,options);
  assert.equal(result.totalStoresFound,12); assert.equal(result.deals.length,10); assert.equal(result.cheapestDeal.price,49000);
});
test('savings never negative and empty results have a stable schema', () => {
  assert.equal(cleanDeals([row('A',90000)],options).potentialSavings,0);
  assert.equal(cleanDeals([],options).cheapestDeal,null);
  assert.equal(cleanDeals([row('A',60000)],{...options,currentPrice:undefined}).potentialSavings,0);
});
async function api(t, search, extra = {}) {
  const app = createApp({apiKey:'test-key', search,cache:new NodeCache({stdTTL:3600,checkperiod:0}), ...extra});
  const server = app.listen(0,'127.0.0.1');
  await new Promise(r => server.once('listening',r));
  t.after(() => new Promise(r => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (params, init) => fetch(base+params,init);
}
test('API cache reuses raw results while filtering and savings use each current price', async t => {
  let calls = 0;
  const request = await api(t, async params => { calls++; assert.equal(params.engine,'google_shopping'); assert.equal(params.q,'1234567890123 Apple iPhone 16'); return {shopping_results:[row('A',50000)]}; });
  const path='/api/compare?q=Apple+iPhone+16&gtin=1234567890123';
  const a=await (await request(path+'&currentPrice=80000')).json();
  const b=await (await request(path+'&currentPrice=100000')).json();
  assert.equal(calls,1);assert.equal(a.potentialSavings,30000);assert.equal(b.potentialSavings,50000);
});
test('API country aliases, validation and hostile origins', async t => {
  let market;
  const request = await api(t,async params => { market=params.gl; return {shopping_results:[]}; });
  assert.equal((await request('/api/compare?q=iPhone&country=UK')).status,200); assert.equal(market,'gb');
  for (const path of ['/api/compare','/api/compare?q=ab','/api/compare?q=iPhone&currentPrice=abc','/api/compare?q=iPhone&currentPrice=0','/api/compare?q=iPhone&country=xx','/api/compare?q=iPhone&gtin=sku123','/api/compare?q=iPhone&q=other']) assert.equal((await request(path)).status,400,path);
  assert.equal((await request('/api/compare?q=iPhone',{headers:{Origin:'https://evil.example'}})).status,403);
});
test('identical concurrent searches share one upstream request',async t => {
  let calls=0;
  const request=await api(t,async()=>{calls++;await new Promise(r=>setTimeout(r,40));return {shopping_results:[]};});
  const results=await Promise.all([request('/api/compare?q=iPhone'),request('/api/compare?q=iPhone')]);
  assert.ok(results.every(r=>r.ok));assert.equal(calls,1);
});
test('upstream and missing configuration errors do not leak secrets or get cached',async t=>{
  let calls=0;
  const request=await api(t,async()=>{calls++;throw new Error('api_key=SECRET');});
  const response=await request('/api/compare?q=iPhone');assert.equal(response.status,502);assert.ok(!(await response.text()).includes('SECRET'));
  await request('/api/compare?q=iPhone');assert.equal(calls,2);
  const noKey=await api(t,async()=>({}),{apiKey:''});assert.equal((await noKey('/api/compare?q=iPhone')).status,503);
});
