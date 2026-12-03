// Shared by the browser and deployment scripts. A reader serves /api at its origin.
export function readerOrigin(value, { required = false } = {}) {
  if (!value || !String(value).trim()) {
    if (required) throw new Error('Set ZUKIMANGA_READER_URL to your deployed reader URL before publishing. See docs/hosting.md.');
    return '';
  }
  let url;
  try { url = new URL(String(value).trim()); }
  catch { throw new Error('The reader URL must be an absolute HTTPS origin.'); }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('The reader URL must be an HTTPS origin without a path or credentials (HTTP is allowed on localhost).');
  }
  if (url.hostname === 'chatgpt.site' || url.hostname.endsWith('.chatgpt.site')) {
    throw new Error('Use an independently hosted reader instead of a ChatGPT Site. See docs/hosting.md.');
  }
  if (required && local) throw new Error('A published app needs a public HTTPS reader URL, not localhost.');
  return url.origin;
}
