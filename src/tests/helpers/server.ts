import { createServer, RequestListener } from 'node:http';
import { AddressInfo, Socket } from 'node:net';

type Route = string | Buffer | RequestListener;

/**
 * Serves `routes` on a random local port while `run` executes, so tests don't
 * depend on external sites. Unknown paths return a 404.
 */
export async function withServer(
  routes: (baseUrl: string) => { [path: string]: Route },
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  let baseUrl = '';
  const server = createServer((request, response) => {
    const route = routes(baseUrl)[request.url || ''];
    if (route === undefined) {
      response.writeHead(404).end();
    } else if (typeof route === 'function') {
      route(request, response);
    } else {
      response.writeHead(200, { 'Content-Type': 'application/xml' }).end(route);
    }
  });

  // server.closeAllConnections() would be simpler, but Node.js 18.0 doesn't have it
  const sockets = new Set<Socket>();
  server.on('connection', (socket) => sockets.add(socket));

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await run(baseUrl);
  } finally {
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => server.close(resolve));
  }
}

const list = (tag: string, urls: string[]) =>
  urls.map((url) => `<${tag}><loc>${url}</loc></${tag}>`).join('');

export const urlset = (...urls: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${list('url', urls)}</urlset>`;

export const sitemapIndex = (...urls: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${list('sitemap', urls)}</sitemapindex>`;
