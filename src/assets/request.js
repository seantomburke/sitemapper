import got from 'got';
import zlib from 'zlib';

// The Node.js version of the functions that depend on the platform. Cloudflare Workers use
// request.workerd.js instead, see "imports" in package.json.

/**
 * Starts a GET request.
 *
 * @param {string} url
 * @param {Object} options - the options for `got`
 * @returns {Promise} the response of `got`, with a cancel() method
 */
export const request = (url, options) => got.get(url, options);

/**
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 */
export const gunzip = (data) => zlib.gunzipSync(data);
