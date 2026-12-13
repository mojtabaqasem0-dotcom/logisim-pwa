// App shell behaviour: sheets, install, fullscreen, loading overlay, status toasts.

const $ = (sel) => document.querySelector(sel);

// ---------- toasts ----------
export function toast(message, { action, onAction, timeout = 6000 } = {}) {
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
    const x = document.createElement("button");
    x.className = "ghost";
    x.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    x.setAttribute("aria-label", "إغلاق");
    x.onclick = () => el.remove();
    el.appendChild(x);
    box.appendChild(el);
    if (timeout) setTimeout(() => el.remove(), timeout);
    return el;
}

// ---------- sheets ----------
function openSheet(id) {
    document.querySelectorAll(".sheet").forEach((s) => (s.hidden = s.id !== id));
}
function closeSheets() {
    document.querySelectorAll(".sheet").forEach((s) => (s.hidden = true));
}
document.addEventListener("click", (e) => {
    const opener = e.target.closest("[data-open]");
    if (opener) {
        const target = document.getElementById(opener.dataset.open);
        if (target && !target.hidden) closeSheets();
        else openSheet(opener.dataset.open);
        return;
    }
    if (e.target.closest("[data-close]")) closeSheets();
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeSheets();
});
window.addEventListener("example-loaded", closeSheets);

// ---------- brand logo (optional file) ----------
const logo = $("#brand-logo");
if (logo) {
    logo.addEventListener("load", () => (logo.hidden = false));
    logo.addEventListener("error", () => logo.remove());
    if (logo.complete && logo.naturalWidth) logo.hidden = false;
}

// ---------- install ----------
const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    navigator.standalone === true;
const isIOS =
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const installBtn = $("#install-btn");
let deferredPrompt = null;

window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.hidden = false;
});
window.addEventListener("appinstalled", () => {
    installBtn.hidden = true;
    deferredPrompt = null;
    toast("تم تثبيت التطبيق على جهازك");
});
if (isIOS && !isStandalone) installBtn.hidden = false;

installBtn.addEventListener("click", async () => {
    if (deferredPrompt) {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        installBtn.hidden = true;
    } else if (isIOS) {
        openSheet("ios-sheet");
    }
});

// ---------- fullscreen ----------
const fsBtn = $("#fullscreen-btn");
const root = document.documentElement;
if (root.requestFullscreen && !isStandalone) {
    fsBtn.hidden = false;
    fsBtn.addEventListener("click", async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await root.requestFullscreen({ navigationUI: "hide" });
        } catch (e) {
            console.warn("Fullscreen failed", e);
        }
    });
}

// ---------- network status ----------
const net = $("#net-status");
function updateNet() { net.hidden = navigator.onLine; }
window.addEventListener("online", updateNet);
window.addEventListener("offline", updateNet);
updateNet();

// ---------- loading overlay ----------
const overlay = $("#boot-overlay");
function bootDone() {
    if (!overlay || overlay.classList.contains("done")) return;
    overlay.classList.add("done");
    setTimeout(() => overlay.remove(), 600);
    maybeRotateHint();
}
// Logisim reports itself ready through Startup.setJava (window.JavaInstance);
// also stop waiting once its first window is drawn, or after a long timeout.
const bootTimer = setInterval(() => {
    const drawn = document.querySelector("#cheerp-container canvas, #cheerp-container .cheerpjWindow");
    if (window.JavaInstance || drawn) { clearInterval(bootTimer); bootDone(); }
}, 500);
setTimeout(() => { clearInterval(bootTimer); bootDone(); }, 120000);

// ---------- phone in portrait: suggest landscape ----------
function maybeRotateHint() {
    if (!root.classList.contains("is-phone")) return;
    if (window.matchMedia("(orientation: portrait)").matches && !localStorage.getItem("rotate-hint-shown")) {
        localStorage.setItem("rotate-hint-shown", "1");
        toast("نصيحة: أدِر الهاتف بالعرض لمساحة رسم أكبر، وكبّر بإصبعين عند الحاجة", { timeout: 7000 });
    }
}

// ---------- version ----------
const ver = $("#app-version");
if (ver) ver.textContent = "الإصدار " + (import.meta.env?.VITE_APP_VERSION || "1.0");
