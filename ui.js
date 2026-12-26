/* Composants d'interface communs. */
(function () {
  "use strict";
  const { esc } = window.MD;
  const D = window.D;

  function puce(slug, texte) {
    const m = D.PAR_SLUG[slug];
    if (!m) return `<span class="etiq">${esc(texte || slug || "Toutes matières")}</span>`;
    return `<span class="puce" style="--c:${m.couleur}">${esc(texte || m.court)}</span>`;
  }

  function niveau(n, slug) {
    const c = slug && D.PAR_SLUG[slug] ? D.PAR_SLUG[slug].couleur : "var(--ok)";
    if (n === null || n === undefined || isNaN(n)) return '<span class="muet">—</span>';
    let s = `<span class="niveau" style="--c:${c}" title="Niveau ${n} sur 4">`;
    for (let i = 1; i <= 4; i++) s += `<i class="${i <= n ? "on" : ""}"></i>`;
    return s + `</span> <span class="petit tnum">${n}</span>`;
  }
  const NIVEAUX = ["0 · pas revu", "1 · je reconnais", "2 · je refais avec indices", "3 · je refais seul", "4 · seul, vite, sur du nouveau"];

  function jRestants(n) {
    if (n === 0) return "aujourd'hui";
    if (n === 1) return "demain";
    if (n < 0) return `il y a ${-n} j`;
    return `dans ${n} j`;
  }

  function duree(ms, avecSecondes = true) {
    const neg = ms < 0;
    ms = Math.abs(ms);
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const pad = (x) => String(x).padStart(2, "0");
    const t = h ? `${h}:${pad(m)}${avecSecondes ? ":" + pad(sec) : ""}` : `${pad(m)}${avecSecondes ? ":" + pad(sec) : ""}`;
    return (neg ? "−" : "") + t;
  }
  function minutesTexte(min) {
    min = Math.round(min);
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
  }

  let toastT;
  function toast(msg, ms) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("vu");
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove("vu"), ms || 2600);
  }

  // Bip court (Web Audio), sans fichier son.
  let ctx;
  // Son des chronos coupé (bibliothèque, 21.12) : gardé sur l'appareil. Les alertes restent visibles (rouge, consigne).
  const sonCoupe = () => localStorage.getItem("sonChrono") === "off";
  const boutonSon = () => `<button type="button" class="btn" data-son>${sonCoupe() ? "🔕 Son coupé" : "🔔 Son activé"}</button>`;
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-son]");
    if (!b) return;
    localStorage.setItem("sonChrono", sonCoupe() ? "on" : "off");
    document.querySelectorAll("[data-son]").forEach((x) => { x.textContent = x.dataset.court !== undefined ? (sonCoupe() ? "🔕" : "🔔") : sonCoupe() ? "🔕 Son coupé" : "🔔 Son activé"; });
    toast(sonCoupe() ? "Son des chronos coupé : les alertes restent visibles, sans bip." : "Son des chronos activé.");
  });
  function bip(fois = 2, freq = 880) {
    if (sonCoupe()) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      for (let i = 0; i < fois; i++) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = freq;
        o.type = "sine";
        const t0 = ctx.currentTime + i * 0.35;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
        o.connect(g).connect(ctx.destination);
        o.start(t0);
        o.stop(t0 + 0.3);
      }
    } catch (e) { /* pas de son : tant pis */ }
  }
  function notifier(titre, corps) {
    bip(3);
    try {
      if ("Notification" in window && Notification.permission === "granted") new Notification(titre, { body: corps, silent: true });
    } catch (e) { /* ignoré */ }
  }
  function demanderNotifications() {
    try {
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    } catch (e) { /* ignoré */ }
  }

  function selectMatiere(id, valeur, avecVide) {
    return `<select id="${id}">${avecVide ? '<option value="">—</option>' : ""}${D.MATIERES.map(
      (m) => `<option value="${m.slug}"${m.slug === valeur ? " selected" : ""}>${esc(m.nom)}</option>`
    ).join("")}</select>`;
  }

  function vide(msg, detail) {
    return `<div class="carte"><p style="margin:0"><strong>${esc(msg)}</strong></p>${detail ? `<p class="muet petit" style="margin:6px 0 0">${detail}</p>` : ""}</div>`;
  }

  // Petit graphique en barres (SVG), sans bibliothèque.
  function barres(donnees, opts = {}) {
    const L = opts.largeur || 1000, H = opts.hauteur || 160, m = { g: 28, d: 8, h: 10, b: 24 };
    const max = Math.max(opts.max || 0, ...donnees.map((d) => d.v), 1);
    const n = donnees.length || 1;
    const bw = (L - m.g - m.d) / n;
    let s = `<svg viewBox="0 0 ${L} ${H}" width="100%" role="img" aria-label="${esc(opts.titre || "graphique")}">`;
    for (let k = 0; k <= 2; k++) {
      const y = m.h + (H - m.h - m.b) * (1 - k / 2);
      s += `<line class="axe" x1="${m.g}" x2="${L - m.d}" y1="${y}" y2="${y}"/><text x="${m.g - 6}" y="${y + 4}" font-size="10" text-anchor="end">${Math.round((max * k) / 2)}</text>`;
    }
    donnees.forEach((d, i) => {
      const h = ((H - m.h - m.b) * d.v) / max;
      const x = m.g + i * bw + bw * 0.18, w = bw * 0.64;
      const y = H - m.b - h;
      s += `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(h, 0)}" rx="2" fill="${d.couleur || "var(--texte-2)"}"><title>${esc(d.titre || d.lib + " : " + d.v)}</title></rect>`;
      if (n <= 31) s += `<text x="${x + w / 2}" y="${H - 8}" font-size="10" text-anchor="middle">${esc(d.lib)}</text>`;
    });
    return s + "</svg>";
  }

  window.UI = { sonCoupe, boutonSon, puce, niveau, NIVEAUX, jRestants, duree, minutesTexte, toast, bip, notifier, demanderNotifications, selectMatiere, vide, barres };
})();
