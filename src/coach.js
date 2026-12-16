// Money Coach: read-only cash-flow projection. No external API or database writes.
import * as P from './plan.js';
const n = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;
const pos = (v) => Math.max(0, n(v));
const round = (v) => Math.round(v * 100) / 100;
const sum = (xs, f) => xs.reduce((s, x) => s + n(f(x)), 0);
const key = P.ymd;
const month = (d) => key(new Date(d.getFullYear(), d.getMonth(), 1)).slice(0, 7);
const sameMonth = (d, m) => typeof d === 'string' && d.slice(0, 7) === m;
const active = (d) => d.status === 'active' && pos(d.balance) > 0;

export function costRanking(debts, settings) {
  return debts.filter(active).map(d => {
    const salary = P.isSalary(d);
    const payment = salary ? pos(d.per_cutoff) * (settings.pay_days?.length || 2) : P.scheduleMonthly(d,settings);
    // A personal loan without an APR is unknown, not automatically interest-free.
    const info = P.rateInfo(d);
    const rate = info.source === 'unknown' || info.source === 'none' ? null : info.rate;
    return { id: d.id, title: d.title, rate, source: rate === null ? 'unknown' : info.source,
      payment: round(payment), balance: pos(d.balance) };
  }).sort((a,b) => (b.rate ?? -1) - (a.rate ?? -1) || b.payment - a.payment);
}

