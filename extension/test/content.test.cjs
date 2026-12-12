const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname,'../content.js'),'utf8');
function run({ schema, path='/dp/B012345678', title='', price='' }={}) {
  let listener; const messages=[];
  const document={
    querySelectorAll:()=>schema ? [{textContent:JSON.stringify(schema)}]:[],
    querySelector:selector=>selector==='#productTitle'&&title ? {textContent:title,getAttribute:()=>null} : selector.includes('.a-offscreen')&&price ? {textContent:price,getAttribute:()=>null}:null,
    documentElement:{},
  };
  const chrome={runtime:{id:'test',onMessage:{addListener:fn=>listener=fn},sendMessage:msg=>{messages.push(msg);return Promise.resolve({ok:false});}}};
  vm.runInNewContext(source,{document,chrome,location:{href:'https://www.amazon.in'+path,hostname:'www.amazon.in',pathname:path},MutationObserver:class{observe(){}},setInterval:()=>{},setTimeout:()=>{},clearTimeout:()=>{},URL,console});
  let result;listener({type:'GET_PRODUCT_DATA'},{id:'test'},reply=>result=reply.product);
  return {product:result,messages};
}
test('extracts graph Product, offer, barcode and SKU',()=>{
  const {product,messages}=run({schema:{'@graph':[{'@type':['Thing','Product'],name:'Apple iPhone 16',gtin13:'1234567890123',sku:'SKU-1',offers:{price:'₹69,999',priceCurrency:'INR'}}]}});
  assert.equal(product.title,'Apple iPhone 16');assert.equal(product.price,69999);assert.equal(product.gtin,'1234567890123');assert.equal(product.sku,'SKU-1');assert.equal(messages[0].type,'COMPARE_PRODUCT');
});
test('falls back to DOM on known product pages',()=>{
  const {product}=run({title:'A camera',price:'₹1,29,999.00'});assert.equal(product.price,129999);assert.equal(product.currency,'INR');
});
test('does not mistake list recommendations for the current product',()=>{
  const {product,messages}=run({path:'/s?k=phone',title:'Search results',schema:{'@type':'ItemList',itemListElement:[{'@type':'Product',name:'Recommended phone'}]}});
  assert.equal(product,null);assert.equal(messages.length,0);
});
test('ignores invalid barcode and aggregate lowPrice',()=>{
  const {product}=run({schema:{'@type':'Product',name:'A camera',sku:'abc',gtin:'bad',offers:{'@type':'AggregateOffer',lowPrice:1}}});
  assert.equal(product.gtin,'');assert.equal(product.price,null);
});
