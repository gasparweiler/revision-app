/* Service worker : garde l'application sur l'appareil pour qu'elle s'ouvre sans réseau.
   VERSION est changée à chaque publication (outils/publier-app.sh) : la nouvelle version
   est téléchargée en entier, puis remplace l'ancienne d'un coup (jamais un mélange des deux). */
const VERSION = "20261226-135907";
const CACHE = "revision-app-" + VERSION;
const FICHIERS = [
  "./", "index.html", "style.css", "stylet.css", "md.js", "sync.js", "donnees.js", "ui.js", "feuille.js", "agenda.js", "vues.js", "outils.js", "stylet.js", "lecteur.js", "comparer.js", "app.js",
  "pdfjs/pdf.min.js", "pdfjs/pdf.worker.min.js",
  "pdfjs/polices/FoxitDingbats.pfb", "pdfjs/polices/FoxitFixed.pfb", "pdfjs/polices/FoxitFixedBold.pfb", "pdfjs/polices/FoxitFixedBoldItalic.pfb", "pdfjs/polices/FoxitFixedItalic.pfb", "pdfjs/polices/FoxitSerif.pfb", "pdfjs/polices/FoxitSerifBold.pfb", "pdfjs/polices/FoxitSerifBoldItalic.pfb", "pdfjs/polices/FoxitSerifItalic.pfb", "pdfjs/polices/FoxitSymbol.pfb", "pdfjs/polices/LiberationSans-Bold.ttf", "pdfjs/polices/LiberationSans-BoldItalic.ttf", "pdfjs/polices/LiberationSans-Italic.ttf", "pdfjs/polices/LiberationSans-Regular.ttf",
  "manifest.webmanifest", "icone-180.png", "icone-192.png", "icone-512.png", "icone-512-maskable.png",
  "polices/cmu-serif-500-roman.woff2", "polices/cmu-serif-500-italic.woff2", "polices/cmu-serif-700-roman.woff2", "polices/cmu-serif-700-italic.woff2",
  "katex/katex.min.js", "katex/katex.min.css",
  "katex/fonts/KaTeX_AMS-Regular.woff2", "katex/fonts/KaTeX_Caligraphic-Bold.woff2", "katex/fonts/KaTeX_Caligraphic-Regular.woff2", "katex/fonts/KaTeX_Fraktur-Bold.woff2", "katex/fonts/KaTeX_Fraktur-Regular.woff2", "katex/fonts/KaTeX_Main-Bold.woff2", "katex/fonts/KaTeX_Main-BoldItalic.woff2", "katex/fonts/KaTeX_Main-Italic.woff2", "katex/fonts/KaTeX_Main-Regular.woff2", "katex/fonts/KaTeX_Math-BoldItalic.woff2", "katex/fonts/KaTeX_Math-Italic.woff2", "katex/fonts/KaTeX_SansSerif-Bold.woff2", "katex/fonts/KaTeX_SansSerif-Italic.woff2", "katex/fonts/KaTeX_SansSerif-Regular.woff2", "katex/fonts/KaTeX_Script-Regular.woff2", "katex/fonts/KaTeX_Size1-Regular.woff2", "katex/fonts/KaTeX_Size2-Regular.woff2", "katex/fonts/KaTeX_Size3-Regular.woff2", "katex/fonts/KaTeX_Size4-Regular.woff2", "katex/fonts/KaTeX_Typewriter-Regular.woff2",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (ev) => {
  ev.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("revision-app-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET" || url.origin !== self.location.origin) return; // GitHub API : jamais en cache ici
  ev.respondWith((async () => {
    const c = await caches.open(CACHE);
    const req = ev.request.mode === "navigate" ? "index.html" : ev.request;
    const trouve = await c.match(req, { ignoreSearch: true });
    if (trouve) return trouve;
    try { return await fetch(ev.request); } catch (e) { return (await c.match("index.html")) || Response.error(); }
  })());
});