export function forecast(data, today, options = {}) {
  const start = P.startOf(today), startKey = key(start), s = data.settings || {};
  const debts = (data.debts || []).filter(active).map(d => ({...d, balance: pos(d.balance)}));
  const debtsOnly=options.debtsOnly===true||options.debtsOnly==='yes';
  const bills = debtsOnly?[]:(data.bills || []).filter(b => b.active);
  const txs = data.txs || [], payments = data.payments || [], paydays = data.paydays || [];
  const wallets = (data.wallets || []).filter(w => !w.archived);
  const opening = round(sum(wallets, w => w.balance));
  const warnings = [];
  if(options.debtsOnly===true||options.debtsOnly==='yes')warnings.push('Debts-only forecast excludes bills, living and family spending; it is not a complete budget.');
  if (!wallets.length) warnings.push('No active wallets. Opening cash is assumed to be zero.');
  if (wallets.some(w => n(w.balance) < 0)) warnings.push('A wallet has a negative balance. Reconcile wallet entries before relying on this forecast.');
  if (debts.some(d => !P.isSalary(d) && (!P.hasSchedule(d)&&(!d.due_day||!P.minPayment(d))))) warnings.push('Some debts have no due date or payment. Unscheduled amounts are not automatically repaid; payments without a due day are placed at month-end.');
  if ((data.debts || []).some(d => d.status === 'on_hold' && pos(d.balance))) warnings.push('On-hold debts are excluded until resumed.');
  if ((data.bills || []).some(b => !b.active)) warnings.push('Paused bills are excluded until activated.');
  if (debts.some(d => d.kind === 'revolving')) warnings.push('Revolving interest is estimated monthly from the stored or assumed rate; actual statement charges can differ.');
  if (!pos(s.gross_pay)) warnings.push('Gross pay is missing. The current net pay plus current payroll deductions is used as an estimated pre-loan salary.');
  const daily = debtsOnly?0:pos(P.dailyAverage(txs, start, s.daily_budget ?? 0).value);
  const dailyCut = Math.min(daily, pos(options.dailyCut));
  const sideIncome = pos(options.sideIncome);
  const reduction = pos(options.reduction);
  const purchase = pos(options.purchase);
  const loan = pos(options.loan);
  const loanMonths = Math.min(120, Math.max(1, Math.floor(pos(options.loanMonths) || 1)));
  const loanPayment = pos(options.loanPayment);
  const loanValid = !loan || (loanPayment > 0 && loanPayment * loanMonths >= loan - 0.005);
  const useLoan = loanValid ? loan : 0;
  if (!loanValid) warnings.push('New loan excluded: enter a payment and term that repay at least the amount borrowed.');
  if (reduction && options.debtId) warnings.push('Payment reduction assumes lender approval, no new fees, and a longer repayment period. It does not erase debt.');
  const salaryIds = new Set(debts.filter(P.isSalary).map(d => d.id));
  const autoToday = payments.filter(p => p.auto && p.paid_on === startKey);
  const netBefore = pos(s.pay_amount) + sum(debts.filter(P.isSalary), d => pos(d.per_cutoff));
  const rows = [], events = [];
  let cash = opening;
  const horizonMonths=options.horizon===12?12:24;
  const horizon=new Date(start.getFullYear(),start.getMonth()+horizonMonths,0);
  const flexible=new Map(debts.filter(P.hasSchedule).map(d=>[d.id,P.debtSchedule(d,s,start,horizon,payments,start)]));
  const income=s.forecast_income||{},annual=income.annual==null?P.estimateAnnualBonus(data):pos(income.annual);
  const annualReceived=y=>(data.payslips||[]).some(p=>p.kind==='bonus'&&P.isThirteenth(p)&&p.pay_date.slice(0,4)===String(y)&&p.pay_date<=startKey)||txs.some(t=>t.kind==='income'&&P.isThirteenth(t)&&t.occurred_on.slice(0,4)===String(y)&&t.occurred_on<=startKey);
  if(!annual)warnings.push('13th-month income is excluded until an estimate or identified bonus payslip is entered.');
  if(debts.some(d=>P.hasSchedule(d)&&d.payment_schedule.frequency==='flexible'))warnings.push('No-fixed-schedule debts remain outstanding unless separately planned.');
  const scheduled = new Set(P.paydaysBetween(start, horizon, s.pay_days || [15,31], s.weekend_rule || 'before').map(key));
  const logged = new Set(paydays.filter(p => p.pay_date <= startKey && pos(p.received) > 0).map(p => p.pay_date));
  const recorded = (arr, fn) => sum(arr.filter(fn), x => x.amount);
  for (let i=0; i<horizonMonths; i++) {
    const first = new Date(start.getFullYear(), start.getMonth()+i, 1);
    const end = new Date(first.getFullYear(), first.getMonth()+1, 0);
    const from = i === 0 ? start : first, m = month(first);
    const row = { month: first, opening: cash, income: 0, payroll: 0, bills: 0, debts: 0, living: 0, family: 0, scenario: 0, end: cash, low: cash, lowDate: key(from) };
    const dayEvents = new Map();
    const schedule = (date, type, amount, title, debt = null) => {
      if (amount <= 0 && !debt) return;
      const dateKey = key(date < from ? from : date);
      const list = dayEvents.get(dateKey) || [];
      list.push({type, amount, title, debt});
      dayEvents.set(dateKey,list);
    };
    for (const b of bills) {
      const due = P.dateIn(first.getFullYear(), first.getMonth(), b.due_day || 1);
      if (P.isDeferred(b,due)) continue;
      const paid = i === 0 ? recorded(txs,t => t.kind === 'bill' && t.bill_id === b.id && sameMonth(t.occurred_on,m) && t.occurred_on <= startKey) : 0;
      schedule(due,'bills',Math.max(0,P.billAmount(b,txs)-paid),b.title);
    }
    for (const d of debts) {
      if (salaryIds.has(d.id) || d.balance <= 0) continue;
      if (i > 0 && d.kind === 'revolving') d.balance = round(d.balance * (1 + P.rateInfo(d).rate));
      if(flexible.has(d.id)){
        const dates=flexible.get(d.id).filter(x=>month(x.due)===m);
        let cut=d.id===options.debtId?reduction:0;
        for(const x of dates){const applied=Math.min(cut,x.amount);cut-=applied;schedule(x.due,'debts',x.amount-applied,d.title,d);}
        continue;
      }
      const due = P.dateIn(first.getFullYear(), first.getMonth(), d.due_day || 31);
      if (P.isDeferred(d,due)) continue;
      // Recorded payments already reduced the stored balance; subtract them from this month's scheduled payment, not the balance.
      const paid = i === 0 ? recorded(payments,p => p.debt_id === d.id && !p.auto && sameMonth(p.paid_on,m) && p.paid_on <= startKey) : 0;
      const monthly = pos(d.monthly_payment) || (d.kind === 'revolving' ? Math.max(500,d.balance * .03) : 0);
      const revised = Math.max(0, monthly - (d.id === options.debtId ? reduction : 0));
      schedule(due,'debts',Math.max(0,revised-paid),d.title,d);
    }
    const familyPaid = i === 0 ? recorded(txs,t=>t.kind==='family_out' && sameMonth(t.occurred_on,m) && t.occurred_on <= startKey) : 0;
    schedule(end,'family',debtsOnly?0:Math.max(0,pos(s.family_limit)-familyPaid),'Family allowance');
    schedule(end,'income',sideIncome,'Scenario additional income');
    const bonusDate=P.dateIn(first.getFullYear(),Math.max(1,Math.min(12,Number(income.month)||12))-1,Math.max(1,Math.min(31,Number(income.day)||15)));
    if(annual&&month(bonusDate)===m&&bonusDate>=from&&!annualReceived(first.getFullYear()))schedule(bonusDate,'income',annual,'Estimated 13th-month pay');
    for(const e of income.extra||[]){if(!sameMonth(e.date,m)||e.date<startKey)continue;
      const logged=txs.some(t=>t.kind==='income'&&t.occurred_on===e.date&&t.occurred_on<=startKey&&String(t.note||'').trim().toLowerCase()===String(e.label||'').trim().toLowerCase()&&Math.abs(Number(t.amount)-Number(e.amount))<.005);
      if(!logged)schedule(P.parseYmd(e.date),'income',pos(e.amount),e.label||'Expected income');}
    if (i === 0) {
      schedule(from,'scenario',purchase,'Scenario purchase');
      schedule(from,'income',useLoan,'Scenario loan proceeds');
    } else if (useLoan && i <= loanMonths) schedule(end,'scenario',loanPayment,'Scenario loan repayment');
    for (let d = from; d <= end; d = P.addDays(d,1)) {
      const dateKey = key(d);
      const apply = (type, amount, title, inflow = false) => {
        amount = round(amount); if (!amount) return;
        row[type] = round(row[type] + amount);
        cash = round(cash + (inflow ? amount : -amount));
        if (cash < row.low) { row.low = cash; row.lowDate = dateKey; }
        events.push({date:dateKey,type,title,amount,balance:cash});
      };
      if (scheduled.has(dateKey)) {
        let deducted = 0;
        for (const debt of debts.filter(x=>salaryIds.has(x.id))) {
          if (debt.balance <= 0 || (debt.deducted_through && dateKey <= debt.deducted_through)) continue;
          const amt = debt.balance - pos(debt.per_cutoff) < 1 ? debt.balance : pos(debt.per_cutoff);
          debt.balance = round(debt.balance - amt);
          deducted += amt;
        }
        if (!logged.has(dateKey)) {
          if (dateKey === startKey) deducted += sum(autoToday,p=>p.amount);
          const gross = pos(s.gross_pay);
          const before = gross ? Math.max(0,gross-pos(P.payIndex(d,s) ? s.deduct_second : s.deduct_first)) : netBefore;
          row.payroll = round(row.payroll + deducted);
          const takeHome = round(before-deducted);
          // Payroll is a net inflow; if deductions exceed pay, show the deficit rather than hiding it.
          row.income = round(row.income + takeHome);
          cash = round(cash + takeHome);
          if (cash < row.low) {row.low=cash;row.lowDate=dateKey;}
          events.push({date:dateKey,type:'salary',title:'Take-home salary',amount:takeHome,balance:cash});
        }
      }
      const items = dayEvents.get(dateKey) || [];
      for (const e of items.filter(x=>x.type==='income')) apply('income',e.amount,e.title,true);
      const spent = dateKey === startKey ? recorded(txs,t=>t.kind==='expense' && t.occurred_on===dateKey) : 0;
      apply('living',Math.max(0,daily-dailyCut-spent),'Daily spending');
      for (const e of items.filter(x=>x.type!=='income')) {
        const amt = e.debt ? Math.min(e.amount,e.debt.balance) : e.amount;
        if (e.debt) e.debt.balance = round(e.debt.balance - amt);
        apply(e.type,amt,e.title);
      }
    }
    row.end = cash;
    row.outflow = round(row.bills+row.debts+row.living+row.family+row.scenario);
    rows.push(row);
  }
  const firstShort = rows.find(r=>r.low < 0) || null;
  const lowest = rows.reduce((a,b)=>a.low <= b.low ? a : b);
  return { opening, daily, dailyCut, rows, events, firstShort, lowest, warnings, loanValid,
    remainingDebt: round(sum(debts,d=>d.balance)), ranking: costRanking(data.debts || [],s) };
}

