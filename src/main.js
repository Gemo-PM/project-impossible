import './styles.css';
import { sb, loadAll, upd, upsertNotices, auditLog } from './db.js';
import { esc, icon, toast, money, openModal, field } from './ui.js';
import * as V from './views.js';
import * as F from './forms.js';
import * as P from './plan.js';
import { APP_VERSION } from './config.js';

{
  const ROUTES = {
    dashboard: { label: 'Home', icon: 'home', view: V.dashboard },
    plan: { label: 'Plan', icon: 'plan', view: V.planView },
    tracker: { label: 'Tracker', icon: 'tracker', view: V.tracker },
    debts: { label: 'Debts', icon: 'debts', view: V.debtsView },
    bills: { label: 'Bills', icon: 'bills', view: V.billsView },
    spending: { label: 'Spending', icon: 'spend', view: (st) => V.spendingView(st, filters) },
    settings: { label: 'Settings', icon: 'settings', view: (st) => V.settingsView(st, session?.user?.email) },
  };
  const BOTTOM = ['dashboard', 'plan', 'tracker', 'debts'];
  const root = document.getElementById('app');
  let session = null, st = null, authMode = 'signin', authMsg = null, filters = {}, loading = false;
  let chartObserver = null;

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
    setInterval(() => reload(), 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
  }

  async function reload(first = false) {
    if (!session || loading) return;
    loading = true;
    try {
      const data = await loadAll();
      if (!data.settings) { await sb.from('settings').insert({}); data.settings = (await sb.from('settings').select('*').maybeSingle()).data; }
      st = V.derive(data);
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
    const rows = P.buildNotices({ settings: st.settings, bills: st.data.bills, debts: st.data.debts, txs: st.data.txs, today: st.today, period: st.period });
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
    root.innerHTML = `
    <div class="app">
      <aside class="side">
        <a class="brand" href="#dashboard">${logo()}<span>Project<br>Impossible</span></a>
        <nav aria-label="Main">${Object.entries(ROUTES).map(([k, r]) => `<a href="#${k}" data-route="${k}">${icon(r.icon)}<span>${r.label}</span></a>`).join('')}</nav>
        <button class="side-out" data-action="sign-out">${icon('out')}<span>Sign out</span></button>
        <small class="ver">v${APP_VERSION}</small>
      </aside>
      <div class="main">
        <header class="top">
          <a class="brand mobile-only" href="#dashboard">${logo()}<span>Project Impossible</span></a>
          <h1 class="top-title desktop-only" id="top-title"></h1>
          <div class="top-actions">
            <button class="btn primary desktop-only" data-action="add-tx">${icon('plus', 18)} Log expense</button>
            <button class="icon-btn bell" data-action="open-notices" aria-label="Notifications">${icon('bell')}<span class="bell-count" hidden></span></button>
            <button class="icon-btn mobile-only" data-action="open-more" aria-label="More">${icon('more')}</button>
          </div>
        </header>
        <main id="view" tabindex="-1"></main>
      </div>
      <nav class="bottom" aria-label="Main">${BOTTOM.map((k) => `<a href="#${k}" data-route="${k}">${icon(ROUTES[k].icon)}<span>${ROUTES[k].label}</span></a>`).join('')}
        <button data-action="open-more" class="more-btn">${icon('more')}<span>More</span></button></nav>
      <button class="fab mobile-only" data-action="add-tx" aria-label="Log an expense">${icon('plus', 26)}</button>
      <div class="scrim" id="scrim" hidden></div>
      <aside class="panel" id="panel" hidden aria-label="Notifications"></aside>
      <div class="more-sheet" id="more" hidden>
        ${['spending', 'bills', 'settings'].map((k) => `<a href="#${k}" data-route="${k}">${icon(ROUTES[k].icon)}<span>${ROUTES[k].label}</span></a>`).join('')}
        <button data-action="sign-out">${icon('out')}<span>Sign out</span></button>
      </div>
    </div>`;
  }

  const logo = () => `<svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" class="logo-bg"/>
    <path d="M5 25 L13 12 L18 19 L22 13 L27 25Z" class="logo-m"/><path d="M22 13 V5 M22 5 L28 7.5 L22 10" class="logo-f"/></svg>`;

  function render() {
    if (!st) return;
    const r = route();
    if (!document.getElementById('view')) renderShell();
    const view = document.getElementById('view');
    const keepScroll = view.dataset.route === r ? window.scrollY : 0;
    view.innerHTML = ROUTES[r].view(st);
    view.dataset.route = r;
    document.getElementById('top-title').textContent = { dashboard: 'Dashboard', plan: 'Payday plan' }[r] || ROUTES[r].label;
    document.title = `${ROUTES[r].label} · Project Impossible`;
    document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === r));
    document.querySelector('.more-btn')?.classList.toggle('active', ['spending', 'bills', 'settings'].includes(r));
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
    ['panel', 'more', 'scrim'].forEach((id) => { const el = document.getElementById(id); if (el) el.hidden = true; });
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
    'retry': () => reload(),
    'add-tx': () => F.txForm(),
    'edit-tx': (id) => F.txForm(id),
    'add-debt': () => F.debtForm(),
    'edit-debt': (id) => F.debtForm(id),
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
    'sign-out': async () => { closeOverlays(); await sb.auth.signOut(); st = null; renderAuth(); },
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
    if (a.dataset.action !== 'open-notices' && a.dataset.action !== 'read-all') closeOverlays();
    try { await fn(a.dataset.id, a); } catch (err) { toast(err.message || String(err)); }
  });

  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.action === 'set-strategy') {
      await upd('settings', session.user.id, { strategy: t.value }, 'user_id'); await reload(); toast('Plan updated');
    }
    if (t.dataset.filter && t.dataset.filter !== 'q') { filters[t.dataset.filter] = t.value; render(); }
  });
  let qTimer;
  document.addEventListener('input', (e) => {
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
