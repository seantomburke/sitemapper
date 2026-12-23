import 'should';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { sitemapIndex, urlset, withServer } from './helpers/server.js';

/**
 * Calls fetch() in a process that loads the package like Cloudflare Workers do,
 * with request.workerd.js instead of request.js.
 */
async function fetchInWorker(url: string, options: object = {}) {
  const sitemapper = new URL('../assets/sitemapper.js', import.meta.url);
  const script = `
    import Sitemapper from '${sitemapper}';
    const [url, options] = JSON.parse(process.argv[1]);
    const result = await new Sitemapper(options).fetch(url);
    console.log(JSON.stringify(result));
  `;
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--conditions=workerd',
    '--input-type=module',
    '--eval',
    script,
    JSON.stringify([url, options]),
  ]);
  return JSON.parse(stdout);
}

describe('Cloudflare Workers', function () {
  this.timeout(10000);

  describe('results', function () {
    const xml = urlset('https://example.com/a', 'https://example.com/\u00fc');
    const encoded =
      (encoding: string, body: Buffer) => (_: any, response: any) =>
        response.writeHead(200, { 'Content-Encoding': encoding }).end(body);
    const routes = (baseUrl: string) => ({
      '/plain.xml': xml,
      '/gzip.xml': encoded('gzip', gzipSync(xml)),
      '/brotli.xml': encoded('br', brotliCompressSync(xml)),
      '/file.xml.gz': gzipSync(xml),
      '/redirect.xml': (_: any, response: any) =>
        response.writeHead(302, { Location: '/plain.xml' }).end(),
      '/no-content.xml': (_: any, response: any) =>
        response.writeHead(204).end(),
      '/index.xml': sitemapIndex(
        `${baseUrl}/plain.xml`,
        `${baseUrl}/missing.xml`,
        `${baseUrl}/file.xml.gz`
      ),
      '/slow.xml': () => {}, // never responds
      '/slow-body.xml': (_: any, response: any) => response.write('<urlset>'),
    });

    // Name, path, number of sites, types of errors
    const cases: [string, string, number, (string | undefined)[]][] = [
      ['a sitemap', '/plain.xml', 2, []],
      ['a gzip encoded response', '/gzip.xml', 2, []],
      ['a brotli encoded response', '/brotli.xml', 2, []],
      ['a gzipped file', '/file.xml.gz', 2, []],
      ['a redirect', '/redirect.xml', 2, []],
      ['an index with a missing sitemap', '/index.xml', 4, ['HTTPError']],
      ['a missing sitemap', '/missing.xml', 0, ['HTTPError']],
      ['no content', '/no-content.xml', 0, [undefined]],
      ['a request that times out', '/slow.xml', 0, ['CancelError']],
      ['a response that times out', '/slow-body.xml', 0, ['CancelError']],
    ];

    cases.forEach(([name, path, siteCount, errorTypes]) => {
      it(`should be the same as in Node.js for ${name}`, async function () {
        await withServer(routes, async (baseUrl) => {
          const url = baseUrl + path;
          const options = {
            timeout: errorTypes[0] === 'CancelError' ? 300 : 5000,
          };
          const [inNode, inWorker]: any[] = await Promise.all([
            new Sitemapper(options).fetch(url),
            fetchInWorker(url, options),
          ]);

          // The result of the worker is parsed from JSON, which has no undefined
          inWorker.should.eql(JSON.parse(JSON.stringify(inNode)));
          inWorker.sites.should.have.length(siteCount);
          inWorker.errors.map(({ type }: any) => type).should.eql(errorTypes);
        });
      });
    });
  });

  describe('request headers', function () {
    async function requestHeaders(
      url: (baseUrl: string) => string,
      options = {}
    ) {
      let headers: any;
      await withServer(
        () => ({
          '/sitemap.xml': (request, response) => {
            headers = request.headers;
            response.end(urlset('https://example.com/a'));
          },
        }),
        async (baseUrl) => {
          await fetchInWorker(url(`${baseUrl}/sitemap.xml`), options);
        }
      );
      return headers;
    }

    it('should have a user agent and the credentials of the url', async function () {
      const headers = await requestHeaders((url) =>
        url.replace('//', '//us%40er:p%3Ass%C3%BC@')
      );
      headers['user-agent'].should.equal('sitemapper');
      headers.authorization.should.equal(
        `Basic ${Buffer.from('us@er:p:ss\u00fc').toString('base64')}`
      );
    });

    it('should include the requestHeaders option', async function () {
      const headers = await requestHeaders((url) => url, {
        requestHeaders: { 'User-Agent': 'custom', 'X-Test': 'yes' },
      });
      headers['user-agent'].should.equal('custom');
      headers['x-test'].should.equal('yes');
    });
  });

  it('should return an error instead of ignoring proxyAgent', async function () {
    let requests = 0;
    await withServer(
      () => ({ '/sitemap.xml': () => requests++ }),
      async (baseUrl) => {
        const { errors } = await fetchInWorker(`${baseUrl}/sitemap.xml`, {
          proxyAgent: { http: {} },
        });
        errors.should.have.length(1);
        errors[0].type.should.equal('UnsupportedOptionError');
      }
    );
    requests.should.equal(0);
  });
});
