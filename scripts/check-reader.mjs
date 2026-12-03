import { readerOrigin } from '../src/reader-config.js';

const api = readerOrigin(process.env.ZUKIMANGA_READER_URL, {
  required: process.env.ZUKIMANGA_REQUIRE_READER === '1',
});
if (!api) throw new Error('Set ZUKIMANGA_READER_URL before checking the reader.');
const origin = process.env.READER_ORIGIN || 'https://zukito1411.github.io';
let failure;
for (let attempt = 0; attempt < 3; attempt++) {
  try {
    const response = await fetch(api + '/api/health', {
      headers: { Origin: origin }, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Reader health check returned HTTP ' + response.status);
    const data = await response.json();
    if (data.service !== 'ZukiManga chapter reader' || data.source !== 'MangaDex') {
      throw new Error('The URL does not serve the ZukiManga reader.');
    }
    if (response.headers.get('Access-Control-Allow-Origin') !== origin) {
      throw new Error('The reader does not allow requests from ' + origin);
    }
    console.log('Reader is reachable and accepts requests from ' + origin + '.');
    failure = null;
    break;
  } catch (error) {
    failure = error;
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
if (failure) throw failure;
