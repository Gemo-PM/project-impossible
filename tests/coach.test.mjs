import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecast as actualForecast, costRanking, applyRecoveryPlan, cutoffForecast } from '../src/coach.js';
const forecast=(data,today,options={})=>actualForecast(data,today,{horizon:12,...options});
const today = new Date(2027,0,15);
const fixture = () => ({
 settings:{gross_pay:10000,deduct_first:1000,deduct_second:1000,pay_days:[15,31],weekend_rule:'none',daily_budget:0,family_limit:0},
 wallets:[{balance:1000}], debts:[], bills:[], txs:[], payments:[], paydays:[]
});
test('12 months, partial starting month, salary and wallet carry forward',()=>{
 const r=forecast(fixture(),today);
 assert.equal(r.rows.length,12); assert.equal(r.rows[0].end,19000);
 assert.equal(r.rows[1].opening,19000); assert.equal(r.rows[1].end,37000);
});
test('salary recorded today is not counted twice',()=>{
 const d=fixture();d.paydays=[{pay_date:'2027-01-15',received:9000}];
 assert.equal(forecast(d,today).rows[0].end,10000);
});
test('salary loan ends and releases income; already deducted today counted once',()=>{
 const d=fixture();d.debts=[{id:'s',status:'active',kind:'installment',salary_deducted:true,per_cutoff:3000,balance:2000,deducted_through:'2027-01-15'}];
 d.payments=[{debt_id:'s',auto:true,paid_on:'2027-01-15',amount:3000}];
 const r=forecast(d,today);
 assert.equal(r.rows[0].payroll,5000);assert.equal(r.rows[0].end,14000);
 assert.equal(r.rows[1].income,18000);
});
test('current month logged bill and debt payments reduce obligations without double-counting balances',()=>{
 const d=fixture();d.bills=[{id:'b',active:true,due_day:10,amount:1000}];
 d.txs=[{bill_id:'b',kind:'bill',occurred_on:'2027-01-10',amount:1000}];
 d.debts=[{id:'d',status:'active',kind:'installment',balance:500,monthly_payment:1000,due_day:10}];
 d.payments=[{debt_id:'d',paid_on:'2027-01-10',amount:1000}];
 const r=forecast(d,today);assert.equal(r.rows[0].bills,0);assert.equal(r.rows[0].debts,0);
 assert.equal(r.rows[1].debts,500);assert.equal(r.rows[2].debts,0);
});
test('shortfall before payday is visible even when month-end is positive',()=>{
 const d=fixture();d.bills=[{id:'b',active:true,due_day:20,amount:12000}];
 const r=forecast(d,today);assert.equal(r.rows[0].low,-2000);assert.equal(r.rows[0].end,7000);assert.ok(r.firstShort);
});
test('scenario is read-only, reduces payments and preserves balance until later',()=>{
 const d=fixture();d.debts=[{id:'d',status:'active',kind:'personal',balance:20000,monthly_payment:1000,due_day:20}];
 const before=JSON.stringify(d);const base=forecast(d,today);const r=forecast(d,today,{debtId:'d',reduction:500,sideIncome:1000,purchase:2000});
 assert.equal(r.rows[0].end,17500);assert.equal(r.remainingDebt,14000);assert.equal(base.remainingDebt,8000);assert.equal(JSON.stringify(d),before);
});
test('paused, deferred and unscheduled items handled explicitly',()=>{
 const d=fixture();d.bills=[{id:'a',active:false,due_day:20,amount:5000},{id:'b',active:true,due_day:20,amount:1000,deferred_until:'2027-02-01'}];
 d.debts=[{id:'x',status:'on_hold',balance:1000,monthly_payment:100,due_day:20},{id:'y',status:'active',kind:'personal',balance:1000}];
 const r=forecast(d,today);assert.equal(r.rows[0].bills,0);assert.equal(r.rows[1].bills,1000);assert.equal(r.remainingDebt,1000);assert.ok(r.warnings.length>=3);
});
test('what-if loan requires full repayment terms and stops after term',()=>{
 const d=fixture();const invalid=forecast(d,today,{loan:1000,loanPayment:10,loanMonths:2});assert.equal(invalid.loanValid,false);assert.equal(invalid.rows[0].end,19000);
 const r=forecast(d,today,{loan:1000,loanPayment:600,loanMonths:2});
 assert.equal(r.rows[0].end,20000);assert.equal(r.rows[1].scenario,600);assert.equal(r.rows[2].scenario,600);assert.equal(r.rows[3].scenario,0);
});
test('unknown loan cost sorts below known and does not become zero',()=>{
 const d=fixture();d.debts=[{id:'a',status:'active',kind:'personal',balance:2000,monthly_payment:100},{id:'b',status:'active',kind:'revolving',balance:2000,apr:36}];
 const r=costRanking(d.debts,d.settings);assert.equal(r[0].id,'b');assert.equal(r[1].rate,null);
});

