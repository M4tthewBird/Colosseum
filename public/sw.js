/* Colosseum service worker: lets the installed web app open and log workouts offline.
   Pages: network first (bypassing the browser's HTTP cache, so a new deploy shows on the next
   open), falling back to the cached page, then the start page, when offline.
   Hashed files (the bundle and its lazy chunks, pictures, fonts): cache first; a name never
   changes its content. Other files (manifest, icons): from the cache at once, refreshed in the
   background.
   One version of the app is kept. When a new bundle arrives, the old one, the chunks, pictures
   and fonts the new one no longer names and the pages that load the old one are removed (every
   deploy used to add ~4 MB that stayed for good). Supabase calls are never cached.
   The demo build at test/ (same origin, its own worker) is left alone. */
const PAGES = 'colosseum-pages-v3';
const FILES = 'colosseum-files-v3';
const MAX_PAGES = 40;
const scope = self.registration.scope;
const OTHER_APP = new URL('test/', scope).pathname;
const BUNDLE = /\/_expo\/static\/js\/web\/(entry-[0-9a-f]+\.js)$/;
/** A content hash in the name: entry-<hash>.js, index-<hash>.js, picture.<hash>.webp. */
const HASHED = /[.-][0-9a-f]{32}\.[a-z0-9]+$/i;

const fresh = (url) => new Request(url, { cache: 'reload', credentials: 'same-origin' });

/** The bundles a page loads, as absolute URLs. */
const bundlesIn = (html) =>
  [...html.matchAll(/src="([^"]*\/_expo\/static\/js\/web\/entry-[0-9a-f]+\.js)"/g)].map(
    (m) => new URL(m[1], scope).href,
  );

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // The start page and the bundle it loads, so the app opens offline right after an update.
      const page = await fetch(fresh(scope));
      if (!page.ok) throw new Error(`Start page: ${page.status}`);
      const html = await page.clone().text();
      await (await caches.open(PAGES)).put(scope, page);
      const files = await caches.open(FILES);
      await files.addAll([`${scope}manifest.webmanifest`, ...bundlesIn(html)].map(fresh));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Also clears the single cache of the earlier worker ('colosseum-v2'), which only grew.
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('colosseum-') && k !== PAGES && k !== FILES)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(scope)) return;
  if (url.pathname.startsWith(OTHER_APP)) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      // GitHub Pages lets browsers keep HTML for 10 minutes; always revalidate it.
      fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }))
        .then((res) => {
          // A followed redirect (e.g. /workouts -> /workouts/) must be re-issued to the page.
          if (res.redirected) return Response.redirect(res.url, 302);
          // A 404 is the app shell for paths Pages does not know (/session/<id>); 5xx is not kept.
          if (res.ok || res.status === 404) event.waitUntil(keepPage(req.url, res.clone()));
          return res;
        })
        .catch(
          async () =>
            (await caches.match(req.url, { cacheName: PAGES })) ||
            (await caches.match(scope, { cacheName: PAGES })) ||
            Response.error(),
        ),
    );
    return;
  }

  const path = url.pathname;
  if (HASHED.test(path)) {
    event.respondWith(
      caches.match(req, { cacheName: FILES }).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              event.waitUntil(
                caches
                  .open(FILES)
                  .then((c) => c.put(req, copy))
                  .then(() => (BUNDLE.test(path) ? keepOneVersion(req.url) : undefined)),
              );
            }
            return res;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    caches.open(FILES).then(async (cache) => {
      const hit = await cache.match(req);
      const update = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      });
      if (!hit) return update;
      event.waitUntil(update.catch(() => undefined));
      return hit;
    }),
  );
});

/** Keeps a page for offline use; the oldest go past MAX_PAGES (/session/<id> pages add up). */
async function keepPage(url, res) {
  const pages = await caches.open(PAGES);
  await pages.put(url, res);
  const keys = (await pages.keys()).filter((k) => k.url !== scope);
  await Promise.all(keys.slice(0, -MAX_PAGES).map((k) => pages.delete(k)));
}

/** A new bundle is cached, so a new version is in use: drop what only the old ones needed. */
async function keepOneVersion(bundleUrl) {
  const files = await caches.open(FILES);
  const bundle = await files.match(bundleUrl);
  if (!bundle) return;
  const code = await bundle.text();
  const name = new URL(bundleUrl).pathname.match(BUNDLE)[1];
  for (const key of await files.keys()) {
    const path = new URL(key.url).pathname;
    if (!HASHED.test(path)) continue;
    const file = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
    // The bundle names its chunks and every picture and font by file name and hash.
    const unused = BUNDLE.test(path) ? file !== name : !code.includes(file);
    if (unused) await files.delete(key);
  }
  const pages = await caches.open(PAGES);
  for (const key of await pages.keys()) {
    const page = await pages.match(key);
    if (page && !(await page.text()).includes(name)) await pages.delete(key);
  }
  if (!(await pages.match(scope))) await pages.add(fresh(scope)).catch(() => undefined);
}

/* Web push (supabase/functions/push): { title, body, url, tag }. */
self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(msg.title || 'Colosseum', {
      body: msg.body || '',
      icon: `${scope}brand/app-icon-192.png`,
      tag: msg.tag || undefined,
      data: { url: msg.url || '/' },
    }),
  );
});

/* A tap opens the app on the message's screen, in the open window when there is one. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || '/';
  const target = new URL(path.replace(/^\//, ''), scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins.find((w) => w.url.startsWith(scope));
      if (win) return win.focus().then(() => win.navigate(target).catch(() => win));
      return self.clients.openWindow(target);
    }),
  );
});
