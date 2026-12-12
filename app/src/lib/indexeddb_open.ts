/**
 * Opening a database that does not exist yet runs a version-change upgrade, and every other open
 * of that database waits for it. If a page is left while its upgrade is starting, Chrome can keep
 * that page frozen in the back/forward cache with the upgrade pending, and the next page that opens
 * the database waits behind it until the cached page expires, about ten minutes later.
 *
 * Nothing the frozen page runs can release the upgrade, and nothing the new page does through
 * IndexedDB evicts the frozen page. A response with `Clear-Site-Data: "cache"` does: it flushes
 * the origin's back/forward cache, which closes the frozen page and aborts its upgrade. So when an
 * open has not finished after a while, the page asks its host for that response once.
 */
const defaultStalledOpenMs = 2000;

let cacheFlushUrl: string | undefined;
let stalledOpenMs = defaultStalledOpenMs;
let flushRequested = false;

/** Sets the host URL that answers with `Clear-Site-Data: "cache"`; without one, stalled opens just wait. */
export const configureStalledOpenRecovery = (
  url: string | undefined,
  afterMs = defaultStalledOpenMs,
) => {
  cacheFlushUrl = url;
  stalledOpenMs = afterMs;
  flushRequested = false;
};

const flushBackForwardCache = () => {
  if (!cacheFlushUrl || flushRequested) return;
  flushRequested = true;
  fetch(cacheFlushUrl, { cache: "no-store", credentials: "same-origin" }).catch(() => {
    flushRequested = false;
  });
};

export const openDatabase = (
  name: string,
  version: number | undefined,
  upgrade: (database: IDBDatabase) => void,
): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = version === undefined ? indexedDB.open(name) : indexedDB.open(name, version);
    const stalled = setTimeout(flushBackForwardCache, stalledOpenMs);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => {
      clearTimeout(stalled);
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => {
      clearTimeout(stalled);
      reject(request.error);
    };
  });
