import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { createGateway } from '../reader/gateway.mjs';

const port = Number(process.env.READER_PORT || 5174);
const host = process.env.READER_HOST || '127.0.0.1';
const publicUrl = new URL(process.env.READER_PUBLIC_URL || 'http://localhost:' + port);
if (publicUrl.username || publicUrl.password || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash ||
    !['http:', 'https:'].includes(publicUrl.protocol)) throw new Error('READER_PUBLIC_URL must be an HTTP(S) origin.');
const list = name => (process.env[name] ?? '').split(',').map(value => value.trim()).filter(Boolean);
const serve = createGateway({
  origins: ['https://zukito1411.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173',
    ...list('READER_ORIGINS')],
  excludedGroups: list('DEX_EXCLUDED_GROUPS'),
  excludedChapters: list('DEX_EXCLUDED_CHAPTERS'),
});

createServer(async (req, res) => {
  const response = await serve(new Request(new URL(req.url, publicUrl), {
    method: req.method, headers: req.headers,
  }), { waitUntil(promise) { promise.catch(() => {}); } });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) Readable.fromWeb(response.body).pipe(res);
  else res.end();
}).listen(port, host, () => console.log('ZukiManga chapter service on http://' + host + ':' + port));
