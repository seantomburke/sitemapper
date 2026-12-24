import 'should';
import { gzipSync } from 'node:zlib';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { sitemapIndex, urlset, withServer } from './helpers/server.js';

const xmlns = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
const loc = 'https://example.com/a';

/** A sitemap with a single url that has the given tags. */
const page = (tags: string) =>
  `<urlset ${xmlns}><url><loc>${loc}</loc>${tags}</url></urlset>`;

async function validate(body: string | Buffer, path = '/sitemap.xml') {
  let result: any;
  await withServer(
    () => ({ [path]: body }),
    async (baseUrl) => {
      result = await new Sitemapper().validate(baseUrl + path);
    }
  );
  return result;
}

describe('validate', function () {
  describe('valid files', function () {
    const files: { [name: string]: string | Buffer } = {
      'a sitemap': urlset(loc),
      'a sitemap index': sitemapIndex('https://example.com/a.xml'),
      'a gzipped sitemap': gzipSync(urlset(loc)),
      'all optional tags, in any order': page(
        '<priority>0.5</priority><changefreq>daily</changefreq><lastmod>2024-02-29</lastmod>'
      ),
      'every date format': `<urlset ${xmlns}>${[
        '2024',
        '2024-05',
        '2024-05-01',
        '2024-05-01T10:30+01:00',
        '2024-05-01T10:30:00Z',
        '2024-05-01T10:30:00.45-08:00',
      ]
        .map((date) => `<url><loc>${loc}</loc><lastmod>${date}</lastmod></url>`)
        .join('')}</urlset>`,
      'tags of extensions': `<urlset ${xmlns} xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
        <url><loc>${loc}</loc><image:image><image:loc>${loc}.png</image:loc></image:image></url>
      </urlset>`,
      'a namespace prefix': `<s:urlset ${xmlns.replace('xmlns', 'xmlns:s')}><s:url><s:loc>${loc}</s:loc></s:url></s:urlset>`,
    };

    Object.entries(files).forEach(([name, body]) => {
      it(`should accept ${name}`, async function () {
        const result = await validate(body);
        result.should.eql({ valid: true, errors: [] });
      });
    });
  });

  describe('invalid XML', function () {
    const files: { [name: string]: string } = {
      'an unescaped &': page('').replace(loc, `${loc}?b=1&c=2`),
      'a truncated file': urlset(loc).slice(0, -20),
      'a blank line before the XML declaration': `\n${urlset(loc)}`,
      'text before the root': `Notice: undefined index\n${page('')}`,
      'an empty file': '',
      'a tag that the parser refuses': page('<__proto__>x</__proto__>'),
    };

    Object.entries(files).forEach(([name, body]) => {
      it(`should reject ${name}`, async function () {
        const { valid, errors } = await validate(body);
        valid.should.be.false();
        errors.should.have.length(1);
        errors[0].type.should.equal('InvalidXMLError');
        errors[0].message.should.be.a.String().and.not.be.empty();
      });
    });

    it('should reject a robots.txt file', async function () {
      const { valid, errors } = await validate(
        `User-agent: *\nSitemap: ${loc}/sitemap.xml`,
        '/robots.txt'
      );
      valid.should.be.false();
      errors.should.have.length(1);
      errors[0].type.should.equal('InvalidXMLError');
    });

    it('should return the line of the error', async function () {
      const { errors } = await validate(
        `<urlset ${xmlns}>\n<url>\n<loc>${loc}</lok>\n</url>\n</urlset>`
      );
      errors[0].line.should.equal(3);
    });
  });

  describe('violations of the sitemap protocol', function () {
    const files: [string, string | Buffer, string][] = [
      [
        'other encodings',
        Buffer.from(urlset(`${loc}/\u00fc`), 'latin1'),
        'The file must be UTF-8 encoded',
      ],
      [
        'other documents',
        '<html><body></body></html>',
        'The root must be <urlset> or <sitemapindex>, found <html>',
      ],
      [
        'a missing namespace',
        page('').replace(xmlns, ''),
        'The namespace of <urlset> must be http://www.sitemaps.org/schemas/sitemap/0.9',
      ],
      [
        'a sitemap without urls',
        urlset(),
        '<urlset> must have at least one <url>',
      ],
      [
        'too many urls',
        urlset(...Array(50001).fill(loc)),
        '<urlset> must not have more than 50,000 <url> tags',
      ],
      [
        'a file of more than 50 MB',
        gzipSync(`${page('')}<!--${' '.repeat(50 * 1024 * 1024)}-->`),
        'The file must not be larger than 50 MB',
      ],
      [
        'urls in a sitemap index',
        `<sitemapindex ${xmlns}><sitemap><loc>${loc}</loc></sitemap><url/></sitemapindex>`,
        '<url> is not allowed in <sitemapindex>',
      ],
      [
        'a url without <loc>',
        `<urlset ${xmlns}><url><loc>${loc}</loc></url><url></url></urlset>`,
        '<url> 2: <loc> is missing',
      ],
      [
        'a relative url',
        urlset('/about'),
        '<url> 1: <loc> must be an absolute URL of at most 2,048 characters, found "/about"',
      ],
      [
        'a repeated tag',
        page(`<loc>${loc}</loc>`),
        '<url> 1: <loc> must not be repeated',
      ],
      [
        'an unknown tag',
        page('<lastMod>2024-01-01</lastMod>'),
        '<url> 1: <lastMod> is not allowed in <url>',
      ],
      [
        'a date that does not exist',
        page('<lastmod>2023-02-29</lastmod>'),
        '<url> 1: <lastmod> must be a W3C date such as 2024-12-31 or 2024-12-31T23:59:59Z, found "2023-02-29"',
      ],
      [
        'an unknown changefreq',
        page('<changefreq>often</changefreq>'),
        '<url> 1: <changefreq> must be one of always, hourly, daily, weekly, monthly, yearly, never, found "often"',
      ],
      [
        'a priority above 1.0',
        page('<priority>5</priority>'),
        '<url> 1: <priority> must be a number from 0.0 to 1.0, found "5"',
      ],
    ];

    files.forEach(([name, body, message]) => {
      it(`should reject ${name}`, async function () {
        const { valid, errors } = await validate(body);
        valid.should.be.false();
        errors.should.have.length(1);
        errors[0].type.should.equal('InvalidSitemapError');
        errors[0].message.should.equal(message);
      });
    });

    it('should return all errors with the url they belong to', async function () {
      const { errors } = await validate(
        page('<lastmod>yesterday</lastmod><priority>high</priority>')
      );
      errors
        .map((error: any) => [
          error.message.match(/<(\w+)> must/)[1],
          error.loc,
        ])
        .should.eql([
          ['lastmod', loc],
          ['priority', loc],
        ]);
    });
  });

  it('should not load the sitemaps of an index', async function () {
    const requests: (string | undefined)[] = [];
    await withServer(
      (baseUrl) => ({
        '/index.xml': (request, response) => {
          requests.push(request.url);
          response.end(sitemapIndex(`${baseUrl}/a.xml`));
        },
        '/a.xml': (request) => requests.push(request.url),
      }),
      async (baseUrl) => {
        const url = `${baseUrl}/index.xml`;
        const { valid } = await new Sitemapper({ url }).validate();
        valid.should.be.true();
      }
    );
    requests.should.eql(['/index.xml']);
  });

  it('should retry and then report failed requests', async function () {
    let requests = 0;
    await withServer(
      () => ({
        '/sitemap.xml': (_request, response) => {
          requests++;
          response.writeHead(404).end();
        },
      }),
      async (baseUrl) => {
        const { valid, errors } = await new Sitemapper({ retries: 2 }).validate(
          `${baseUrl}/sitemap.xml`
        );
        valid.should.be.false();
        errors.should.have.length(1);
        errors[0].type.should.equal('HTTPError');
        errors[0].message.should.containEql('404');
      }
    );
    requests.should.equal(3);
  });
});
