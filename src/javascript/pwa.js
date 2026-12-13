// Registers the service worker that makes the app installable and usable offline.
// Resources that were loaded before the worker took control (first visit) are
// handed to the worker afterwards so that they are cached too.
import { toast } from "./ui.js";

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
        const firstInstall = !navigator.serviceWorker.controller;
        let reg;
        try {
            reg = await navigator.serviceWorker.register("sw.js", { scope: "./" });
        } catch (e) {
            console.warn("Service worker registration failed", e);
            return;
        }

        // A newer version was published: offer to reload into it.
        reg.addEventListener("updatefound", () => {
            const nw = reg.installing;
            if (!nw || firstInstall) return;
            nw.addEventListener("statechange", () => {
                if (nw.state === "activated") {
                    toast("يتوفر إصدار جديد من التطبيق", {
                        action: "تحديث",
                        onAction: () => location.reload(),
                        timeout: 0,
                    });
                }
            });
        });

        if (navigator.serviceWorker.controller) sendLoadedResources();
        navigator.serviceWorker.addEventListener("controllerchange", () => {
            sendLoadedResources();
            if (firstInstall && !localStorage.getItem("offline-ready-shown")) {
                localStorage.setItem("offline-ready-shown", "1");
                toast("تم حفظ التطبيق على جهازك، ويمكنك استخدامه بدون إنترنت ✓");
            }
        });
        // CheerpJ keeps loading parts of the Java runtime lazily; sweep again later.
        setTimeout(sendLoadedResources, 30000);
        setTimeout(sendLoadedResources, 120000);
    });
}
