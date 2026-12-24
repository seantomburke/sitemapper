import 'should';
import { RequestListener } from 'node:http';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { sitemapIndex, urlset, withServer } from './helpers/server.js';

const username = 'us@er';
const password = 'p:ss/word';
const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

/** Only responds with `body` if the request has the right credentials. */
const protect =
  (body: string): RequestListener =>
  (request, response) => {
    response.statusCode =
      request.headers.authorization === authorization ? 200 : 401;
    response.end(body);
  };

/** Adds the username and password to a url. */
const withCredentials = (url: string) =>
  Object.assign(new URL(url), {
    username: encodeURIComponent(username),
    password: encodeURIComponent(password),
  }).href;

/** An index of an index, in which every file needs the credentials. */
const protectedSite = (baseUrl: string) => ({
  '/sitemap.xml': protect(sitemapIndex(`${baseUrl}/nested.xml`)),
  '/nested.xml': protect(sitemapIndex(`${baseUrl}/a.xml`)),
  '/a.xml': protect(urlset('https://example.com/a')),
});

describe('Basic authentication', function () {
  it('should send the credentials of the url to nested sitemaps', async function () {
    await withServer(protectedSite, async (baseUrl) => {
      const { sites, errors } = await new Sitemapper().fetch(
        withCredentials(`${baseUrl}/sitemap.xml`)
      );
      errors.should.be.empty();
      sites.should.eql(['https://example.com/a']);
    });
  });

  it('should send the requestHeaders option to nested sitemaps', async function () {
    await withServer(protectedSite, async (baseUrl) => {
      const sitemapper = new Sitemapper({
        requestHeaders: { Authorization: authorization },
      });
      const { sites, errors } = await sitemapper.fetch(
        `${baseUrl}/sitemap.xml`
      );
      errors.should.be.empty();
      sites.should.eql(['https://example.com/a']);
    });
  });

  it('should not send the credentials of the url to other origins', async function () {
    const received: (string | undefined)[] = [];
    const otherSite = () => ({
      '/other.xml': ((request, response) => {
        received.push(request.headers.authorization);
        response.end(urlset('https://example.com/other'));
      }) as RequestListener,
    });
    await withServer(otherSite, async (otherUrl) => {
      await withServer(
        () => ({
          '/sitemap.xml': protect(sitemapIndex(`${otherUrl}/other.xml`)),
        }),
        async (baseUrl) => {
          const { sites } = await new Sitemapper().fetch(
            withCredentials(`${baseUrl}/sitemap.xml`)
          );
          sites.should.eql(['https://example.com/other']);
        }
      );
    });
    received.should.eql([undefined]);
  });

  it('should not replace the credentials of a listed sitemap', async function () {
    await withServer(
      (baseUrl) => ({
        '/sitemap.xml': sitemapIndex(withCredentials(`${baseUrl}/a.xml`)),
        '/a.xml': protect(urlset('https://example.com/a')),
      }),
      async (baseUrl) => {
        const url = baseUrl.replace('//', '//someone:else@');
        const { sites } = await new Sitemapper().fetch(`${url}/sitemap.xml`);
        sites.should.eql(['https://example.com/a']);
      }
    );
  });

  it('should leave the credentials out of the results', async function () {
    await withServer(
      (baseUrl) => ({
        '/sitemap.xml': protect(
          sitemapIndex(
            `${baseUrl}/a.xml`,
            `${baseUrl}/missing.xml`,
            `${baseUrl}/page.xml`,
            `${baseUrl}/slow.xml`
          )
        ),
        '/a.xml': protect(urlset('https://example.com/a')),
        '/page.xml': '<html></html>',
        '/slow.xml': () => {}, // never responds
      }),
      async (baseUrl) => {
        const sitemapper = new Sitemapper({
          timeout: 500,
          fields: { loc: true, sitemap: true },
        });
        const { url, sites, errors } = await sitemapper.fetch(
          withCredentials(`${baseUrl}/sitemap.xml`)
        );

        url.should.equal(`${baseUrl}/sitemap.xml`);
        sites.should.eql([
          { loc: 'https://example.com/a', sitemap: `${baseUrl}/a.xml` },
        ]);
        errors
          .map(({ type, url }: any) => [type, url])
          .should.eql([
            ['HTTPError', `${baseUrl}/missing.xml`],
            ['UnknownStateError', `${baseUrl}/page.xml`],
            ['CancelError', `${baseUrl}/slow.xml`],
          ]);
        JSON.stringify(errors).should.not.containEql(
          encodeURIComponent(password)
        );
      }
    );
  });
});
