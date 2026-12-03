import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { createGateway } from '../reader/gateway.mjs';

const port = Number(process.env.READER_PORT || 5174);
const serve = createGateway({ origins: ['http://localhost:5173', 'http://127.0.0.1:5173',
  ...(process.env.READER_ORIGINS ?? '').split(',').filter(Boolean)] });

createServer(async (req, res) => {
  const response = await serve(new Request(new URL(req.url, 'http://localhost:' + port), {
    method: req.method, headers: req.headers,
  }), { waitUntil(promise) { promise.catch(() => {}); } });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) Readable.fromWeb(response.body).pipe(res);
  else res.end();
}).listen(port, '127.0.0.1', () => console.log('ZukiManga chapter service on http://localhost:' + port));
