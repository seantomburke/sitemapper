import 'should';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { sitemapIndex, urlset, withServer } from './helpers/server.js';

/** Collects everything that is yielded, and the error thrown at the end. */
async function collect(iterable: AsyncIterable<any>) {
  const sites: any[] = [];
  let error: any;
  try {
    for await (const site of iterable) {
      sites.push(site);
    }
  } catch (e) {
    error = e;
  }
  return { sites, error };
}

/** An index with three sitemaps, one of them nested. Logs the requested paths. */
const nestedIndex = (baseUrl: string, requests: string[] = []) => {
  const files: { [path: string]: string } = {
    '/index.xml': sitemapIndex(
      `${baseUrl}/a.xml`,
      `${baseUrl}/nested.xml`,
      `${baseUrl}/d.xml`
    ),
    '/a.xml': urlset('https://example.com/a1', 'https://example.com/a2'),
    '/nested.xml': sitemapIndex(`${baseUrl}/b.xml`, `${baseUrl}/c.xml`),
    '/b.xml': urlset('https://example.com/b'),
    '/c.xml': urlset('https://example.com/c'),
    '/d.xml': urlset('https://example.com/d'),
  };
  return Object.fromEntries(
    Object.entries(files).map(([path, body]) => [
      path,
      (_request: any, response: any) => {
        requests.push(path);
        response.end(body);
      },
    ])
  );
};

describe('iterate', function () {
  it('should yield the same sites as fetch, in the same order', async function () {
    await withServer(
      (baseUrl) => nestedIndex(baseUrl),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({ url: `${baseUrl}/index.xml` });
        const { sites, error } = await collect(sitemapper.iterate());

        (error === undefined).should.be.true();
        sites.should.eql([
          'https://example.com/a1',
          'https://example.com/a2',
          'https://example.com/b',
          'https://example.com/c',
          'https://example.com/d',
        ]);
        sites.should.eql((await sitemapper.fetch()).sites);
      }
    );
  });

  it('should only load a sitemap when the loop gets to it', async function () {
    const requests: string[] = [];
    await withServer(
      (baseUrl) => nestedIndex(baseUrl, requests),
      async (baseUrl) => {
        const sites = new Sitemapper().iterate(`${baseUrl}/index.xml`);
        requests.should.be.empty();

        await sites.next();
        await sites.next();
        requests.should.eql(['/index.xml', '/a.xml']);

        await sites.next();
        requests.should.eql(['/index.xml', '/a.xml', '/nested.xml', '/b.xml']);
      }
    );
  });

  it('should not load the rest after leaving the loop', async function () {
    const requests: string[] = [];
    await withServer(
      (baseUrl) => nestedIndex(baseUrl, requests),
      async (baseUrl) => {
        const url = `${baseUrl}/index.xml`;
        for await (const site of new Sitemapper().iterate(url)) {
          site.should.equal('https://example.com/a1');
          break;
        }
      }
    );
    requests.should.eql(['/index.xml', '/a.xml']);
  });

  it('should apply the fields, lastmod and exclusions options', async function () {
    await withServer(
      (baseUrl) => ({
        '/index.xml': sitemapIndex(`${baseUrl}/a.xml`, `${baseUrl}/skip.xml`),
        '/a.xml': `<urlset>
          <url><loc>https://example.com/new</loc><lastmod>2024-06-01</lastmod></url>
          <url><loc>https://example.com/old</loc><lastmod>2020-06-01</lastmod></url>
          <url><loc>https://example.com/private</loc><lastmod>2024-06-01</lastmod></url>
        </urlset>`,
        '/skip.xml': `<urlset>
          <url><loc>https://example.com/b</loc><lastmod>2024-06-01</lastmod></url>
        </urlset>`,
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({
          url: `${baseUrl}/index.xml`,
          fields: { loc: true, lastmod: true },
          lastmod: Date.parse('2024-01-01'),
          exclusions: [/skip\.xml/, /private/],
        });
        const { sites } = await collect(sitemapper.iterate());
        sites.should.eql([
          { loc: 'https://example.com/new', lastmod: '2024-06-01' },
        ]);
      }
    );
  });

  it('should throw the errors of fetch after the last site', async function () {
    await withServer(
      (baseUrl) => ({
        '/index.xml': sitemapIndex(
          `${baseUrl}/missing.xml`,
          `${baseUrl}/a.xml`,
          `${baseUrl}/page.xml`
        ),
        '/a.xml': urlset('https://example.com/a'),
        '/page.xml': '<html></html>',
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({ url: `${baseUrl}/index.xml` });
        const { sites, error } = await collect(sitemapper.iterate());

        sites.should.eql(['https://example.com/a']);
        error.should.be.instanceof(AggregateError);
        error.message.should.equal('Failed to load 2 of 4 sitemaps');
        error.errors
          .map(({ type }: any) => type)
          .should.eql(['HTTPError', 'UnknownStateError']);
        error.errors.should.eql((await sitemapper.fetch()).errors);
      }
    );
  });

  it('should continue after an index without sitemaps', async function () {
    await withServer(
      (baseUrl) => ({
        '/index.xml': sitemapIndex(`${baseUrl}/broken.xml`, `${baseUrl}/a.xml`),
        '/broken.xml': '<sitemapindex><broken/></sitemapindex>',
        '/a.xml': urlset('https://example.com/a'),
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({ url: `${baseUrl}/index.xml` });
        const { sites, error } = await collect(sitemapper.iterate());

        sites.should.eql(['https://example.com/a']);
        (error === undefined).should.be.true();
        (await sitemapper.fetch()).sites.should.eql(sites);
      }
    );
  });

  it('should throw if the sitemap itself fails to load', async function () {
    await withServer(
      () => ({}),
      async (baseUrl) => {
        const url = `${baseUrl}/missing.xml`;
        const { sites, error } = await collect(new Sitemapper().iterate(url));

        sites.should.be.empty();
        error.errors.should.have.length(1);
        error.errors[0].url.should.equal(url);
      }
    );
  });

  it('should still load one sitemap at a time after a retry', async function () {
    const requests: string[] = [];
    await withServer(
      (baseUrl) => ({
        ...nestedIndex(baseUrl, requests),
        '/index.xml': (_request, response) => {
          requests.push('/index.xml');
          const failed = requests.length === 1;
          response.statusCode = failed ? 404 : 200;
          response.end(sitemapIndex(`${baseUrl}/a.xml`, `${baseUrl}/d.xml`));
        },
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({ retries: 1 });
        const sites = sitemapper.iterate(`${baseUrl}/index.xml`);

        const { value } = await sites.next();
        value.should.equal('https://example.com/a1');
        requests.should.eql(['/index.xml', '/index.xml', '/a.xml']);
      }
    );
  });

  it('should stop when an index lists itself', async function () {
    await withServer(
      (baseUrl) => ({
        '/index.xml': sitemapIndex(`${baseUrl}/index.xml`, `${baseUrl}/a.xml`),
        '/a.xml': urlset('https://example.com/a'),
      }),
      async (baseUrl) => {
        const url = `${baseUrl}/index.xml`;
        const { sites, error } = await collect(new Sitemapper().iterate(url));

        sites.should.eql(['https://example.com/a']);
        (error === undefined).should.be.true();
      }
    );
  });
});
