const KEY = 'zukimanga-reading-zoom-v1';
export function normalizeZoom(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(200, Math.max(100, Math.round(number / 25) * 25)) : 100;
}
export function readZoom() {
  try { return normalizeZoom(localStorage.getItem(KEY) ?? 100); } catch { return 100; }
}
export function saveZoom(value) {
  const zoom = normalizeZoom(value);
  try { localStorage.setItem(KEY, String(zoom)); } catch { /* Reading remains usable without storage. */ }
  return zoom;
}
