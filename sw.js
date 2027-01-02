// Offline support: the app shell and static files are cached; Supabase (data, auth, realtime) is never touched,
// because the app keeps its own copy of the data. Paths are relative to this file, so it works under /<repo>/.
// The build (vite.config.ts) fills in the file list and version below.
const VERSION = '1648e046b6'
const PRECACHE = ["./","media.json","manifest.webmanifest","icon.svg","favicon.svg","favicon.ico","icon-192.png","icon-512.png","icon-maskable-512.png","apple-touch-icon.png","cities/fuji.webp","cities/fukuoka.webp","cities/hakone.webp","cities/hiroshima.webp","cities/kanazawa.webp","cities/kobe.webp","cities/kyoto.webp","cities/nagoya.webp","cities/nara.webp","cities/nikko.webp","cities/okinawa.webp","cities/osaka.webp","cities/sapporo.webp","cities/takayama.webp","cities/tokyo.webp","cities/yokohama.webp","assets/index-DcT-9JB-.css","assets/Album-BdIXbrjl.css","assets/index-DxULcBze.js","assets/Album-Adnn2B1z.js","assets/web-DnPUGTHB.js","assets/web-mUWIYDhB.js","assets/web-Bdz8OJMM.js","assets/web-eJjOb0Tp.js","assets/web-Ci6b-k1W.js","assets/sheet-presentation-IZ8x3pfu.js","assets/web-DC3YTRn3.js","index.html"]
const SHELL = 'shell-' + VERSION
const TILES = 'tiles'
// room for the places' own area each day (src/ready.ts saves today's and tomorrow's) on top of whatever was viewed
const MAX_TILES = 600
// place photos: our storage (cards) and Google's (media.json). Kept once seen, and saved ahead by src/ready.ts
const PHOTOS = 'photos'
const MAX_PHOTOS = 400
const NAV_TIMEOUT = 4000

const url = (p) => new URL(p, self.registration.scope).href

self.addEventListener('install', (e) => {
  // 'reload' skips the browser's HTTP cache so a fresh deploy is never precached half-stale.
  // One file at a time: addAll() drops the whole shell if a single file fails, and the app then won't open offline.
  // A file that failed is fetched and kept the first time it is asked for (asset() below).
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) =>
        Promise.allSettled(
          PRECACHE.map((p) => {
            const req = new Request(url(p), { cache: 'reload' })
            return fetch(req).then((res) => {
              if (!res.ok) throw new Error(String(res.status))
              return c.put(url(p), res)
            })
          }),
        ),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (e) => {
  // only old shells go: 'tiles', 'photos' and the page's saved booking documents live on
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const u = new URL(req.url)
  if (u.hostname.endsWith('tile.openstreetmap.org') || (u.hostname === 'server.arcgisonline.com' && u.pathname.includes('/tile/')))
    e.respondWith(tile(e, req))
  else if (isPhoto(u)) e.respondWith(photo(e, req))
  else if (u.origin !== self.location.origin) return
  // the guide pages (japan/…, en/japan/…) and privacy/ (built by scripts/pages) are plain pages: the network serves them as is
  else if (req.mode === 'navigate' && /\/(en\/)?(japan|privacy|oauth)(\/|$)/.test(u.pathname)) return
  else if (req.mode === 'navigate') e.respondWith(page(e, req))
  else e.respondWith(asset(e, req, u))
})

// Network first, so a deploy shows up on the next open; the cached page when the network is down or hangs
// (an eSIM with a bar of signal but no data would otherwise leave a blank screen for a minute). When the network is
// only slow, the cached page is shown at once and the request is left to finish, so the next open has the new build.
function page(e, req) {
  const home = url('./')
  const isHome = new URL(req.url).pathname === new URL(home).pathname
  // past the HTTP cache: GitHub Pages lets it keep the page for 10 minutes, so a deploy could take that long
  // to reach the phone. 'no-cache' revalidates, a tiny 304 when nothing changed. A navigation request can't
  // take options, so fetch its URL
  const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
  // only the app's own page is kept as the offline copy (a link to some other page must not replace it); the worker
  // stays alive for this even after the answer went out
  const saved = net.then((res) => (isHome ? keep(res.clone()) : undefined)).catch(() => {})
  e.waitUntil(saved)
  const slow = new Promise((_, no) => setTimeout(() => no(new Error('slow')), NAV_TIMEOUT))
  return Promise.race([net, slow]).catch(async () => {
    const cache = await caches.open(SHELL)
    // nothing saved yet: keep waiting for the network, as before there was a copy to show
    return (await cache.match(home)) || net.catch(() => Response.error())
  })
}

