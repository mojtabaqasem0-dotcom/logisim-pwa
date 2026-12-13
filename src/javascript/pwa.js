// Registers the service worker that makes Logisim.app installable and usable offline.
// Resources that were loaded before the worker took control (first visit) are
// handed to the worker afterwards so that they are cached too.

function sendLoadedResources() {
    const sw = navigator.serviceWorker.controller;
    if (!sw) return;
    const urls = performance
        .getEntriesByType("resource")
        .map((e) => e.name)
        .filter((u) => u.startsWith("http"));
    sw.postMessage({ type: "cache-urls", urls: [...new Set(urls)] });
}

if ("serviceWorker" in navigator) {
    window.addEventListener("load", async () => {
        try {
            await navigator.serviceWorker.register("sw.js", { scope: "./" });
        } catch (e) {
            console.warn("Service worker registration failed", e);
            return;
        }
        if (navigator.serviceWorker.controller) {
            sendLoadedResources();
        }
        navigator.serviceWorker.addEventListener("controllerchange", sendLoadedResources);
        // CheerpJ keeps loading parts of the Java runtime lazily; sweep again later.
        setTimeout(sendLoadedResources, 30000);
        setTimeout(sendLoadedResources, 120000);
    });
}