export function applyRecoveryPlan(data,today,enabled=true){
 const plan=data.settings?.forecast_income?.recovery_plan;
 if(!enabled||!plan?.enabled)return {data,notes:[],refund:0};
 const notes=[],debts=(data.debts||[]).map(d=>({...d})),start=P.ymd(P.startOf(today));
 let refund=0;const extras=[];
 for(const o of plan.overrides||[]){
   const d=debts.find(d=>d.id===o.id);
   if(!d||d.status!==o.expected_status||Math.abs(n(d.balance)-n(o.expected_balance))>.005||Math.abs(n(d.monthly_payment)-n(o.expected_monthly))>.005){
     notes.push('Skipped changed or missing debt: '+(d?.title||'unknown')+'. Review saved plan.');continue;
   }
   if(P.isSalary(d))continue;
   const amount=pos(o.amount),balance=pos(o.balance);
   if(!amount||!balance||!o.start)continue;
   Object.assign(d,{status:'active',balance,monthly_payment:o.frequency==='twice_monthly'?amount*2:amount,kind:d.kind==='revolving'?'installment':d.kind,deferred_until:null,payment_schedule:{frequency:o.frequency||'monthly',start:o.start,amount,days:[15,31]}});
   notes.push(d.title+': hypothetical '+amount.toLocaleString('en-PH')+' per '+P.scheduleLabel(d)+'.');
   if(pos(o.refund)){
     const date=o.refund_date||start;
     const logged=(data.txs||[]).some(t=>t.kind==='income'&&String(t.note||'').trim().toLowerCase()===('refund: '+d.title).toLowerCase()&&Math.abs(n(t.amount)-pos(o.refund))<.005&&t.occurred_on<=start);
     if(!logged){extras.push({date:date<start?start:date,amount:pos(o.refund),label:'Expected refund: '+d.title});refund+=pos(o.refund);}
     else notes.push('Matching refund income already recorded; expected refund excluded.');
   }
 }
 return {data:{...data,debts,settings:{...data.settings,forecast_income:{...data.settings.forecast_income,extra:[...(data.settings.forecast_income?.extra||[]),...extras]}}},notes,refund};
}
export function cutoffForecast(result,today){
 const out=[];let cash=result.opening;
 for(const row of result.rows){
   const m=P.ymd(row.month).slice(0,7),last=new Date(row.month.getFullYear(),row.month.getMonth()+1,0).getDate();
   for(const [first,end] of [[1,15],[16,last]]){
     const endKey=m+'-'+String(end).padStart(2,'0');
     if(endKey<P.ymd(today))continue;
     const ev=result.events.filter(e=>e.date.startsWith(m)&&Number(e.date.slice(-2))>=first&&Number(e.date.slice(-2))<=end);
     const total=(type)=>round(sum(ev.filter(e=>e.type===type),e=>e.amount));
     const salary=total('salary'),other=total('income'),debts=total('debts'),bills=total('bills'),living=total('living'),family=total('family'),scenario=total('scenario');
     const opening=cash,net=round(salary+other-debts-bills-living-family-scenario);cash=round(cash+net);
     out.push({date:endKey,opening,salary,other,debts,bills,living,family,scenario,net,end:cash,low:Math.min(opening,...ev.map(e=>e.balance)),items:ev.filter(e=>['debts','bills','income','scenario'].includes(e.type))});
   }
 }
 return out;
}
