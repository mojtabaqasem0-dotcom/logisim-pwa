// Shared shell helpers: toasts, sheets, install button, network badge, service worker.

const $ = (s) => document.querySelector(s);

export function toast(message, { action, onAction, timeout = 4000 } = {}) {
    const box = $("#toasts");
    const el = document.createElement("div");
    el.className = "toast";
    const text = document.createElement("span");
    text.textContent = message;
    el.appendChild(text);
    if (action) {
        const b = document.createElement("button");
        b.textContent = action;
        b.onclick = () => { el.remove(); onAction && onAction(); };
        el.appendChild(b);
    }
    box.appendChild(el);
    if (timeout) setTimeout(() => el.remove(), timeout);
    return el;
}

export function openSheet(id) {
    document.querySelectorAll(".sheet").forEach((s) => (s.hidden = s.id !== id));
}
export function closeSheets() {
    document.querySelectorAll(".sheet").forEach((s) => (s.hidden = true));
}

export function initShell() {
    document.addEventListener("click", (e) => {
        const opener = e.target.closest("[data-open]");
        if (opener) openSheet(opener.dataset.open);
        else if (e.target.closest("[data-close]")) closeSheets();
    });
    document.addEventListener("keydown", (e) => e.key === "Escape" && closeSheets());

    // install
    const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const installBtns = document.querySelectorAll("[data-install]");
    let deferred = null;
    const showInstall = (on) => installBtns.forEach((b) => (b.hidden = !on));
    showInstall(isIOS && !isStandalone);
    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferred = e;
        showInstall(true);
    });
    window.addEventListener("appinstalled", () => {
        showInstall(false);
        toast("تم تثبيت التطبيق على جهازك");
    });
    installBtns.forEach((b) =>
        b.addEventListener("click", async () => {
            if (deferred) {
                deferred.prompt();
                await deferred.userChoice;
                deferred = null;
                showInstall(false);
            } else if (isIOS) openSheet("ios-sheet");
        }),
    );

    // network badge
    const net = $("#net-status");
    const upd = () => net && (net.hidden = navigator.onLine);
    window.addEventListener("online", upd);
    window.addEventListener("offline", upd);
    upd();

    registerSW();
}

function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    window.addEventListener("load", async () => {
        const first = !navigator.serviceWorker.controller;
        let reg;
        try {
            reg = await navigator.serviceWorker.register("sw.js", { scope: "./" });
        } catch (e) {
            console.warn("SW registration failed", e);
            return;
        }
        reg.addEventListener("updatefound", () => {
            const nw = reg.installing;
            if (!nw || first) return;
            nw.addEventListener("statechange", () => {
                if (nw.state === "activated")
                    toast("يتوفر إصدار جديد من التطبيق", { action: "تحديث", onAction: () => location.reload(), timeout: 0 });
            });
        });
        navigator.serviceWorker.addEventListener("controllerchange", () => {
            if (first && !localStorage.getItem("offline-ready-shown")) {
                try { localStorage.setItem("offline-ready-shown", "1"); } catch {}
                toast("التطبيق محفوظ على جهازك ويعمل بدون إنترنت");
            }
        });
    });
}
