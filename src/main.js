import './styles.css';
import { sb, loadAll, upd, upsertNotices, auditLog } from './db.js';
import { esc, icon, toast, money, openModal, field, logo } from './ui.js';
import * as V from './views.js';
import { coachView, coachResults } from './coach-view.js';
import * as F from './forms.js';
import * as P from './plan.js';
import { APP_VERSION } from './config.js';
import * as U from './updater.js';
import { NOTES } from './release-notes.js';

{
  const ROUTES = {
    dashboard: { label: 'Home', icon: 'home', view: V.dashboard },
    plan: { label: 'Plan', icon: 'plan', view: V.planView },
    coach: { label: 'Money Coach', icon: 'wallet', view: (st) => coachView(st, coachOptions) },
    tracker: { label: 'Tracker', icon: 'tracker', view: V.tracker },
    debts: { label: 'Debts', icon: 'debts', view: V.debtsView },
    bills: { label: 'Bills', icon: 'bills', view: V.billsView },
    spending: { label: 'Spending', icon: 'spend', view: (st) => V.spendingView(st, filters) },
    payslips: { label: 'Payslips', icon: 'payslip', view: V.payslipsView },
    settings: { label: 'Settings', icon: 'settings', view: (st) => V.settingsView(st, session?.user?.email) },
  };
  const MORE = ['coach', 'tracker', 'spending', 'bills', 'payslips', 'settings'];
  const root = document.getElementById('app');
  let session = null, st = null, authMode = 'signin', authMsg = null, filters = {}, loading = false;
  let chartObserver = null, updateInfo = null, coachOptions = {};

  const route = () => (ROUTES[location.hash.slice(1)] ? location.hash.slice(1) : 'dashboard');

  // ---------- Boot ----------
  async function start() {
    const { data } = await sb.auth.getSession();
    session = data.session;
    sb.auth.onAuthStateChange((event, s) => {
      const was = session?.user?.id;
      session = s;
      if (event === 'PASSWORD_RECOVERY') return newPassword();
      if ((s?.user?.id || null) !== (was || null)) s ? boot() : renderAuth();
    });
    session ? boot() : renderAuth();
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  async function boot() {
    renderShell();
    document.getElementById('view').innerHTML = '<div class="loading" role="status"><span class="spinner"></span>Loading your numbers…</div>';
    await reload(true);
    const fresh = U.whatsNew(NOTES);
    if (fresh) showNotes(APP_VERSION, fresh);
    checkUpdates();
    setInterval(() => reload(), 5 * 60 * 1000);
    setInterval(checkUpdates, 6 * 3600 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
  }

  // ---------- Updates ----------
  async function checkUpdates() {
    try { updateInfo = await U.checkForUpdate(); if (updateInfo) render(); } catch { /* offline: try again later */ }
  }
  function showNotes(version, lines) {
    openModal(`What's new in ${version}`, `<ul class="notes">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`, null);
  }
  async function runUpdate() {
    if (!updateInfo) return;
    const u = updateInfo;
    openModal(`Update to ${u.version}`, `
      ${u.notes.length ? `<ul class="notes">${u.notes.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      <div class="dl" id="dl" hidden><div class="bar"><span id="dl-bar" style="width:0"></span></div><p class="muted" id="dl-txt">Downloading…</p></div>
      <p class="hint">${U.platform() === 'android' ? 'When the download finishes, Android asks to install. Tap <b>Install</b>. Your data stays: it is saved online.'
        : 'The app closes, installs the update and opens again. Your data stays: it is saved online.'}</p>`, async (fd, form) => {
      form.querySelector('#dl').hidden = false;
      const mb = u.size ? ` of ${(u.size / 1048576).toFixed(0)} MB` : '';
      await U.installUpdate(u, (p) => {
        const bar = document.getElementById('dl-bar'), txt = document.getElementById('dl-txt');
        if (!bar) return;
        bar.style.width = `${Math.max(0, p)}%`;
        txt.textContent = p >= 100 ? 'Installing…' : p >= 0 ? `Downloading… ${p}%${mb}` : 'Downloading…';
      });
      return false;
    }, { submitLabel: 'Update now' });
  }

  async function reload(first = false) {
    if (!session || loading) return;
    loading = true;
    try {
      const data = await loadAll();
      if (!data.settings) { await sb.from('settings').insert({}); data.settings = (await sb.from('settings').select('*').maybeSingle()).data; }
      st = V.derive(data);
      st.update = updateInfo;
      F.setFormContext({ st, reload, userId: session.user.id });
      render();
      syncNotices(first).catch(() => {});
    } catch (e) {
      document.getElementById('view').innerHTML = `<div class="empty"><h3>Can't load your data</h3><p>${esc(e.message || e)}</p>
        <button class="btn primary" data-action="retry">Try again</button></div>`;
    } finally { loading = false; }
  }

  // ---------- Notifications ----------
  async function syncNotices(first) {
    const rows = P.buildNotices({ settings: st.settings, bills: st.data.bills, debts: st.data.debts, txs: st.data.txs, today: st.today, period: st.period, payments:st.data.payments });
    const have = new Set(st.data.notices.map((x) => x.key));
    const fresh = rows.filter((r) => !have.has(r.key));
    if (!fresh.length) return;
    await upsertNotices(fresh.map((r) => ({ ...r, user_id: session.user.id })));
    const { data } = await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(100);
    if (data) { st.data.notices = data; updateBell(); }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const r of fresh.slice(0, 3)) try { new Notification(r.title, { body: r.body || '', icon: './icon-192.png', tag: r.key }); } catch { /* not allowed here */ }
    } else if (!first) toast(fresh[0].title);
  }
  function updateBell() {
    const n = st.data.notices.filter((x) => !x.read_at).length;
    document.querySelectorAll('.bell-count').forEach((b) => { b.textContent = n > 9 ? '9+' : n; b.hidden = !n; });
  }

  // ---------- Rendering ----------
  function renderAuth() {
    document.title = 'Project Impossible';
    root.innerHTML = V.authView(authMode, authMsg);
    const form = document.getElementById('auth-form');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const email = (fd.get('email') || '').toString().trim(), password = (fd.get('password') || '').toString();
      const btn = form.querySelector('[type=submit]'); btn.disabled = true;
      try {
        if (!email) throw new Error('Enter your email.');
        if (authMode === 'reset') {
          const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
          if (error) throw error;
          authMsg = { ok: true, text: 'Check your email for the reset link.' };
        } else if (authMode === 'signup') {
          if (password.length < 8) throw new Error('Use at least 8 characters for the password.');
          const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
          if (error) throw error;
          if (!data.session) { authMode = 'signin'; authMsg = { ok: true, text: 'Account created. Open the link we emailed you, then sign in.' }; }
        } else {
          const { error } = await sb.auth.signInWithPassword({ email, password });
          if (error) throw error;
          authMsg = null; return;
        }
      } catch (err) { authMsg = { ok: false, text: err.message || String(err) }; }
      btn.disabled = false; renderAuth();
    };
    root.querySelectorAll('[data-auth]').forEach((b) => (b.onclick = () => { authMode = b.dataset.auth; authMsg = null; renderAuth(); }));
  }

  function newPassword() {
    openModal('Set a new password',
      field('New password', '<input name="password" id="f-password" type="password" minlength="8" autocomplete="new-password" required>'),
      async (fd) => {
        const p = (fd.get('password') || '').toString();
        if (p.length < 8) throw new Error('Use at least 8 characters.');
        const { error } = await sb.auth.updateUser({ password: p }); if (error) throw error;
        toast('Password updated');
      });
  }

  function renderShell() {
    const nav = (k) => `<a href="#${k}" data-route="${k}">${icon(ROUTES[k].icon)}<span>${ROUTES[k].label}</span></a>`;
    root.innerHTML = `
    <div class="app">
      <aside class="side">
        <a class="brand" href="#dashboard">${logo()}<span>Project<br>Impossible</span></a>
        <nav aria-label="Main">${Object.keys(ROUTES).map(nav).join('')}</nav>
        <button class="side-out" data-action="sign-out">${icon('out')}<span>Sign out</span></button>
        <small class="ver">v${APP_VERSION}</small>
      </aside>
      <div class="main">
        <header class="top">
          <a class="brand mobile-only" href="#dashboard">${logo(32)}<span>Project Impossible</span></a>
          <h1 class="top-title desktop-only" id="top-title"></h1>
          <div class="top-actions">
            <button class="btn primary desktop-only" data-action="open-add">${icon('plus', 18)} Add</button>
            <button class="icon-btn bell" data-action="open-notices" aria-label="Notifications">${icon('bell')}<span class="bell-count" hidden></span></button>
          </div>
        </header>
        <main id="view" tabindex="-1"></main>
      </div>
      <nav class="bottom" aria-label="Main">${nav('dashboard')}${nav('plan')}
        <button class="plus" data-action="open-add" aria-label="Add">${icon('plus', 28)}</button>
        ${nav('debts')}<button data-action="open-more" class="more-btn">${icon('more')}<span>More</span></button></nav>
      <div class="scrim" id="scrim" hidden></div>
      <aside class="panel" id="panel" hidden aria-label="Notifications"></aside>
      <div class="more-sheet" id="more" hidden>
        ${MORE.map(nav).join('')}
        <button data-action="sign-out">${icon('out')}<span>Sign out</span></button>
      </div>
      <div class="add-sheet" id="add" hidden role="dialog" aria-label="Add"></div>
    </div>`;
  }

  // One + for everything: money in, money out, accounts.
  function addSheet() {
    const sal = st.payday.salary;
    const day = (d) => esc(P.parseYmd(P.ymd(d)).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }));
    const paid = st.data.paydays.some((p) => p.pay_date === P.ymd(st.period.start));
    const o = (action, cls, ic, title, note, hl = false) => `<button class="opt ${hl ? 'hl' : ''}" data-action="${action}">
      <span class="oic ${cls}">${icon(ic, 20)}</span><span class="grow"><b>${title}</b><small>${note}</small></span></button>`;
    return `<h2>What do you want to add?</h2>
      <p class="grp">Money in</p>
      ${o('receive-pay', 'g-mint', 'income', 'Salary', paid ? `${day(st.period.start)} recorded · next payday ${day(st.period.next)}`
        : `Payday ${day(st.period.start)} · take-home ${money(sal.takeHome)}`, !paid)}
      ${o('add-income', 'g-sky', 'gift', 'Other income or family help', 'Sideline, 13th month, bonus, gift, refund')}
      <p class="grp">Money out</p>
      ${o('quick-cash', 'g-amber', 'cash', 'Small cash spend', 'Jeep, tubig, candy · two taps')}
      ${o('add-tx', 'g-rose', 'minus', 'Expense', 'Food, fare, load, anything')}
      ${o('pay-picker', 'g-violet', 'check', 'Pay a debt or bill', 'Atome, Meralco, PLDT…')}
      <p class="grp">Accounts</p>
      ${o('wallets', 'g-amber', 'bank', 'Banks and e-wallets', 'Add BPI, GCash, Maya · move money between them')}
      ${o('count-cash', 'g-mint', 'cash', 'Count my cash', 'Make the Cash balance match your wallet')}
      ${o('add-payslip', 'g-violet', 'payslip', 'Payslip', 'Log the numbers from a payslip')}`;
  }

  function render() {
    if (!st) return;
    const r = route();
    if (!document.getElementById('view')) renderShell();
    const view = document.getElementById('view');
    const keepScroll = view.dataset.route === r ? window.scrollY : 0;
    st.update = updateInfo;
    view.innerHTML = ROUTES[r].view(st);
    view.dataset.route = r;
    if(r==='debts')filterDebts();
    document.getElementById('top-title').textContent = { dashboard: 'Dashboard', plan: 'Payday plan' }[r] || ROUTES[r].label;
    document.title = `${ROUTES[r].label} · Project Impossible`;
    document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === r));
    document.querySelector('.more-btn')?.classList.toggle('active', MORE.includes(r));
    updateBell();
    window.scrollTo(0, keepScroll);
    const svg = document.getElementById('debt-chart');
    chartObserver?.disconnect();
    if (svg) { chartObserver = new ResizeObserver(() => V.drawDebtChart(svg, st)); chartObserver.observe(svg); }
  }

  window.addEventListener('hashchange', () => { closeOverlays(); render(); document.getElementById('view')?.focus({ preventScroll: true }); window.scrollTo(0, 0); });

  // ---------- Overlays ----------
  function openPanel() {
    const p = document.getElementById('panel');
    p.innerHTML = V.noticesPanel(st); p.hidden = false; document.getElementById('scrim').hidden = false;
    setTimeout(markAllRead, 2500);
  }
  function closeOverlays() {
    ['panel', 'more', 'add', 'scrim'].forEach((id) => { const el = document.getElementById(id); if (el) el.hidden = true; });
  }
  async function markAllRead() {
    const unread = st.data.notices.filter((x) => !x.read_at);
    if (!unread.length) return;
    const now = new Date().toISOString();
    await sb.from('notifications').update({ read_at: now }).is('read_at', null);
    unread.forEach((x) => { x.read_at = now; });
    updateBell();
  }

  // ---------- Actions ----------
  const sortedActive = () => [...st.active].sort(P.byPriority);
  const actions = {
    'coach-reset': () => { coachOptions = {}; render(); },
    'retry': () => reload(),
    'add-tx': () => F.txForm(),
    'add-income': () => F.txForm(null, 'income'),
    'quick-cash': () => F.quickCash(),
    'count-cash': () => F.countCash(),
    'install-update': () => runUpdate(),
    'check-update': async () => { toast('Checking…'); updateInfo = await U.checkForUpdate({ manual: true }); render(); toast(updateInfo ? `Version ${updateInfo.version} is out` : 'You have the latest version'); },
    'whats-new': () => showNotes(APP_VERSION, NOTES[APP_VERSION] || []),
    'open-add': () => { const a = document.getElementById('add'); a.innerHTML = addSheet(); a.hidden = false; document.getElementById('scrim').hidden = false; },
    'pay-picker': () => F.payPicker(),
    'wallets': () => F.walletsModal(),
    'transfer': () => F.transferForm(),
    'add-payslip': () => F.payslipForm(),
    'edit-payslip': (id) => F.payslipForm(id),
    'use-payslips': () => F.usePayslipAverages(),
    'edit-tx': (id) => F.txForm(id),
    'add-debt': () => F.debtForm(),
    'edit-debt': (id) => F.debtForm(id),
    'debt-schedule': (id) => F.debtScheduleForm(id),
    'forecast-income': () => F.forecastIncomeForm(),
    'recovery-plan': () => F.recoveryPlanForm(),
    'pay-debt': (id, el) => F.payDebtForm(id, Number(el.dataset.amount) || null),
    'debt-history': (id) => F.debtHistory(id),
    'hold-debt': (id) => F.holdForm(id),
    'renew-debt': (id) => F.renewForm(id),
    'defer-debt': (id) => F.deferForm(id, 'debts'),
    'defer-bill': (id) => F.deferForm(id, 'bills'),
    'resume-debt': async (id) => { await upd('debts', id, { status: 'active', hold_reason: null, review_on: null, review_rule: null }); await reload(); toast('Back in the plan'); },
    'pin-debt': async (id) => { const d = st.data.debts.find((x) => x.id === id); await upd('debts', id, { pinned: !d.pinned }); await reload(); toast(d.pinned ? 'Unpinned' : `${d.title} will be paid first`); },
    'rank-up': (id) => moveRank(id, -1),
    'rank-down': (id) => moveRank(id, 1),
    'add-bill': () => F.billForm(),
    'edit-bill': (id) => F.billForm(id),
    'pay-bill': (id, el) => F.payBillForm(id, Number(el.dataset.amount) || null),
    'receive-pay': () => F.receivePayForm(),
    'edit-pay': () => F.payForm(),
    'edit-goal': (id) => F.goalForm(id),
    'add-wallet': () => F.walletForm(),
    'edit-wallet': (id) => F.walletForm(id),
    'edit-payee': (id) => F.payeeForm(id),
    'open-notices': () => openPanel(),
    'open-more': () => { document.getElementById('more').hidden = false; document.getElementById('scrim').hidden = false; },
    'read-all': async () => { await markAllRead(); openPanel(); },
    'enable-notify': async () => { try { await Notification.requestPermission(); } catch { /* ignored */ } render(); },
    'load-audit': async () => {
      const box = document.getElementById('audit');
      box.innerHTML = '<p class="muted">Loading…</p>';
      const rows = await auditLog(80);
      box.innerHTML = rows.length ? `<ul class="list audit">${rows.map((r) => {
        const x = r.new_data || r.old_data || {};
        const what = x.title || x.name || x.note || x.label || (x.amount ? money(x.amount) : '') || r.table_name;
        return `<li><span class="date">${esc(new Date(r.at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span>
          <span class="grow"><b>${esc({ insert: 'Added', update: 'Changed', delete: 'Deleted' }[r.action])}</b> ${esc(r.table_name.replace(/_/g, ' '))}: ${esc(what)}</span></li>`;
      }).join('')}</ul>` : '<p class="muted">No changes yet.</p>';
    },
    'sign-out': async () => { closeOverlays(); await sb.auth.signOut(); st = null; coachOptions = {}; renderAuth(); },
  };

  async function moveRank(id, dir) {
    const list = sortedActive();
    const i = list.findIndex((d) => d.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    if (list[i].priority !== list[j].priority) { toast(`Change the priority to move it past ${list[j].title}`); return; }
    [list[i], list[j]] = [list[j], list[i]];
    await Promise.all(list.map((d, k) => (d.rank !== k ? upd('debts', d.id, { rank: k }) : null)).filter(Boolean));
    await reload();
  }

  document.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-action]');
    if (e.target.id === 'scrim') return closeOverlays();
    if (e.target.closest('[data-route]') && e.target.closest('#more')) closeOverlays();
    const nav = e.target.closest('[data-nav]');
    if (nav) { location.hash = nav.dataset.nav; return; }
    if (!a || a.tagName === 'SELECT' || a.tagName === 'INPUT') return;
    const fn = actions[a.dataset.action];
    if (!fn) return;
    if (!['open-notices', 'read-all'].includes(a.dataset.action)) closeOverlays();
    try { await fn(a.dataset.id, a); } catch (err) { toast(err.message || String(err)); }
  });

  function filterDebts(){
    const q=(document.getElementById('debt-search')?.value||'').trim().toLowerCase(),status=document.getElementById('debt-status')?.value||'all';let count=0,total=0;
    document.querySelectorAll('[data-debt-search-row]').forEach(el=>{const ok=el.dataset.debtName.toLowerCase().includes(q)&&(status==='all'||el.dataset.debtStatus===status);el.hidden=!ok;el.style.display=ok?'':'none';if(ok){count++;total+=Number(el.dataset.debtBalance)||0;}});
    document.querySelectorAll('#view section.card').forEach(el=>{const rows=[...el.querySelectorAll('[data-debt-search-row]')];if(rows.length)el.hidden=rows.every(x=>x.hidden);});
    const out=document.getElementById('debt-search-count');if(out)out.textContent=count+' matching debts · ₱'+total.toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
  }
  document.addEventListener('change', async (e) => {
    if(e.target.id==='debt-status'){filterDebts();return;}
    const t = e.target;
    if (t.dataset.coach && st && route() === 'coach') {
      coachOptions[t.dataset.coach] = t.value;
      document.getElementById('coach-results').innerHTML = coachResults(st, coachOptions);
      return;
    }
    if (t.dataset.action === 'set-strategy') {
      await upd('settings', session.user.id, { strategy: t.value }, 'user_id'); await reload(); toast('Plan updated');
    }
    if (t.dataset.filter && t.dataset.filter !== 'q') { filters[t.dataset.filter] = t.value; render(); }
  });
  let qTimer;
  document.addEventListener('input', (e) => {
    if(e.target.id==='debt-search'){filterDebts();return;}
    const t = e.target;
    if (t.dataset.coach && st && route() === 'coach') {
      coachOptions[t.dataset.coach] = t.value;
      document.getElementById('coach-results').innerHTML = coachResults(st, coachOptions);
      return;
    }
    if (e.target.dataset.filter !== 'q') return;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      filters.q = e.target.value; render();
      const q = document.getElementById('f-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length);
    }, 250);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeOverlays(); });

  start();
}
