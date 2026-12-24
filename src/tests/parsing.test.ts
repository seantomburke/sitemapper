import 'should';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { sitemapIndex, urlset, withServer } from './helpers/server.js';

const mediaSitemap = (...urls: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>
  <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
          xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"
          xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
    ${urls.map((url) => `<url>${url}</url>`).join('')}
  </urlset>`;

async function fetchSites(xml: string, options: object) {
  let result: any;
  await withServer(
    () => ({ '/sitemap.xml': xml }),
    async (baseUrl) => {
      result = await new Sitemapper(options).fetch(`${baseUrl}/sitemap.xml`);
    }
  );
  result.errors.should.be.empty();
  return result.sites;
}

describe('Parsing sitemap content', function () {
  describe('image and video fields', function () {
    it('should return the requested fields of an image and a video', async function () {
      const sites = await fetchSites(
        mediaSitemap(`
          <loc>https://example.com/page</loc>
          <image:image>
            <image:loc>https://example.com/photo.png</image:loc>
            <image:title>Photo</image:title>
            <image:caption>A photo</image:caption>
          </image:image>
          <video:video>
            <video:title>Tom &amp; Jerry</video:title>
            <video:description><![CDATA[A <b>short</b> film]]></video:description>
            <video:thumbnail_loc>https://example.com/thumb.jpg</video:thumbnail_loc>
          </video:video>`),
        {
          fields: {
            loc: true,
            'image:loc': true,
            'image:title': true,
            'image:caption': true,
            'video:title': true,
            'video:description': true,
            'video:thumbnail_loc': true,
          },
        }
      );

      sites.should.eql([
        {
          loc: 'https://example.com/page',
          'image:loc': 'https://example.com/photo.png',
          'image:title': 'Photo',
          'image:caption': 'A photo',
          'video:title': 'Tom & Jerry',
          'video:description': 'A <b>short</b> film',
          'video:thumbnail_loc': 'https://example.com/thumb.jpg',
        },
      ]);
    });

    it('should line up the values of several images by index', async function () {
      const sites = await fetchSites(
        mediaSitemap(`
          <loc>https://example.com/gallery</loc>
          <image:image><image:loc>https://example.com/1.png</image:loc><image:title>First</image:title></image:image>
          <image:image><image:loc>https://example.com/2.png</image:loc></image:image>
          <image:image><image:loc>https://example.com/3.png</image:loc><image:title>Third</image:title></image:image>`),
        { fields: { 'image:loc': true, 'image:title': true } }
      );

      sites.should.eql([
        {
          'image:loc': [
            'https://example.com/1.png',
            'https://example.com/2.png',
            'https://example.com/3.png',
          ],
          'image:title': ['First', undefined, 'Third'],
        },
      ]);
    });

    it('should leave out fields that a url does not have', async function () {
      const sites = await fetchSites(
        mediaSitemap(
          `<loc>https://example.com/two-untitled-images</loc>
           <image:image><image:loc>https://example.com/1.png</image:loc></image:image>
           <image:image><image:loc>https://example.com/2.png</image:loc></image:image>`,
          '<loc>https://example.com/no-images</loc>'
        ),
        { fields: { loc: true, 'image:title': true, 'video:title': true } }
      );

      sites.should.eql([
        { loc: 'https://example.com/two-untitled-images' },
        { loc: 'https://example.com/no-images' },
      ]);
    });

    it('should not convert titles that look like numbers', async function () {
      const image = (title: string) =>
        `<loc>https://example.com/</loc><image:image><image:title>${title}</image:title></image:image>`;
      const sites = await fetchSites(
        mediaSitemap(image('007'), image('1e3'), image('true')),
        { fields: { 'image:title': true } }
      );

      sites
        .map((site: any) => site['image:title'])
        .should.eql(['007', '1e3', 'true']);
    });

    it('should still convert numbers outside of images and videos', async function () {
      const sites = await fetchSites(
        mediaSitemap('<title>007</title><priority>0.5</priority>'),
        { fields: { title: true, priority: true } }
      );

      sites.should.eql([{ title: 7, priority: 0.5 }]);
    });

    it('should return text when a title or caption contains other tags', async function () {
      const sites = await fetchSites(
        mediaSitemap(`
          <image:image>
            <image:title>Photo<br/></image:title>
            <image:caption><b/></image:caption>
          </image:image>
          <image:image><image:title>Second</image:title></image:image>
          <video:video><video:title>Film<br/></video:title></video:video>`),
        {
          fields: {
            'image:title': true,
            'image:caption': true,
            'video:title': true,
          },
        }
      );

      sites.should.eql([
        { 'image:title': ['Photo', 'Second'], 'video:title': 'Film' },
      ]);
    });
  });

  describe('empty sitemaps', function () {
    const namespace = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

    [
      `<urlset ${namespace}></urlset>`,
      `<urlset ${namespace}/>`,
      `<urlset ${namespace}>\n  <!-- no pages yet -->\n</urlset>`,
      `<sitemapindex ${namespace}></sitemapindex>`,
    ].forEach((xml) => {
      it(`should return no sites and no errors for ${JSON.stringify(xml)}`, async function () {
        let requests = 0;
        await withServer(
          () => ({
            '/sitemap.xml': (_request, response) => {
              requests++;
              response.end(xml);
            },
          }),
          async (baseUrl) => {
            const url = `${baseUrl}/sitemap.xml`;
            const result = await new Sitemapper({ retries: 2 }).fetch(url);
            result.should.eql({ url, sites: [], errors: [] });
          }
        );
        requests.should.equal(1);
      });
    });

    it('should still report documents that are not sitemaps', async function () {
      await withServer(
        () => ({ '/sitemap.xml': '<html><body>Not found</body></html>' }),
        async (baseUrl) => {
          const { errors } = await new Sitemapper().fetch(
            `${baseUrl}/sitemap.xml`
          );
          errors.should.have.length(1);
          errors[0].type.should.equal('UnknownStateError');
        }
      );
    });
  });

  describe('exclusions with a global or sticky flag', function () {
    [/private/g, /https:.*private/y].forEach((pattern) => {
      it(`should exclude every url that matches ${pattern}`, async function () {
        const sites = await fetchSites(
          urlset(
            'https://example.com/private/1',
            'https://example.com/private/2',
            'https://example.com/private/3',
            'https://example.com/public'
          ),
          { exclusions: [pattern] }
        );

        sites.should.eql(['https://example.com/public']);
        pattern.lastIndex.should.equal(0);
      });
    });

    it('should exclude every child sitemap that matches', async function () {
      await withServer(
        (baseUrl) => ({
          '/index.xml': sitemapIndex(
            `${baseUrl}/skip-1.xml`,
            `${baseUrl}/skip-2.xml`,
            `${baseUrl}/keep.xml`
          ),
          '/skip-1.xml': urlset('https://example.com/1'),
          '/skip-2.xml': urlset('https://example.com/2'),
          '/keep.xml': urlset('https://example.com/3'),
        }),
        async (baseUrl) => {
          const { sites } = await new Sitemapper({
            exclusions: [/skip/g],
          }).fetch(`${baseUrl}/index.xml`);
          sites.should.eql(['https://example.com/3']);
        }
      );
    });
  });
});
