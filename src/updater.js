// In-app updater. Checks the latest GitHub release; on Android and Windows it downloads and installs it.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { APP_VERSION, GITHUB_REPO } from './config.js';

const AppUpdater = registerPlugin('AppUpdater');
const LAST = 'pi-update-check', SEEN = 'pi-seen-version';

export function platform() {
  if (Capacitor.isNativePlatform?.() && Capacitor.getPlatform() === 'android') return 'android';
  if (window.desktopApp?.installUpdate) return 'windows';
  return 'web';
}

// 1.10.0 > 1.9.3
export function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0; }
  return false;
}

// Pick the file for this device from a GitHub release.
export function pickAsset(release, where) {
  const assets = release?.assets || [];
  const test = where === 'android' ? /^Project-Impossible-[\d.]+\.apk$/ : /^Project-Impossible-Setup-[\d.]+\.exe$/;
  return assets.find((a) => test.test(a.name)) || null;
}

// Returns { version, notes, url, size } when a newer version is out, otherwise null.
// Automatic checks run at most every 6 hours; a manual check always runs.
export async function checkForUpdate({ manual = false } = {}) {
  const where = platform();
  if (where === 'web') return null;
  const last = Number(localStorage.getItem(LAST)) || 0;
  if (!manual && Date.now() - last < 6 * 3600 * 1000) {
    const cached = JSON.parse(localStorage.getItem(LAST + '-hit') || 'null');
    return cached && newer(cached.version, APP_VERSION) ? cached : null;
  }
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
  if (!res.ok) throw new Error(`Can't reach the update server (${res.status}).`);
  const rel = await res.json();
  localStorage.setItem(LAST, String(Date.now()));
  const version = String(rel.tag_name || '').replace(/^v/, '');
  const asset = pickAsset(rel, where);
  const hit = asset && newer(version, APP_VERSION)
    ? { version, notes: String(rel.body || '').split('\n').map((l) => l.replace(/^[-*]\s*/, '').trim()).filter(Boolean).slice(0, 12), url: asset.browser_download_url, size: asset.size }
    : null;
  localStorage.setItem(LAST + '-hit', JSON.stringify(hit));
  return hit;
}

// Download and install. onProgress gets 0–100 (or -1 when the size is unknown).
export async function installUpdate(info, onProgress = () => {}) {
  const where = platform();
  if (where === 'android') {
    const ok = await AppUpdater.canInstall().then((r) => r.allowed).catch(() => true);
    if (!ok) { await AppUpdater.openInstallSettings(); throw new Error('Allow "Install unknown apps" for Project Impossible, then tap Update now again.'); }
    const sub = await AppUpdater.addListener('progress', (p) => onProgress(p.percent));
    try { await AppUpdater.install({ url: info.url }); } finally { sub.remove(); }
    return;
  }
  if (where === 'windows') {
    window.desktopApp.onUpdateProgress(onProgress);
    await window.desktopApp.installUpdate(info.url);
    return;
  }
  location.reload();
}

// The version notes to show once after updating, or null.
export function whatsNew(notes) {
  const seen = localStorage.getItem(SEEN);
  localStorage.setItem(SEEN, APP_VERSION);
  return seen !== APP_VERSION && notes[APP_VERSION] ? notes[APP_VERSION] : null;
}
