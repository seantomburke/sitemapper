import 'should';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { sitemapIndex, urlset, withServer } from './helpers/server.js';

describe('robots.txt', function () {
  it('should return the sites of all listed sitemaps', async function () {
    await withServer(
      (baseUrl) => ({
        '/robots.txt': `# Sitemap: ${baseUrl}/commented-out.xml
User-agent: *
Disallow: /sitemap: private/

Sitemap: ${baseUrl}/pages.xml
Sitemap: ${baseUrl}/index.xml # the blog
`,
        '/pages.xml': urlset('https://example.com/1', 'https://example.com/2'),
        '/index.xml': sitemapIndex(`${baseUrl}/blog.xml`),
        '/blog.xml': urlset('https://example.com/blog/1'),
      }),
      async (baseUrl) => {
        const url = `${baseUrl}/robots.txt`;
        const result = await new Sitemapper().fetch(url);

        result.should.eql({
          url,
          sites: [
            'https://example.com/1',
            'https://example.com/2',
            'https://example.com/blog/1',
          ],
          errors: [],
        });
      }
    );
  });

  it('should accept the variations found in real files', async function () {
    const requests: string[] = [];
    await withServer(
      (baseUrl) => {
        const robots = [
          `\uFEFFSITEMAP:${baseUrl}/a.xml`,
          `  sitemap : ${baseUrl}/b.xml  `,
          'Sitemap: /relative.xml',
          `Sitemap: ${baseUrl}/a.xml`,
          'Sitemap:',
          'Sitemap: # nothing here',
        ].join('\r\n');
        const files: { [path: string]: string } = {
          '/robots.txt': robots,
          '/a.xml': urlset('https://example.com/a'),
          '/b.xml': urlset('https://example.com/b'),
          '/relative.xml': urlset('https://example.com/relative'),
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
      },
      async (baseUrl) => {
        const { sites, errors } = await new Sitemapper().fetch(
          `${baseUrl}/robots.txt`
        );
        errors.should.be.empty();
        sites.should.eql([
          'https://example.com/a',
          'https://example.com/b',
          'https://example.com/relative',
        ]);
      }
    );
    requests
      .sort()
      .should.eql(['/a.xml', '/b.xml', '/relative.xml', '/robots.txt']);
  });

  it('should return no sites if no sitemaps are listed', async function () {
    await withServer(
      () => ({ '/robots.txt': 'User-agent: *\nDisallow:\n' }),
      async (baseUrl) => {
        const url = `${baseUrl}/robots.txt`;
        const result = await new Sitemapper().fetch(url);
        result.should.eql({ url, sites: [], errors: [] });
      }
    );
  });

  it('should report a missing file and invalid urls', async function () {
    await withServer(
      () => ({ '/invalid/robots.txt': 'Sitemap: https://' }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper();

        const missing = await sitemapper.fetch(`${baseUrl}/robots.txt`);
        missing.errors.should.have.length(1);
        missing.errors[0].type.should.equal('HTTPError');

        const invalid = await sitemapper.fetch(`${baseUrl}/invalid/robots.txt`);
        invalid.errors.should.have.length(1);
        invalid.errors[0].url.should.equal('https://');
      }
    );
  });

  it('should keep the other sites of an index when one of its sitemaps fails', async function () {
    await withServer(
      (baseUrl) => ({
        '/robots.txt': `Sitemap: ${baseUrl}/index.xml`,
        '/index.xml': sitemapIndex(
          `${baseUrl}/a.xml`,
          `${baseUrl}/missing.xml`,
          `${baseUrl}/b.xml`
        ),
        '/a.xml': urlset('https://example.com/a'),
        '/b.xml': urlset('https://example.com/b'),
      }),
      async (baseUrl) => {
        const { sites, errors } = await new Sitemapper().fetch(
          `${baseUrl}/robots.txt`
        );
        sites.should.eql(['https://example.com/a', 'https://example.com/b']);
        errors.should.have.length(1);
        errors[0].url.should.equal(`${baseUrl}/missing.xml`);
      }
    );
  });
});
