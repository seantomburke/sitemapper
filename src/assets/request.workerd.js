// Replaces request.js in Cloudflare Workers, where `got` doesn't work. The functions return the
// same results and errors, as far as sitemapper uses them.

/**
 * Starts a GET request.
 *
 * @param {string} url
 * @param {Object} options - the options for `got`, of which only `headers` is supported
 * @returns {Promise<{statusCode: number, statusMessage: string, url: string, body: Uint8Array}>} with a cancel() method
 */
export function request(url, options) {
  const controller = new AbortController();
  const requester = send(url, options, controller.signal);
  requester.cancel = () => controller.abort();
  return requester;
}

async function send(url, { headers: requestHeaders, agent }, signal) {
  // Ignoring a proxy would reveal the origin of the request
  if (agent && Object.keys(agent).length > 0) {
    throw createError(
      'UnsupportedOptionError',
      'proxyAgent is not supported in Cloudflare Workers'
    );
  }

  let result;
  try {
    // Workers don't send a user agent by default, and ignore credentials in the url
    const headers = new Headers(requestHeaders);
    if (!headers.has('user-agent')) headers.set('user-agent', 'sitemapper');
    const target = new URL(url);
    const { origin, username, password } = target;
    if (username || password) {
      headers.set('authorization', basicAuth(username, password));
      target.username = '';
      target.password = '';
    }

    const response = await fetch(target.href, { headers, signal });

    // Keep the credentials in the url, unless there was a redirect to another site
    const finalUrl = new URL(response.url);
    if (finalUrl.origin === origin) {
      finalUrl.username = username;
      finalUrl.password = password;
    }
    result = {
      statusCode: response.status,
      statusMessage: response.statusText,
      url: finalUrl.href,
    };
    if (response.ok) {
      result.body = new Uint8Array(await response.arrayBuffer());
    } else if (response.body) {
      // Nothing reads the body of an error, so don't keep it in memory
      await response.body.cancel();
    }
  } catch (error) {
    throw signal.aborted
      ? createError('CancelError', 'Promise was canceled')
      : createError('RequestError', error.message, { cause: error });
  }

  if (!result.body) {
    throw createError(
      'HTTPError',
      `Response code ${result.statusCode} (${result.statusMessage})`,
      { response: result }
    );
  }
  return result;
}

/**
 * @param {Uint8Array} data
 * @returns {Promise<Uint8Array>}
 */
export async function gunzip(data) {
  const stream = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The value of an Authorization header, for a username and password from a url. */
function basicAuth(username, password) {
  const credentials = new TextEncoder().encode(
    `${decodeURIComponent(username)}:${decodeURIComponent(password)}`
  );
  return `Basic ${btoa(String.fromCharCode(...credentials))}`;
}

function createError(name, message, properties) {
  return Object.assign(new Error(message), { name, ...properties });
}
