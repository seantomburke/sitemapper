import 'should';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { sitemapIndex, urlset, withServer } from './helpers/server.js';

describe('includeSitemaps option', function () {
  it('should return the result of each sitemap in the order of the index', async function () {
    await withServer(
      (baseUrl) => ({
        '/sitemap.xml': sitemapIndex(
          `${baseUrl}/en/sitemap.xml`,
          `${baseUrl}/es/sitemap.xml`
        ),
        // Responds last, but is listed first
        '/en/sitemap.xml': (_request, response) => {
          const body = urlset('https://example.com/en/1');
          setTimeout(() => response.end(body), 50);
        },
        '/es/sitemap.xml': urlset(
          'https://example.com/es/1',
          'https://example.com/es/2'
        ),
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({ includeSitemaps: true });
        const result = await sitemapper.fetch(`${baseUrl}/sitemap.xml`);

        result.should.eql({
          url: `${baseUrl}/sitemap.xml`,
          sites: [
            'https://example.com/en/1',
            'https://example.com/es/1',
            'https://example.com/es/2',
          ],
          errors: [],
          sitemaps: [
            {
              url: `${baseUrl}/en/sitemap.xml`,
              sites: ['https://example.com/en/1'],
              errors: [],
              sitemaps: [],
            },
            {
              url: `${baseUrl}/es/sitemap.xml`,
              sites: ['https://example.com/es/1', 'https://example.com/es/2'],
              errors: [],
              sitemaps: [],
            },
          ],
        });
      }
    );
  });

  it('should keep the levels of nested indexes', async function () {
    await withServer(
      (baseUrl) => ({
        '/sitemap.xml': sitemapIndex(`${baseUrl}/en/index.xml`),
        '/en/index.xml': sitemapIndex(`${baseUrl}/en/blog.xml`),
        '/en/blog.xml': urlset('https://example.com/en/blog/1'),
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({ includeSitemaps: true });
        const { sitemaps } = await sitemapper.fetch(`${baseUrl}/sitemap.xml`);

        sitemaps.should.have.length(1);
        sitemaps[0].url.should.equal(`${baseUrl}/en/index.xml`);
        sitemaps[0].sites.should.eql(['https://example.com/en/blog/1']);
        sitemaps[0].sitemaps.should.eql([
          {
            url: `${baseUrl}/en/blog.xml`,
            sites: ['https://example.com/en/blog/1'],
            errors: [],
            sitemaps: [],
          },
        ]);
      }
    );
  });

  it('should report errors with the sitemap that failed', async function () {
    await withServer(
      (baseUrl) => ({
        '/sitemap.xml': sitemapIndex(
          `${baseUrl}/missing.xml`,
          `${baseUrl}/en.xml`
        ),
        '/en.xml': urlset('https://example.com/en/1'),
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({ includeSitemaps: true });
        const result = await sitemapper.fetch(`${baseUrl}/sitemap.xml`);
        const [missing, en] = result.sitemaps;

        missing.url.should.equal(`${baseUrl}/missing.xml`);
        missing.sites.should.be.empty();
        missing.errors.should.eql(result.errors);
        missing.errors[0].type.should.equal('HTTPError');
        en.errors.should.be.empty();
        en.sites.should.eql(['https://example.com/en/1']);
      }
    );
  });

  it('should apply fields and exclusions to each sitemap', async function () {
    await withServer(
      (baseUrl) => ({
        '/sitemap.xml': sitemapIndex(`${baseUrl}/en.xml`, `${baseUrl}/es.xml`),
        '/en.xml': urlset('https://example.com/en/1'),
        '/es.xml': urlset('https://example.com/es/1'),
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({
          includeSitemaps: true,
          fields: { loc: true },
          exclusions: [/es\.xml/],
        });
        const { sitemaps } = await sitemapper.fetch(`${baseUrl}/sitemap.xml`);

        sitemaps.should.have.length(1);
        sitemaps[0].sites.should.eql([{ loc: 'https://example.com/en/1' }]);
      }
    );
  });

  it('should return an empty array for a single sitemap', async function () {
    await withServer(
      () => ({ '/sitemap.xml': urlset('https://example.com/1') }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({ includeSitemaps: true });
        const { sitemaps } = await sitemapper.fetch(`${baseUrl}/sitemap.xml`);
        sitemaps.should.eql([]);
      }
    );
  });

  it('should leave the results unchanged by default', async function () {
    await withServer(
      (baseUrl) => ({
        '/sitemap.xml': sitemapIndex(`${baseUrl}/en.xml`),
        '/en.xml': urlset('https://example.com/en/1'),
      }),
      async (baseUrl) => {
        const url = `${baseUrl}/sitemap.xml`;
        const result = await new Sitemapper().fetch(url);
        result.should.eql({
          url,
          sites: ['https://example.com/en/1'],
          errors: [],
        });
      }
    );
  });
});
