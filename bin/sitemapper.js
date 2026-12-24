#!/usr/bin/env node

import Sitemapper from '../lib/assets/sitemapper.js';

async function main() {
  const sitemap = process.argv[2];

  if (!sitemap) {
    console.error('Please provide a sitemap URL or file');
    console.error('Usage: npx sitemapper <sitemap-url-or-file>');
    process.exit(1);
  }

  try {
    const sitemapper = new Sitemapper();
    const isUrl = /^https?:\/\//i.test(sitemap);
    const { url, sites, errors } = isUrl
      ? await sitemapper.fetch(sitemap)
      : await sitemapper.fetchFile(sitemap);

    console.log(isUrl ? '\nSitemap URL:' : '\nSitemap file:', url);
    console.log('\nFound URLs:');
    sites.forEach((site, index) => {
      console.log(`${index + 1}. ${site}`);
    });

    // Otherwise a wrong path would look like an empty sitemap
    if (!isUrl && errors.length > 0) {
      errors.forEach((error) => {
        console.error(`\n${error.url}: ${error.message}`);
      });
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

main();
