import 'async';
import 'assert';
import 'should';
import { createServer } from 'node:http';

import Sitemapper from '../../lib/assets/sitemapper.js';

describe('Sitemapper Advanced Tests', function () {
  let sitemapper: Sitemapper;

  beforeEach(() => {
    sitemapper = new Sitemapper();
  });

  describe('redirected sitemap URLs', function () {
    it('should retain the final URL for parsed, invalid, and non-200 responses', async function () {
      const server = createServer((request, response) => {
        if (request.url === '/redirected-sitemap.xml') {
          response.writeHead(302, { Location: '/final-sitemap.xml' }).end();
        } else if (request.url === '/final-sitemap.xml') {
          response
            .writeHead(200, { 'Content-Type': 'application/xml' })
            .end(
              '<urlset><url><loc>https://example.com/page</loc></url></urlset>'
            );
        } else if (request.url === '/redirected-index.xml') {
          response.writeHead(302, { Location: '/index.xml' }).end();
        } else if (request.url === '/index.xml') {
          response
            .writeHead(200, { 'Content-Type': 'application/xml' })
            .end(
              `<sitemapindex><sitemap><loc>${baseUrl}/redirected-sitemap.xml</loc></sitemap></sitemapindex>`
            );
        } else if (request.url === '/redirected-corrupt-gzip.xml') {
          response.writeHead(302, { Location: '/corrupt.xml.gz' }).end();
        } else if (request.url === '/corrupt.xml.gz') {
          response.writeHead(200).end(Buffer.from([0x1f, 0x8b, 0x00]));
        } else if (request.url === '/redirected-204.xml') {
          response.writeHead(302, { Location: '/no-content.xml' }).end();
        } else if (request.url === '/no-content.xml') {
          response.writeHead(204).end();
        } else {
          response.writeHead(404).end();
        }
      });

      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve)
      );
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Could not determine local test server address');
      }
      const baseUrl = `http://127.0.0.1:${address.port}`;

      try {
        const mapper = new Sitemapper({
          fields: { loc: true, sitemap: true },
          retries: 0,
        });
        const parsed = await mapper.fetch(`${baseUrl}/redirected-sitemap.xml`);
        parsed.url.should.equal(`${baseUrl}/final-sitemap.xml`);
        parsed.sites[0].sitemap.should.equal(`${baseUrl}/final-sitemap.xml`);

        const index = await mapper.fetch(`${baseUrl}/redirected-index.xml`);
        index.url.should.equal(`${baseUrl}/index.xml`);
        index.sites[0].sitemap.should.equal(`${baseUrl}/final-sitemap.xml`);

        const invalid = await mapper.fetch(
          `${baseUrl}/redirected-corrupt-gzip.xml`
        );
        invalid.url.should.equal(`${baseUrl}/corrupt.xml.gz`);
        invalid.errors.should.not.be.empty();

        const noContent = await mapper.fetch(`${baseUrl}/redirected-204.xml`);
        noContent.url.should.equal(`${baseUrl}/no-content.xml`);
        noContent.errors.should.not.be.empty();
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    });
  });

  describe('initializeTimeout', function () {
    it('should set up a timeout that cancels a request', async function () {
      // Create a mock requester with a cancel method
      const mockRequester = {
        cancel: function () {
          this.canceled = true;
        },
        canceled: false,
      };

      // Set a very short timeout
      sitemapper.timeout = 1;

      // Call initializeTimeout
      (sitemapper as any).initializeTimeout(
        'https://example.com/timeout-test',
        mockRequester
      );

      // Wait for the timeout to trigger
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Check if cancel was called
      mockRequester.canceled.should.be.true();

      // Clean up
      clearTimeout(
        (sitemapper as any).timeoutTable['https://example.com/timeout-test']
      );
    });
  });

  describe('fetch with multiple sitemaps', function () {
    it('should handle errors in some child sitemaps while succeeding with others', async function () {
      this.timeout(10000);

      // Create a mock parse method that returns a sitemapindex with mixed results
      const originalParse = sitemapper.parse;
      const originalCrawl = sitemapper.crawl;

      // First call to parse returns sitemapindex with multiple sitemaps
      let parseCallCount = 0;
      sitemapper.parse = async () => {
        parseCallCount++;

        if (parseCallCount === 1) {
          // First call returns a sitemapindex with two sitemaps
          return {
            data: {
              sitemapindex: {
                sitemap: [
                  { loc: 'https://example.com/good-sitemap.xml' },
                  { loc: 'https://example.com/bad-sitemap.xml' },
                ],
              },
            },
          };
        } else if (parseCallCount === 2) {
          // Second call (for good-sitemap) returns urlset
          return {
            data: {
              urlset: {
                url: [
                  { loc: 'https://example.com/page1' },
                  { loc: 'https://example.com/page2' },
                ],
              },
            },
          };
        } else {
          // Third call (for bad-sitemap) returns error
          return {
            error: 'Error occurred: ParseError',
            data: { name: 'ParseError' },
          };
        }
      };

      // Call fetch which will use our mocked methods
      const result = await sitemapper.fetch(
        'https://example.com/root-sitemap.xml'
      );

      // Check the result
      result.should.have.property('sites').which.is.an.Array();
      result.should.have.property('errors').which.is.an.Array();
      result.sites.length.should.equal(2);
      result.errors.length.should.equal(1);

      // Restore original methods
      sitemapper.parse = originalParse;
      sitemapper.crawl = originalCrawl;
    });
  });
});
