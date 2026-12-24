import 'should';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { withServer } from './helpers/server.js';

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/new</loc><lastmod>2024-06-01</lastmod></url>
  <url><loc>https://example.com/old</loc><lastmod>2020-06-01</lastmod></url>
  <url><loc>https://example.com/missing</loc></url>
  <url><loc>https://example.com/empty</loc><lastmod></lastmod></url>
  <url><loc>https://example.com/invalid</loc><lastmod>yesterday</lastmod></url>
  <url><loc>https://example.com/boolean</loc><lastmod>false</lastmod></url>
  <url><loc>https://example.com/zero</loc><lastmod>0</lastmod></url>
  <url><loc>https://example.com/small-number</loc><lastmod>0032</lastmod></url>
  <url><loc>https://example.com/new-year</loc><lastmod>2024</lastmod></url>
  <url><loc>https://example.com/old-year</loc><lastmod>2020</lastmod></url>
</urlset>`;

async function fetchSites(options: object) {
  let sites: string[] = [];
  await withServer(
    () => ({ '/sitemap.xml': sitemap }),
    async (baseUrl) => {
      const sitemapper = new Sitemapper(options);
      ({ sites } = await sitemapper.fetch(`${baseUrl}/sitemap.xml`));
    }
  );
  return sites;
}

describe('includeNoLastmod option', function () {
  const lastmod = Date.parse('2024-01-01');

  it('should leave out urls without a valid lastmod by default', async function () {
    const sites = await fetchSites({ lastmod });
    sites.should.eql([
      'https://example.com/new',
      'https://example.com/new-year',
    ]);
  });

  it('should keep urls without a valid lastmod when it is true', async function () {
    const sites = await fetchSites({ lastmod, includeNoLastmod: true });
    sites.should.eql([
      'https://example.com/new',
      'https://example.com/missing',
      'https://example.com/empty',
      'https://example.com/invalid',
      'https://example.com/boolean',
      'https://example.com/zero',
      'https://example.com/small-number',
      'https://example.com/new-year',
    ]);
  });

  it('should not filter anything when the lastmod option is not set', async function () {
    const sites = await fetchSites({ includeNoLastmod: false });
    sites.should.have.length(10);
  });
});