// Saves a page as the offline copy only when it is our own shell: html that names this build's script. A login page
// from a hotel or train Wi-Fi (a 200 html page in place of ours) must not replace it.
async function keep(res) {
  if (!res.ok || !(res.headers.get('content-type') || '').includes('text/html')) return
  const text = await res.text()
  if (!text.includes('assets/index-')) return
  const cache = await caches.open(SHELL)
  await cache.put(url('./'), new Response(text, { status: 200, statusText: res.statusText, headers: res.headers }))
}

// Hashed build files never change, so the cache wins; media.json and the icons are served from the cache and
// refreshed in the background for next time.
async function asset(e, req, u) {
  const cache = await caches.open(SHELL)
  // ignoreVary: a server that answers with "Vary: Origin" made the saved copy miss the module script's request (it
  // carries an Origin header, the precache request did not), so the app could not start offline. The files are
  // the same either way: a build's file names change with its content
  const hit = await cache.match(req, { ignoreVary: true })
  if (hit && u.pathname.includes('/assets/')) return hit
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok) cache.put(req, res.clone())
      return res
    })
    .catch(() => undefined)
  if (hit) {
    e.waitUntil(fresh)
    return hit
  }
  return (await fresh) || Response.error()
}

// A place's photo: a public file in our Supabase storage, or one of Google's (lh3) from media.json
function isPhoto(u) {
  return (u.hostname.endsWith('.supabase.co') && u.pathname.startsWith('/storage/v1/object/public/')) || u.hostname === 'lh3.googleusercontent.com'
}

// Keeps a copy after the answer was given: on a phone, writing it and listing hundreds of saved ones takes long enough
// to see. Tidied once per burst, not once per picture.
const tidying = new Map()
async function saveCopy(cache, name, address, copy, max) {
  try {
    await cache.put(address, copy)
    if (tidying.has(name)) return
    tidying.set(name, true)
    await new Promise((ok) => setTimeout(ok, 1500))
    tidying.delete(name)
    const keys = await cache.keys()
    for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k)
  } catch {
    // no room: shown, not kept
  }
}

// Photos: the saved copy first (they never change under the same address), else the network, kept for next time.
// Asked for with CORS so the copy is a real one, not an opaque blob that counts for megabytes; a host that refuses
// CORS still shows the photo, just not saved.
async function photo(e, req) {
  const cache = await caches.open(PHOTOS)
  const hit = await cache.match(req.url)
  if (hit) return hit
  try {
    const res = await fetch(req.url, { mode: 'cors' })
    if (res.ok) e.waitUntil(saveCopy(cache, PHOTOS, req.url, res.clone(), MAX_PHOTOS))
    return res
  } catch {
    try {
      return await fetch(req)
    } catch {
      return Response.error()
    }
  }
}

// Map tiles: whatever was viewed once works offline, up to MAX_TILES (oldest dropped first).
async function tile(e, req) {
  const cache = await caches.open(TILES)
  const hit = await cache.match(req.url)
  if (hit) return hit
  try {
    // <img> tiles arrive as opaque no-cors responses, which count for megabytes of quota each; OSM and Esri allow CORS
    const res = await fetch(req.url, { mode: 'cors' })
    if (res.ok) e.waitUntil(saveCopy(cache, TILES, req.url, res.clone(), MAX_TILES))
    return res
  } catch {
    return Response.error()
  }
}

// Notifications (src/push.ts, supabase/functions/notify): the message comes encrypted for this phone; show it, and
// open the app where it points when it is tapped, in the open window if there is one.
self.addEventListener('push', (e) => {
  let m = {}
  try {
    m = e.data ? e.data.json() : {}
  } catch {
    m = { title: e.data ? e.data.text() : '' }
  }
  e.waitUntil(
    self.registration.showNotification(m.title || 'Tooru', {
      body: m.body || '',
      tag: m.tag || undefined,
      icon: url('icon-192.png'),
      badge: url('icon-192.png'),
      data: { url: m.url || self.registration.scope },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const target = e.notification.data?.url || self.registration.scope
  // only our own pages: a message can't send the phone anywhere else
  const to = new URL(target, self.registration.scope)
  const href = to.href.startsWith(self.registration.scope) ? to.href : self.registration.scope
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope))
      if (open) {
        open.postMessage({ type: 'open', url: href })
        return open.focus()
      }
      return self.clients.openWindow(href)
    }),
  )
})
