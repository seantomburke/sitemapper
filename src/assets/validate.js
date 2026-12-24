import { XMLParser, XMLValidator } from 'fast-xml-parser';

// The rules of https://www.sitemaps.org/protocol.html and the XML schemas linked there
const NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_ENTRIES = 50000;

// The pattern allows 31 days in every month, isW3cDate() checks the rest
const W3C_DATE =
  /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?)?(Z|[+-]((0\d|1[0-3]):[0-5]\d|14:00))?)?)?$/;

const CHANGE_FREQUENCIES = [
  'always',
  'hourly',
  'daily',
  'weekly',
  'monthly',
  'yearly',
  'never',
];

const DOCUMENTS = {
  urlset: {
    entry: 'url',
    fields: ['loc', 'lastmod', 'changefreq', 'priority'],
  },
  sitemapindex: { entry: 'sitemap', fields: ['loc', 'lastmod'] },
};

const FIELDS = {
  loc: {
    isValid: isAbsoluteUrl,
    rule: 'must be an absolute URL of at most 2,048 characters',
  },
  lastmod: {
    isValid: isW3cDate,
    rule: 'must be a W3C date such as 2024-12-31 or 2024-12-31T23:59:59Z',
  },
  changefreq: {
    isValid: (value) => CHANGE_FREQUENCIES.includes(value),
    rule: `must be one of ${CHANGE_FREQUENCIES.join(', ')}`,
  },
  priority: {
    isValid: (value) =>
      /^[+-]?[\d.]+$/.test(value) && Number(value) >= 0 && Number(value) <= 1,
    rule: 'must be a number from 0.0 to 1.0',
  },
};

/**
 * Checks a sitemap or sitemap index against the sitemap protocol.
 *
 * Extensions in other namespaces, such as images and videos, are allowed but not checked. The
 * order of the tags isn't checked either. The XML schema fixes it, but the protocol doesn't.
 *
 * @param {Uint8Array} body - the content of the file
 * @returns {Array<{type: string, message: string, line?: number, loc?: string}>} the errors, empty if it is valid
 */
export default function validateSitemap(body) {
  let xml;
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    return [invalidSitemap('The file must be UTF-8 encoded')];
  }

  const syntax = XMLValidator.validate(xml);
  if (syntax !== true) {
    const { msg, line } = syntax.err;
    return [{ type: 'InvalidXMLError', message: msg, line }];
  }

  let data;
  try {
    data = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@',
      ignoreDeclaration: true,
      ignorePiTags: true,
      parseTagValue: false,
      isArray: (name, path, isLeaf, isAttribute) => !isAttribute,
    }).parse(xml);
  } catch (error) {
    // The parser refuses some documents, for example with a <__proto__> tag
    return [{ type: 'InvalidXMLError', message: error.message }];
  }

  const [tag] = Object.keys(data);
  // The tags of the sitemap protocol can have a prefix too, as in <sm:urlset>
  const prefix = tag.slice(0, tag.indexOf(':') + 1);
  const name = tag.slice(prefix.length);
  if (!Object.hasOwn(DOCUMENTS, name)) {
    return [
      invalidSitemap(
        `The root must be <urlset> or <sitemapindex>, found <${tag}>`
      ),
    ];
  }

  const errors = [];
  const [root] = data[tag];
  const namespace = root[prefix ? `@xmlns:${prefix.slice(0, -1)}` : '@xmlns'];
  if (namespace !== NAMESPACE) {
    errors.push(
      invalidSitemap(`The namespace of <${tag}> must be ${NAMESPACE}`)
    );
  }

  if (body.length > MAX_BYTES) {
    errors.push(invalidSitemap('The file must not be larger than 50 MB'));
  }

  const { entry: entryName, fields } = DOCUMENTS[name];
  const entries = root[prefix + entryName] || [];
  if (entries.length === 0) {
    errors.push(
      invalidSitemap(`<${name}> must have at least one <${entryName}>`)
    );
  }
  if (entries.length > MAX_ENTRIES) {
    errors.push(
      invalidSitemap(
        `<${name}> must not have more than 50,000 <${entryName}> tags`
      )
    );
  }
  for (const child of childNames(root, prefix)) {
    if (child !== entryName) {
      errors.push(invalidSitemap(`<${child}> is not allowed in <${name}>`));
    }
  }

  entries.forEach((entry, index) => {
    const loc = textOf(entry[`${prefix}loc`]);
    const report = (message) =>
      errors.push({
        ...invalidSitemap(`<${entryName}> ${index + 1}: ${message}`),
        ...(loc && { loc }),
      });

    if (entry[`${prefix}loc`] === undefined) report('<loc> is missing');
    for (const child of childNames(entry, prefix)) {
      const values = entry[prefix + child];
      if (!fields.includes(child)) {
        report(`<${child}> is not allowed in <${entryName}>`);
      } else if (values.length > 1) {
        report(`<${child}> must not be repeated`);
      } else if (!FIELDS[child].isValid(textOf(values))) {
        report(`<${child}> ${FIELDS[child].rule}, found "${textOf(values)}"`);
      }
    }
  });

  return errors;
}

const invalidSitemap = (message) => ({ type: 'InvalidSitemapError', message });

/** The text of the first of several tags with the same name. */
function textOf(tags = ['']) {
  const [tag] = tags;
  return typeof tag === 'object' ? tag['#text'] || '' : tag;
}

/** The names of the tags in the same namespace as the root, without their prefix. */
function childNames(tag, prefix) {
  if (typeof tag !== 'object') return [];
  return Object.keys(tag)
    .filter((name) => !/^[@#]/.test(name) && name.startsWith(prefix))
    .filter((name) => !tag[name][0]['@xmlns'])
    .map((name) => name.slice(prefix.length))
    .filter((name) => !name.includes(':'));
}

function isAbsoluteUrl(value) {
  if (value.length > 2048 || !/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function isW3cDate(value) {
  if (!W3C_DATE.test(value)) return false;
  const [year, month, day] = value.slice(0, 10).split('-');
  return !day || day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}
