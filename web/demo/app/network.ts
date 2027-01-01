import type { DemoServer } from '../server/server';

/** Запросы к API отвечает код в этой же странице; любой другой адрес закрыт, наружу не уходит ничего. */
export function demoFetch(server: Pick<DemoServer, 'handle'>): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== window.location.origin || !/^\/api(\/|$)/.test(url.pathname)) throw new TypeError(`The demo makes no outside requests: ${url.origin}`);
    request.signal.throwIfAborted();
    const response = await server.handle(request);
    request.signal.throwIfAborted();
    return response;
  };
}
