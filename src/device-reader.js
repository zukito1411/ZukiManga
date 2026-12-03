import { createGateway } from '../reader/gateway.mjs';

// Android intercepts these URLs in-process. There is no listening HTTP server.
export const deviceResource = target => new URL('/native?url=' + encodeURIComponent(target), import.meta.url).href;
export function createDeviceReader() {
  return createGateway({
    fetcher: (url, init) => fetch(deviceResource(url), { signal: init?.signal }),
    resourceUrl: deviceResource,
  });
}
