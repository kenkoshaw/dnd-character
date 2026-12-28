// Which release of the site is running, and which is live (pure logic; the
// message is js/ui/updateNotice.js). There is no version number to keep: the
// host stamps every file with the time it was published, so a file whose live
// stamp is later than the running copy's means a new release.

// A Last-Modified header as milliseconds, or null.
export const stampOf = header => Date.parse(header ?? '') || null;

// The file that has been running longest: a browser may mix files of two
// releases, and one old file is enough to need a reload.
//   stamps: Map url → milliseconds. → { url, stamp } or null
export function oldest(stamps) {
  let found = null;
  for (const [url, stamp] of stamps) if (!found || stamp < found.stamp) found = { url, stamp };
  return found;
}

// The site's own modules that a module's source loads, as full URLs.
export function importsOf(source, url) {
  const paths = [...source.matchAll(/\b(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"]+)\1/g)].map(m => m[2]);
  return [...new Set(paths.map(p => new URL(p, url).href))];
}

// Fetch these modules and everything they load, each once.
//   load(url) → its source, or null when it could not be fetched
// → Map url → source or null
export async function fetchAll(urls, load) {
  const got = new Map();
  const visit = async url => {
    if (got.has(url)) return;
    got.set(url, null);
    const source = await load(url);
    got.set(url, source);
    if (source !== null) await Promise.all(importsOf(source, url).map(visit));
  };
  await Promise.all(urls.map(visit));
  return got;
}
