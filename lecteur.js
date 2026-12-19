/* Lecteur de PDF intégré (iPad, téléphone, en ligne). Les PDF cités par les liens viennent de la branche « pdf »
   du dépôt privé (outils/14-publier-pdf.py) et sont gardés sur l'appareil : ensuite, ils s'ouvrent hors ligne.
   Adresse : #/pdf/<chemin>?page=N. Le lecteur passe par-dessus la page, qui garde sa position. */
(function () {
  "use strict";
  const CLE = "pdf:";
  let lib = null, boite = null, cours = null, jeton = 0;

  const K = () => window.STOCK.pdf;
  async function charger() {
    if (!lib) {
      const m = await import("./pdfjs/pdf.min.js");
      m.GlobalWorkerOptions.workerSrc = new URL("pdfjs/pdf.worker.min.js", document.baseURI).href;
      lib = m;
    }
    return lib;
  }

  // Liste des PDF disponibles : { commit, fichiers: { chemin: { sha, taille } } }
  async function index(frais) {
    const garde = await K().lire("pdf-index");
    if (garde && !frais) return garde;
    const ref = await K().gh("/git/ref/heads/pdf", { ok404: true });
    if (!ref) return garde || { commit: null, fichiers: {} };
    if (garde && garde.commit === ref.object.sha) return garde;
    const c = await K().gh(`/git/commits/${ref.object.sha}`);
    const t = await K().gh(`/git/trees/${c.tree.sha}?recursive=1`);
    const n = { commit: ref.object.sha, fichiers: {} };
    for (const x of t.tree) if (x.type === "blob") n.fichiers[x.path] = { sha: x.sha, taille: x.size };
    await K().ecrire("pdf-index", n);
    return n;
  }
  async function telecharger(chemin, f) {
    const donnees = await K().brut(`/git/blobs/${f.sha}`);
    await K().ecrire(CLE + chemin, { sha: f.sha, donnees });
    return donnees;
  }
  async function obtenir(chemin) {
    const garde = await K().lire(CLE + chemin);
    if (garde) {
      // ouverture immédiate ; la version plus récente, s'il y en a une, est prise pour la prochaine fois
      index(true).then((i) => { const f = i.fichiers[chemin]; if (f && f.sha !== garde.sha) return telecharger(chemin, f); }).catch(() => {});
      return garde.donnees;
    }
    const f = (await index(true)).fichiers[chemin];
    if (!f) throw new Error("ce PDF n'est pas encore en ligne. Demande à Claude, sur le PC, de publier les PDF.");
    return telecharger(chemin, f);
  }

  function fermer() {
    if (!boite) return false;
    jeton++;
    if (cours) { cours.obs.disconnect(); cours.doc.destroy(); cours = null; }
    boite.remove(); boite = null;
    document.body.classList.remove("pdf-ouvert");
    return true;
  }

  async function ouvrir(chemin, page) {
    if (boite && boite.dataset.chemin === chemin) return;
    fermer();
    const moi = ++jeton;
    boite = document.createElement("div");
    boite.className = "lecteur"; boite.dataset.chemin = chemin;
    boite.innerHTML = `<div class="lect-barre"><button type="button" class="btn" data-l="retour">← Retour</button><span class="lect-titre"></span>
      <span class="lect-page"></span><button type="button" class="btn" data-l="moins" aria-label="Réduire">−</button><button type="button" class="btn" data-l="plus" aria-label="Agrandir">+</button>
      <button type="button" class="btn" data-l="partager" disabled>Partager</button></div><div class="lect-pages"><p class="lect-info">Ouverture…</p></div>`;
    boite.querySelector(".lect-titre").textContent = chemin.split("/").pop().replace(/\.pdf$/i, "");
    document.body.appendChild(boite);
    document.body.classList.add("pdf-ouvert");
    const zone = boite.querySelector(".lect-pages");
    const b = (n) => boite.querySelector(`[data-l=${n}]`);
    b("retour").onclick = () => { if (window.__pdfDepuisApp) history.back(); else location.hash = "#/"; };
    try {
      const [pdfjs, donnees] = await Promise.all([charger(), obtenir(chemin)]);
      if (moi !== jeton) return;
      const doc = await pdfjs.getDocument({ data: new Uint8Array(donnees.slice(0)), isEvalSupported: false, standardFontDataUrl: new URL("pdfjs/polices/", document.baseURI).href }).promise;
      if (moi !== jeton) { doc.destroy(); return; }
      b("partager").disabled = false;
      b("partager").onclick = () => partager(chemin, donnees);
      await monter(doc, zone, Math.min(Math.max(1, page || 1), doc.numPages), moi);
      b("plus").onclick = () => zoomer(1.25);
      b("moins").onclick = () => zoomer(0.8);
    } catch (e) {
      if (moi !== jeton) return;
      zone.innerHTML = `<p class="lect-info"></p>`;
      zone.firstChild.textContent = e.statut === 0 ? "Pas de réseau, et ce PDF n'est pas encore sur cet appareil. Avec du réseau : Réglages, « Télécharger tous les PDF »." : "Impossible d'ouvrir ce PDF : " + e.message;
    }
  }

  async function monter(doc, zone, page, moi) {
    zone.innerHTML = "";
    const p1 = (await doc.getPage(1)).getViewport({ scale: 1 });
    if (moi !== jeton) return;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const d = document.createElement("div");
      d.className = "lect-feuille"; d.dataset.n = n;
      zone.appendChild(d);
      pages.push({ d, w: p1.width, h: p1.height, rendu: 0, tache: null });
    }
    const obs = new IntersectionObserver((es) => es.forEach((e) => { const p = pages[e.target.dataset.n - 1]; p.visible = e.isIntersecting; e.isIntersecting ? dessiner(p) : vider(p); }), { root: zone, rootMargin: "900px 0px" });
    cours = { doc, zone, pages, obs, zoom: 1, page };
    dimensionner();
    aller(page);
    pages.forEach((p) => obs.observe(p.d));
    zone.addEventListener("scroll", suivre, { passive: true });
    suivre();
  }
  const base = () => Math.min(cours.zone.clientWidth - 16, 1100);
  function dimensionner() {
    for (const p of cours.pages) { const l = base() * cours.zoom; p.d.style.width = l + "px"; p.d.style.height = (l * p.h) / p.w + "px"; }
  }
  function aller(n) { const p = cours.pages[n - 1]; cours.zone.scrollTop = p.d.offsetTop - 8; }
  function suivre() {
    if (!cours || !boite) return;
    const y = cours.zone.scrollTop + cours.zone.clientHeight / 3;
    let n = 1;
    for (const p of cours.pages) { if (p.d.offsetTop <= y) n = +p.d.dataset.n; else break; }
    cours.page = n;
    boite.querySelector(".lect-page").textContent = `${n} / ${cours.pages.length}`;
  }
  async function dessiner(p) {
    const c = cours, largeur = base() * c.zoom;
    if (p.rendu === largeur) return;
    p.rendu = largeur;
    if (p.tache) p.tache.cancel();
    try {
      const pg = await c.doc.getPage(+p.d.dataset.n);
      if (c !== cours || p.rendu !== largeur || !p.visible) return;
      const v1 = pg.getViewport({ scale: 1 });
      if (Math.abs(v1.height / v1.width - p.h / p.w) > 0.002) { // page d'un autre format
        p.w = v1.width; p.h = v1.height;
        const avant = p.d.offsetTop < c.zone.scrollTop, h0 = p.d.offsetHeight;
        p.d.style.height = (largeur * p.h) / p.w + "px";
        if (avant) c.zone.scrollTop += p.d.offsetHeight - h0;
      }
      // netteté de l'écran, limitée à 12 millions de pixels par page (mémoire de l'iPad)
      let k = (largeur / v1.width) * Math.min(window.devicePixelRatio || 1, 2) * 1.25;
      k = Math.min(k, Math.sqrt(12e6 / (v1.width * v1.height)));
      const v = pg.getViewport({ scale: k });
      const t = document.createElement("canvas");
      t.width = Math.floor(v.width); t.height = Math.floor(v.height);
      p.tache = pg.render({ canvasContext: t.getContext("2d"), viewport: v });
      await p.tache.promise;
      if (c !== cours || p.rendu !== largeur || !p.visible) { t.width = t.height = 0; return; }
      const vieux = p.d.querySelector("canvas");
      p.d.replaceChildren(t);
      if (vieux) vieux.width = vieux.height = 0;
    } catch (e) { if (e && e.name !== "RenderingCancelledException") { p.rendu = 0; console.error(e); } }
  }
  function vider(p) {
    if (p.tache) p.tache.cancel();
    p.rendu = 0; p.tache = null;
    const t = p.d.querySelector("canvas");
    if (t) { t.width = t.height = 0; t.remove(); } // rend la mémoire tout de suite (Safari)
  }
  function zoomer(f) {
    const c = cours; if (!c) return;
    const z = Math.min(4, Math.max(0.5, c.zoom * f)), p = c.pages[c.page - 1];
    const part = (c.zone.scrollTop - p.d.offsetTop) / p.d.offsetHeight, mx = (c.zone.scrollLeft + c.zone.clientWidth / 2) / c.zone.scrollWidth;
    c.zoom = z; dimensionner();
    c.zone.scrollTop = p.d.offsetTop + part * p.d.offsetHeight;
    c.zone.scrollLeft = mx * c.zone.scrollWidth - c.zone.clientWidth / 2;
    c.pages.forEach((q) => { if (q.visible) dessiner(q); });
    suivre();
  }
  let minuterie = null;
  window.addEventListener("resize", () => { clearTimeout(minuterie); minuterie = setTimeout(() => zoomer(1), 200); });

  async function partager(chemin, donnees) {
    const nom = chemin.split("/").pop(), f = new File([donnees], nom, { type: "application/pdf" });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) { /* annulé */ } return; }
    const u = URL.createObjectURL(f), l = document.createElement("a");
    l.href = u; l.download = nom; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  }

  // Réglages : tout prendre d'avance, pour travailler sans réseau
  async function toutPrendre(avance) {
    const i = await index(true), L = Object.entries(i.fichiers);
    const manque = [];
    for (const [ch, f] of L) { const g = await K().lire(CLE + ch); if (!g || g.sha !== f.sha) manque.push([ch, f]); }
    const total = manque.reduce((s, [, f]) => s + f.taille, 0); let fait = 0;
    avance(0, total, manque.length);
    for (const [ch, f] of manque) { await telecharger(ch, f); fait += f.taille; avance(fait, total, manque.length); }
    return L.length;
  }

  window.LECTEUR = { ouvrir, fermer, toutPrendre };
})();
