/*
 * Service worker for Logisim.app (PWA build).
 *
 * - Precaches the app shell (HTML, JS, CSS, logisim.jar, examples, images).
 * - Caches the CheerpJ runtime (loaded from cjrtnc.leaningtech.com) the first
 *   time it is used, so the app keeps working offline afterwards.
 * - CheerpJ reads jars with HTTP Range requests. The Cache API cannot store
 *   partial (206) responses, so whole files are cached and ranges are served
 *   by slicing the cached file.
 */

// Replaced at build time by scripts/gen-sw.mjs
const BUILD_ID = "dev";
const PRECACHE_URLS = [];

const SHELL_CACHE = "logisim-shell-" + BUILD_ID;
const RUNTIME_CACHE = "logisim-runtime-v1";

self.addEventListener("install", (event) => {
    event.waitUntil(
        (async () => {
            const cache = await caches.open(SHELL_CACHE);
            for (const url of ["./", ...PRECACHE_URLS]) {
                try {
                    const res = await fetch(new Request(url, { cache: "reload" }));
                    if (res.ok) await cache.put(url === "./" ? "./" : url, await normalize(res));
                } catch (e) {
                    console.warn("[sw] precache failed", url, e);
                }
            }
            await self.skipWaiting();
        })(),
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        (async () => {
            const keys = await caches.keys();
            await Promise.all(
                keys
                    .filter((k) => k.startsWith("logisim-shell-") && k !== SHELL_CACHE)
                    .map((k) => caches.delete(k)),
            );
            await self.clients.claim();
        })(),
    );
});

// The page sends the list of resources it already loaded (e.g. before the
// worker was in control on the very first visit) so they get cached too.
self.addEventListener("message", (event) => {
    const data = event.data || {};
    if (data.type === "cache-urls" && Array.isArray(data.urls)) {
        event.waitUntil(
            Promise.all(data.urls.map((u) => getFull(u, "cors").catch(() => null))),
        );
    }
});

self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.method !== "GET" && req.method !== "HEAD") return;
    const url = new URL(req.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") return;

    if (req.mode === "navigate") {
        event.respondWith(handleNavigate(req));
        return;
    }
    event.respondWith(handle(req));
});

async function handleNavigate(req) {
    try {
        // Network first, but don't keep the user waiting on a bad connection
        // when a cached copy is available.
        const hasCache = !!(await caches.match(pageKey(req.url)));
        const network = fetch(req);
        const res = hasCache
            ? await Promise.race([
                  network,
                  new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 4000)),
              ])
            : await network;
        if (res.ok && new URL(req.url).origin === self.location.origin) {
            // each page under its own key, so opening classic.html never
            // replaces the main app in the offline cache
            const cache = await caches.open(SHELL_CACHE);
            cache.put(pageKey(req.url), res.clone());
        }
        return res;
    } catch (e) {
        const cached =
            (await caches.match(pageKey(req.url))) ||
            (await caches.match("index.html")) ||
            (await caches.match("./"));
        if (cached) return cached;
        throw e;
    }
}

// "/app/" and "/app/index.html" are the same page; other pages keep their path
function pageKey(url) {
    const u = new URL(url);
    u.hash = "";
    u.search = "";
    if (u.pathname.endsWith("/")) u.pathname += "index.html";
    return u.href;
}

async function handle(req) {
    const range = req.headers.get("range");
    let full;
    try {
        full = await getFull(req.url, req.mode === "no-cors" ? "no-cors" : "cors");
    } catch (e) {
        // Could not cache it; fall back to the plain network request.
        return fetch(req);
    }
    if (!full) return fetch(req);

    if (full.type === "opaque") return full;

    if (req.method === "HEAD") {
        return new Response(null, { status: 200, headers: full.headers });
    }
    if (range) return sliceRange(full, range);
    return full;
}

// Returns a full (status 200) response for url, from cache or network,
// caching it on the way. Concurrent requests for the same file share one download.
const inflight = new Map();

async function getFull(url, mode) {
    const key = stripHash(url);
    const cached = await caches.match(key, { ignoreSearch: false });
    if (cached) return cached;

    if (inflight.has(key)) return (await inflight.get(key)).clone();

    const p = (async () => {
        let res;
        try {
            res = await fetch(key, { mode: mode, credentials: "omit" });
        } catch (e) {
            if (mode === "cors") {
                // e.g. a script served without CORS headers
                res = await fetch(key, { mode: "no-cors", credentials: "omit" });
            } else {
                throw e;
            }
        }
        if (res.type !== "opaque" && res.status !== 200) {
            return res; // don't cache errors or partial content
        }
        const stored = res.type === "opaque" ? res : await normalize(res);
        const sameOrigin = new URL(key).origin === self.location.origin;
        const cache = await caches.open(sameOrigin ? SHELL_CACHE : RUNTIME_CACHE);
        await cache.put(key, stored.clone());
        return stored;
    })();

    inflight.set(key, p);
    try {
        return (await p).clone();
    } finally {
        inflight.delete(key);
    }
}

// Rebuild a response with its whole body in memory and an exact Content-Length.
async function normalize(res) {
    const blob = await res.blob();
    const headers = new Headers();
    headers.set("Content-Type", res.headers.get("Content-Type") || blob.type || "application/octet-stream");
    headers.set("Content-Length", String(blob.size));
    headers.set("Accept-Ranges", "bytes");
    const lm = res.headers.get("Last-Modified");
    if (lm) headers.set("Last-Modified", lm);
    return new Response(blob, { status: 200, statusText: "OK", headers });
}

async function sliceRange(full, rangeHeader) {
    const blob = await full.blob();
    const size = blob.size;
    const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!m || (m[1] === "" && m[2] === "")) {
        return new Response(blob, { status: 200, headers: full.headers });
    }
    let start, end;
    if (m[1] === "") {
        // suffix range: last N bytes
        const n = parseInt(m[2], 10);
        start = Math.max(0, size - n);
        end = size - 1;
    } else {
        start = parseInt(m[1], 10);
        end = m[2] === "" ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
    }
    if (start >= size || start > end) {
        return new Response(null, {
            status: 416,
            headers: { "Content-Range": `bytes */${size}` },
        });
    }
    const part = blob.slice(start, end + 1);
    const headers = new Headers(full.headers);
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(part.size));
    return new Response(part, { status: 206, statusText: "Partial Content", headers });
}

function stripHash(url) {
    const u = new URL(url);
    u.hash = "";
    return u.href;
}
