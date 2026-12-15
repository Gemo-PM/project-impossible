// Small UI helpers shared by every screen.

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const peso = (n, cents = false) => {
  const v = Number(n) || 0;
  const s = Math.abs(v).toLocaleString('en-PH', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
  return `${v < 0 ? '−\u2060' : ''}₱${s}`;
};
// Whole pesos unless the amount has centavos.
export const money = (n) => peso(n, Math.round(Number(n) * 100) % 100 !== 0);

export const shortDate = (d) => (typeof d === 'string' ? new Date(d + 'T00:00:00') : d)
  .toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
export const longDate = (d) => (typeof d === 'string' ? new Date(d + 'T00:00:00') : d)
  .toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
export const monthYear = (d) => (typeof d === 'string' ? new Date(d + 'T00:00:00') : d)
  .toLocaleDateString('en-PH', { month: 'short', year: 'numeric' });

export const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);

const P = {
  home: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  plan: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3M8 17h6"/>',
  tracker: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  debts: '<rect x="2.5" y="5.5" width="19" height="13" rx="2"/><path d="M2.5 10h19M6 15h4"/>',
  bills: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  spend: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  pin: '<path d="M12 17v5M8 3h8l-1 6 3 3v2H6v-2l3-3z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  check: '<path d="M5 12.5 10 17l9-10"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 5v14l12-7z"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16 14.5h1"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/>',
  bank: '<path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  cash: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>',
  income: '<path d="M12 4v12M6.5 10.5 12 16l5.5-5.5M5 20h14"/>',
  minus: '<path d="M5 12h14"/>',
  swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
  payslip: '<path d="M6 2.5h9l4 4V21.5H6zM14.5 2.5V7H19M9 11h7M9 14.5h7M9 18h4"/>',
  gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8.5h14V12M12 8v12.5M12 8c-2-4-6-3.5-5.5-1S11 8 12 8c1 0 5 1 5.5-1S14 4 12 8"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
};
// Logo: a line breaking upward, on the app gradient.
let logoN = 0;
export const logo = (size = 34) => { const id = `lg${++logoN}`; return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#34e3a4"/><stop offset=".55" stop-color="#2bb8ff"/><stop offset="1" stop-color="#8b7bff"/></linearGradient></defs>
  <rect width="64" height="64" rx="18" fill="url(#${id})"/>
  <path d="M14 46 27 31l8 7 15-18" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M41 19h10v10" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="14" cy="46" r="4" fill="#fff"/></svg>`; };

export const icon = (name, size = 22) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

// ---------- Toasts ----------
export function toast(msg, action) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  const span = document.createElement('span');
  span.textContent = msg;
  el.append(span);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = action.label; b.className = 'link';
    b.onclick = () => { el.remove(); action.run(); };
    el.append(b);
  }
  box.append(el);
  setTimeout(() => el.remove(), action ? 7000 : 3500);
}

// ---------- Modal ----------
let onSubmit = null;
export function openModal(title, bodyHtml, submit, { submitLabel = 'Save', danger = null } = {}) {
  const dlg = document.getElementById('modal');
  dlg.innerHTML = `<form method="dialog" class="sheet" novalidate>
    <header class="sheet-head"><h2>${esc(title)}</h2>
      <button type="button" class="icon-btn" data-close aria-label="Close">${icon('close')}</button></header>
    <div class="sheet-body">${bodyHtml}</div>
    <p class="form-error" role="alert" hidden></p>
    <footer class="sheet-foot">
      ${danger ? `<button type="button" class="btn ghost danger" data-danger>${esc(danger.label)}</button>` : ''}
      <span class="grow"></span>
      <button type="button" class="btn ghost" data-close>Cancel</button>
      ${submit ? `<button type="submit" class="btn primary">${esc(submitLabel)}</button>` : ''}
    </footer></form>`;
  onSubmit = submit;
  const form = dlg.querySelector('form');
  dlg.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => closeModal()));
  if (danger) dlg.querySelector('[data-danger]').onclick = async () => {
    try { await danger.run(); closeModal(); } catch (e) { showFormError(e); }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!onSubmit) return closeModal();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const ok = await onSubmit(new FormData(form), form);
      if (ok !== false) closeModal();
    } catch (err) { showFormError(err); } finally { btn.disabled = false; }
  };
  if (!dlg.open) dlg.showModal();
  const first = form.querySelector('.sheet-body input:not([type=hidden]):not([type=radio]):not([type=checkbox]), .sheet-body select, .sheet-body textarea');
  if (first && window.matchMedia('(pointer: fine)').matches) first.focus();
  return form;
}
export function closeModal() { const d = document.getElementById('modal'); if (d.open) d.close(); onSubmit = null; }
// Turn database check errors into plain words.
const CHECKS = {
  renew_days: 'Renewal moves the due date by 1 to 365 days.',
  due_day: 'Due day is a day of the month, 1 to 31.',
  term_months: 'Number of months is 1 to 600.',
  notify_days_before: 'Reminders can be 0 to 7 days before.',
  title: 'Name is 1 to 80 characters.',
  name: 'Name is 1 to 60 characters.',
  category: 'Category is 1 to 40 characters.',
  amount: 'Amount must be more than zero.',
};
export function friendlyError(err) {
  const msg = err?.message || String(err);
  const m = msg.match(/check constraint "\w+?_(\w+)_check"/);
  if (m) {
    const col = Object.keys(CHECKS).find((k) => m[1] === k || m[1].endsWith(k));
    return col ? CHECKS[col] : 'One of the numbers is out of range or negative. Check the fields and try again.';
  }
  if (/duplicate key|unique/i.test(msg)) return 'You already have one with that name.';
  return msg;
}
export function showFormError(err) {
  const p = document.querySelector('#modal .form-error');
  if (!p) return toast(friendlyError(err));
  p.textContent = friendlyError(err); p.hidden = false;
}

// ---------- Form fields ----------
export const field = (label, input, hint = '') =>
  `<label class="field"><span class="lbl">${esc(label)}</span>${input}${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
export const num = (name, value = '', attrs = '') =>
  `<input name="${name}" id="f-${name}" type="number" inputmode="decimal" step="0.01" min="0" value="${esc(value)}" ${attrs}>`;
export const text = (name, value = '', attrs = '') =>
  `<input name="${name}" id="f-${name}" type="text" value="${esc(value)}" ${attrs}>`;
export const dateInput = (name, value = '', attrs = '') =>
  `<input name="${name}" id="f-${name}" type="date" value="${esc(value)}" ${attrs}>`;
export const select = (name, options, value = '', attrs = '') =>
  `<select name="${name}" id="f-${name}" ${attrs}>${options.map(([v, l]) =>
    `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
export const chips = (name, options, value = '', type = 'radio') =>
  `<div class="chips" role="${type === 'radio' ? 'radiogroup' : 'group'}">${options.map(([v, l]) =>
    `<label class="chip"><input type="${type}" name="${name}" value="${esc(v)}" ${String(v) === String(value) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
export const toggle = (name, label, on = false) =>
  `<label class="switch"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span class="track"></span><span>${esc(label)}</span></label>`;

export const n = (fd, k) => { const v = fd.get(k); return v === null || v === '' ? null : Number(v); };
export const s = (fd, k) => { const v = (fd.get(k) ?? '').toString().trim(); return v || null; };
