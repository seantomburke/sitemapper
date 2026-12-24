import 'should';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import Sitemapper from '../../lib/assets/sitemapper.js';
import { sitemapIndex, urlset, withServer } from './helpers/server.js';

describe('Local files', function () {
  let directory: string;

  /** Writes a file into a temporary directory, and returns its path. */
  const write = async (name: string, content: string | Buffer) => {
    const path = join(directory, name);
    await writeFile(path, content);
    return path;
  };

  beforeEach(async function () {
    directory = await mkdtemp(join(tmpdir(), 'sitemapper-'));
  });

  afterEach(async function () {
    await rm(directory, { recursive: true });
  });

  describe('fetchFile', function () {
    it('should return the sites of a file', async function () {
      const sites = ['https://example.com/1', 'https://example.com/2'];
      const path = await write('sitemap.xml', urlset(...sites));

      const result = await new Sitemapper().fetchFile(path);
      result.should.eql({ url: path, sites, errors: [] });
    });

    it('should read gzipped files', async function () {
      const xml = urlset('https://example.com/');
      const path = await write('sitemap.xml.gz', gzipSync(xml));

      const { sites } = await new Sitemapper().fetchFile(path);
      sites.should.eql(['https://example.com/']);
    });

    it('should accept a file URL', async function () {
      const path = await write('a b.xml', urlset('https://example.com/'));
      const fileUrl = pathToFileURL(path);

      const { url, sites } = await new Sitemapper().fetchFile(fileUrl);
      url.should.equal(fileUrl.href);
      sites.should.eql(['https://example.com/']);
    });

    it('should apply the same options as fetch', async function () {
      const xml = `<urlset xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
        <url><loc>https://example.com/new</loc><lastmod>2024-06-01</lastmod><priority>0.5</priority>
          <image:image><image:title>007</image:title></image:image></url>
        <url><loc>https://example.com/old</loc><lastmod>2020-06-01</lastmod></url>
        <url><loc>https://example.com/private</loc><lastmod>2024-06-01</lastmod></url>
      </urlset>`;
      const path = await write('sitemap.xml', xml);
      const fields = { loc: true, lastmod: true, priority: true };
      const sitemapper = new Sitemapper({
        fields: { ...fields, 'image:title': true },
        lastmod: Date.parse('2024-01-01'),
        exclusions: [/private/],
      });

      const { sites } = await sitemapper.fetchFile(path);
      sites.should.have.length(1);
      await withServer(
        () => ({ '/sitemap.xml': xml }),
        async (baseUrl) => {
          const remote = await sitemapper.fetch(`${baseUrl}/sitemap.xml`);
          sites.should.eql(remote.sites);
        }
      );

      const withSource = new Sitemapper({ fields: { sitemap: true } });
      const [site]: any[] = (await withSource.fetchFile(path)).sites;
      site.should.eql({ sitemap: path });
    });

    it('should request the sitemaps of an index over HTTP', async function () {
      await withServer(
        (baseUrl) => ({
          '/a.xml': urlset('https://example.com/a'),
          '/nested.xml': sitemapIndex(`${baseUrl}/b.xml`),
          '/b.xml': urlset('https://example.com/b'),
        }),
        async (baseUrl) => {
          const urls = ['a.xml', 'missing.xml', 'nested.xml'].map(
            (name) => `${baseUrl}/${name}`
          );
          const path = await write('index.xml', sitemapIndex(...urls));

          const result = await new Sitemapper().fetchFile(path);
          result.sites.should.eql([
            'https://example.com/a',
            'https://example.com/b',
          ]);
          result.errors.map(({ url }) => url).should.eql([urls[1]]);
        }
      );
    });

    it('should not read other files that an index lists', async function () {
      const other = await write('other.xml', urlset('https://example.com/'));
      const path = join(directory, 'index.xml');
      const locations = [other, pathToFileURL(other).href, path];
      await write('index.xml', sitemapIndex(...locations));

      const { sites, errors } = await new Sitemapper().fetchFile(path);
      sites.should.be.empty();
      errors.map(({ url }) => url).should.eql(locations);
    });

    it('should report a file that does not exist', async function () {
      const path = join(directory, 'missing.xml');
      const sitemapper = new Sitemapper({ retries: 1 });

      const { sites, errors }: any = await sitemapper.fetchFile(path);
      sites.should.be.empty();
      errors.should.have.length(1);
      errors[0].message.should.match(/ENOENT/);
      errors[0].retries.should.equal(1);
    });

    it('should report files that are not sitemaps', async function () {
      const sitemapper = new Sitemapper({ retries: 1 });
      for (const content of ['', '<html></html>', Buffer.from([0x1f, 0x8b])]) {
        const path = await write('other', content);
        (await sitemapper.fetchFile(path)).errors.should.have.length(1);
      }
    });
  });

  describe('fetch', function () {
    it('should not read local files', async function () {
      const path = await write('sitemap.xml', urlset('https://example.com/'));
      const locations = [path, pathToFileURL(path).href];

      await withServer(
        () => ({ '/index.xml': sitemapIndex(...locations) }),
        async (baseUrl) => {
          for (const url of [...locations, `${baseUrl}/index.xml`]) {
            const { sites } = await new Sitemapper().fetch(url);
            sites.should.be.empty();
          }
        }
      );
    });
  });

  describe('CLI', function () {
    const run = (path: string) =>
      promisify(execFile)(process.execPath, ['bin/sitemapper.js', path]);

    it('should print the URLs of a local file', async function () {
      const path = await write('sitemap.xml', urlset('https://example.com/'));

      const { stdout, stderr } = await run(path);
      stdout.should.containEql(`Sitemap file: ${path}`);
      stdout.should.containEql('1. https://example.com/');
      stderr.should.equal('');
    });

    it('should fail for a file that does not exist', async function () {
      const error: any = await run(join(directory, 'missing.xml')).then(
        () => undefined,
        (reason) => reason
      );
      error.code.should.equal(1);
      error.stderr.should.match(/ENOENT/);
    });
  });
});