test('cutoff loan starts at month-end and caps final payment',()=>{
 const d=fixture();d.debts=[{id:'x',title:'Loan',status:'active',kind:'personal',balance:60000,monthly_payment:18000,payment_schedule:{frequency:'cutoff',start:'2027-01-31',amount:9000}}];
 const r=actualForecast(d,today);assert.equal(r.rows.length,24);assert.equal(r.rows[0].debts,9000);assert.equal(r.rows[1].debts,18000);assert.equal(r.rows[3].debts,15000);assert.equal(r.remainingDebt,0);
});
test('weekly schedules consume recorded payments and cap final payment',()=>{
 const d=fixture();d.debts=[{id:'x',status:'active',kind:'personal',balance:300,monthly_payment:100,payment_schedule:{frequency:'weekly',start:'2027-01-08',amount:100}}];d.payments=[{debt_id:'x',paid_on:'2027-01-08',amount:100}];
 const r=actualForecast(d,today);assert.equal(r.rows[0].debts,300);assert.equal(r.remainingDebt,0);
});
test('annual income in December 2027 and dated other income',()=>{
 const d=fixture();d.settings.forecast_income={annual:5000,month:12,day:15,extra:[{date:'2027-02-01',amount:1000,label:'Gift'}]};
 const r=actualForecast(d,today);assert.equal(r.rows[1].income,19000);assert.equal(r.rows[11].income,23000);assert.equal(r.rows[23].income,23000);
});
test('identified 13th month already received is not added again',()=>{
 const d=fixture();d.settings.forecast_income={annual:5000,month:12,day:15};
 d.payslips=[{kind:'bonus',pay_date:'2027-12-15',note:'13th month',net:5000}];
 const r=actualForecast(d,new Date(2027,11,15));assert.equal(r.rows[0].income,18000);assert.equal(r.rows[12].income,23000);
});

test('debt-only view excludes living and bills but keeps actual wallet and debt',()=>{
 const d=fixture();d.settings.daily_budget=100;d.settings.family_limit=500;d.bills=[{active:true,amount:500,due_day:20}];d.debts=[{id:'d',status:'active',kind:'personal',balance:3000,monthly_payment:1000,due_day:20}];
 const r=forecast(d,today,{debtsOnly:true});assert.equal(r.rows[0].end,18000);assert.equal(r.rows[0].living,0);assert.equal(r.rows[0].bills,0);assert.equal(r.rows[0].family,0);
 const cuts=cutoffForecast(r,today);assert.equal(cuts[1].end,r.rows[0].end);assert.equal(cuts[1].debts,1000);
});
test('saved refund plan is read only and stops when actual balance changes',()=>{
 const d=fixture();d.debts=[{id:'r',title:'Example',status:'paid',balance:0,monthly_payment:100,kind:'personal'}];
 d.settings.forecast_income={recovery_plan:{enabled:true,overrides:[{id:'r',expected_status:'paid',expected_balance:0,expected_monthly:100,balance:600,amount:100,frequency:'twice_monthly',start:'2027-01-31',refund:600,refund_date:'2027-01-15'}]}};
 const original=JSON.stringify(d);const plan=applyRecoveryPlan(d,today);assert.equal(plan.refund,600);assert.equal(plan.data.debts[0].balance,600);assert.equal(JSON.stringify(d),original);
 const r=forecast(plan.data,today,{debtsOnly:true});assert.equal(r.rows[0].end,19500);assert.equal(r.rows[0].debts,100);assert.equal(cutoffForecast(r,today)[1].end,19500);
 d.debts[0].status='active';d.debts[0].balance=600;assert.equal(applyRecoveryPlan(d,today).refund,0);
});
test('cutoff totals reconcile monthly cash for both views',()=>{
 const d=fixture();d.settings.daily_budget=25;d.settings.forecast_income={annual:500,extra:[{date:'2027-01-16',amount:100,label:'Example'}]};d.debts=[{id:'d',status:'active',kind:'personal',balance:500,monthly_payment:100,due_day:20}];
 for(const debtsOnly of [true,false]){const r=forecast(d,today,{debtsOnly});const cuts=cutoffForecast(r,today);for(let i=0;i<r.rows.length;i++)assert.equal(cuts[i*2+1].end,r.rows[i].end);}
});
