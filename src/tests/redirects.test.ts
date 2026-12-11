import * as assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import Sitemapper from '../../lib/assets/sitemapper.js';

describe('Sitemapper.fetch redirect handling', function () {
  let origin: string;
  const redirects: Record<string, string> = {
    '/entry.xml': '/next.xml',
    '/next.xml': '/pages.xml',
    '/index-entry.xml': '/index.xml',
    '/error-entry.xml': '/missing.xml',
  };
  const server = createServer((request, response) => {
    const path = request.url ?? '';
    const location = redirects[path];
    if (location) {
      response.writeHead(301, { location }).end();
    } else if (path === '/index.xml') {
      response.end(
        `<sitemapindex><sitemap><loc>${origin}/entry.xml</loc></sitemap></sitemapindex>`
      );
    } else if (path === '/pages.xml') {
      response.end(`<urlset><url><loc>${origin}/page</loc></url></urlset>`);
    } else {
      response.writeHead(404).end();
    }
  });

  before(async function () {
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve)
    );
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async function () {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  it('reports the final URL after multiple redirects', async function () {
    const requestedUrl = `${origin}/entry.xml`;
    const sitemap = new Sitemapper({ url: requestedUrl });
    const result = await sitemap.fetch();
    assert.deepEqual(result, {
      url: `${origin}/pages.xml`,
      sites: [`${origin}/page`],
      errors: [],
    });
    assert.equal(sitemap.url, requestedUrl);
  });

  it('reports the root index URL when a child also redirects', async function () {
    const result = await new Sitemapper().fetch(`${origin}/index-entry.xml`);
    assert.deepEqual(result, {
      url: `${origin}/index.xml`,
      sites: [`${origin}/page`],
      errors: [],
    });
  });

  it('uses the requested URL when only a child redirects', async function () {
    const requestedUrl = `${origin}/index.xml`;
    const result = await new Sitemapper().fetch(requestedUrl);
    assert.equal(result.url, requestedUrl);
    assert.deepEqual(result.sites, [`${origin}/page`]);
  });

  it('uses the requested URL when the redirect target fails', async function () {
    const requestedUrl = `${origin}/error-entry.xml`;
    const result = await new Sitemapper().fetch(requestedUrl);
    assert.equal(result.url, requestedUrl);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].url, requestedUrl);
  });
});
