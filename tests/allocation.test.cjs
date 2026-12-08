const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../assets/app.js'), 'utf8');
const context = {}; vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('function estimatedProfit('),source.indexOf('function getVisibleStocks(')),context);
vm.runInContext(source.slice(source.indexOf('function calculateAllocation('),source.indexOf('function renderAllocation(')),context);
const stock = {shares:55,average_price:1050,close_price:746,cost:57833};
const other = {shares:51,average_price:781,close_price:675,cost:39888};
const portfolio = {cash:119923,stocks:[stock,other]};
let r = context.calculateAllocation(stock,portfolio,30,746,'add');
assert.equal(r.quantity,24); assert.equal(r.amount,17904); assert.equal(r.cash,102019); assert.equal(r.totalAssets,195378);
assert.ok(Math.abs(r.currentPercent-21.00031734380585)<1e-6);
r=context.calculateAllocation(stock,portfolio,10,746,'reduce');
assert.equal(r.quantity,29); assert.equal(r.cash,141557); assert.equal(r.realizedProfit,-8816);
assert.ok(r.resultingPercent<=10);
// Neither cost basis nor unrealized gains/losses may be debited from sale proceeds twice.
const profitStock={...stock,average_price:600,cost:null};
const profitable=context.calculateAllocation(profitStock,{...portfolio,stocks:[profitStock,other]},10,746,'reduce');
assert.equal(profitable.quantity,r.quantity); assert.equal(profitable.cash,r.cash); assert.equal(profitable.realizedProfit,4234);
const costOnlyChanged=context.calculateAllocation({...stock,cost:1},{...portfolio,stocks:[{...stock,cost:1},other]},30,746,'add');
assert.equal(costOnlyChanged.quantity,24);
r=context.calculateAllocation(stock,portfolio,100,746,'add'); assert.equal(r.feasible,false); assert.equal(r.affordableQuantity,160);
r=context.calculateAllocation(stock,portfolio,0,746,'reduce'); assert.equal(r.quantity,55); assert.equal(r.cash,160953);
assert.match(context.calculateAllocation(stock,{...portfolio,stocks:[stock,{...other,shares:null}]},30,746,'add').message,/尚未完整/);
const fractional={shares:1.5,average_price:100,close_price:80};
r=context.calculateAllocation(fractional,{cash:0,stocks:[fractional]},0,80,'reduce'); assert.equal(r.quantity,1.5); assert.equal(r.cash,120);
assert.match(context.calculateAllocation(stock,portfolio,null,746,'add').message,/輸入/);
// Buying and selling at the valuation price preserve assets before transaction fees.
for(const target of Array.from({length:101},(_,i)=>i)) for(const mode of ['add','reduce']) {
 const estimate=context.calculateAllocation(stock,portfolio,target,746,mode);
 if(estimate.message) continue;
 const sign=mode==='add'?1:-1;
 const afterShares=stock.shares+sign*estimate.quantity;
 const afterAssets=afterShares*746+other.shares*675+estimate.cash;
 assert.ok(Math.abs(afterAssets-195378)<1e-7,`${mode}/${target} broke asset conservation`);
 assert.ok(afterShares>=0);
 if(mode==='add') assert.ok(estimate.resultingPercent+1e-8>=target);
 else assert.ok(estimate.resultingPercent<=target+1e-8);
}
console.log('PASS: screenshot scenario, gains/losses, unknown cost, insufficient cash, full sale, fractional shares, missing data, and buy/sell asset conservation over all target percentages.');
