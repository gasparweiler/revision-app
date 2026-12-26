/* Lecteur de PDF intégré (iPad, téléphone, en ligne). Les PDF cités par les liens viennent de la branche « pdf »
   du dépôt privé (outils/14-publier-pdf.py) et sont gardés sur l'appareil : ensuite, ils s'ouvrent hors ligne.
   Écran partagé (22.12) : énoncé à gauche (stylet, stylet.js), corrigé à droite.
   Adresse : #/pdf/<chemin>?page=N[&droite=N]. Le lecteur passe par-dessus la page, qui garde sa position. */
(function () {
  "use strict";
  const CLE = "pdf:";
  let lib = null, boite = null, G = null, R = null, ecriture = null; // G : côté gauche (document travaillé), R : côté droit (corrigé)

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
    if (ecriture) { ecriture.detacher(); ecriture = null; }
    G.vider(); if (R) { R.vider(); R = null; }
    boite.remove(); boite = null; G = null;
    document.body.classList.remove("pdf-ouvert");
    return true;
  }
  const lireDoc = async (donnees) => (await charger()).getDocument({ data: new Uint8Array(donnees.slice(0)), isEvalSupported: false, standardFontDataUrl: new URL("pdfjs/polices/", document.baseURI).href }).promise;
  const message = (e) => e.statut === 0 ? "Pas de réseau, et ce PDF n'est pas encore sur cet appareil. Avec du réseau : Réglages, « Télécharger tous les PDF »." : "Impossible d'ouvrir ce PDF : " + e.message;

  // ----- Corrigé d'un énoncé : même dossier, même nom sans « enonce / corrige / reponses » ni numéro (« 1.- »).
  // Même règle dans outils/14-publier-pdf.py, qui met ces corrigés en ligne.
  const dossier = (ch) => ch.slice(0, ch.lastIndexOf("/") + 1), nomDe = (ch) => ch.slice(dossier(ch).length).replace(/\.pdf$/i, "");
  const racineNom = (n) => n.replace(/(^|-)\d\.-/, "$1").replace(/-(corriges?(-exercices)?|enonces?|reponses)$/, "");
  const estCorrige = (ch) => /-(corriges?(-exercices)?|reponses)$/.test(nomDe(ch));
  const EST_FICHE = /\/fiches\/pdf\//; // PDF d'une fiche : pages à trous, puis pages remplies
  const pareil = (ch, fichiers, corrige) => Object.keys(fichiers).find((x) => x !== ch && dossier(x) === dossier(ch) && racineNom(nomDe(x)) === racineNom(nomDe(ch)) && estCorrige(x) === corrige) || null;

  // Page de l'autre document qui traite le même exercice : code du livret (N07…), « Exercice 4 », sinon le texte commun.
  async function pageJumelle(docA, page, docB) {
    const texte = async (d, n) => (await (await d.getPage(n)).getTextContent()).items.map((x) => x.str + (x.hasEOL ? "\n" : "")).join("");
    const a = await texte(docA, page), B = [];
    for (let n = 1; n <= docB.numPages; n++) B.push(await texte(docB, n));
    for (const motif of [/(?:^|\n)\s*([NRLS]\d+(?:\.\d+)?)(?=\s)/, /(?:^|\n)\s*((?:Exercice|Exercise|Probl[èe]me|Problem)\s*\d+)(?!\d)/i, /(?:^|\n)\s*(\d{1,2}\.\s+\p{L}[^\n]{8,24})/u]) {
      const m = a.match(motif);
      if (!m) continue;
      const r = new RegExp("(?:^|\\n)\\s*" + m[1].trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*") + (/\d$/.test(m[1]) ? "(?![\\d.]*\\d)" : ""), "i"), i = B.findIndex((t) => r.test(t));
      if (i >= 0) return i + 1;
      if (/^[NRLS]\d/.test(m[1])) { window.UI.toast(`Pas de ${m[1]} dans le document de droite : demande la correction à Claude.`, 5000); return 1; }
    }
    const suites = (t) => { const m = t.toLowerCase().match(/[\p{L}\d]+/gu) || [], s = new Set(); for (let i = 0; i + 4 <= m.length; i++) s.add(m.slice(i, i + 4).join(" ")); return s; };
    const sb = B.map(suites), sa = [...suites(a)].filter((x) => { const n = sb.filter((s) => s.has(x)).length; return n && n <= Math.max(1, B.length / 3); }); // sans les en-têtes répétés
    const notes = sb.map((s) => sa.filter((x) => s.has(x)).length), max = Math.max(...notes);
    return max < 4 ? Math.min(page, docB.numPages) : notes.findIndex((x) => x >= max * 0.25) + 1;
  }

  async function ouvrir(chemin, page, avec) {
    if (boite && boite.dataset.chemin === chemin) return;
    fermer();
    const moi = document.createElement("div");
    boite = moi;
    boite.className = "lecteur"; boite.dataset.chemin = chemin;
    boite.innerHTML = `<div class="lect-barre"><button type="button" class="btn" data-l="retour">← Retour</button><span class="lect-titre"></span>
      <span class="lect-page"></span><button type="button" class="btn" data-l="moins" aria-label="Réduire">−</button><button type="button" class="btn" data-l="plus" aria-label="Agrandir">+</button>
      <button type="button" class="btn" data-l="partage" disabled>${estCorrige(chemin) ? "Avec l'énoncé" : "Corrigé à droite"}</button><button type="button" class="btn" data-l="partager" disabled>Partager</button></div>
      <div class="lect-corps"><div class="lect-cote gauche"><div class="lect-pages"><p class="lect-info">Ouverture…</p></div></div></div>`;
    boite.querySelector(".lect-titre").textContent = nomDe(chemin);
    document.body.appendChild(boite);
    document.body.classList.add("pdf-ouvert");
    const b = (n) => moi.querySelector(`[data-l=${n}]`);
    b("retour").onclick = () => { if (window.__pdfDepuisApp) history.back(); else location.hash = "#/"; };
    const g = G = panneau(moi.querySelector(".lect-pages"), moi.querySelector(".lect-page"));
    try {
      const [, donnees] = await Promise.all([charger(), obtenir(chemin)]);
      if (moi !== boite) return;
      const doc = await lireDoc(donnees);
      if (moi !== boite) { doc.destroy(); return; }
      b("partager").disabled = false;
      b("partager").onclick = () => partager(chemin, donnees);
      await g.monter(doc, page);
      if (moi !== boite) return;
      ecriture = window.STYLET.attacher(g.zone, { cle: "pdf:" + chemin, sel: ".lect-feuille", page: () => g.page, barre: (x) => moi.querySelector(".lect-barre").after(x) });
      b("plus").onclick = () => g.zoomer(1.25);
      b("moins").onclick = () => g.zoomer(0.8);
      b("partage").disabled = false;
      b("partage").onclick = () => { if (R) fermerDroite(); else if (estCorrige(chemin)) versEnonce(chemin, g); else ouvrirDroite(null); };
      if (avec) ouvrirDroite(avec);
    } catch (e) {
      if (moi !== boite) return;
      g.info(message(e));
    }
  }

  // Corrigé ouvert seul : l'énoncé passe à gauche, le corrigé reste ouvert à droite, à la même page.
  async function versEnonce(chemin, g) {
    const moi = boite;
    try {
      let e = pareil(chemin, (await index()).fichiers, false);
      if (!e) e = pareil(chemin, (await index(true)).fichiers, false);
      if (!e) { window.UI.toast("Pas d'énoncé trouvé pour ce corrigé."); return; }
      const d = await lireDoc(await obtenir(e)), n = await pageJumelle(g.doc, g.page, d);
      d.destroy();
      if (moi === boite) location.replace("#/pdf/" + encodeURIComponent(e) + "?page=" + n + "&droite=" + g.page);
    } catch (x) { window.UI.toast(message(x)); }
  }

  function fermerDroite() {
    if (!R) return;
    R.vider(); R = null;
    boite.querySelector(".lect-sep").remove(); boite.querySelector(".lect-cote.droite").remove();
    boite.classList.remove("partage");
    const p = boite.querySelector("[data-l=partage]"); p.classList.remove("actif"); p.textContent = "Corrigé à droite";
  }

  async function ouvrirDroite(pageVoulue) {
    const moi = boite, chemin = moi.dataset.chemin, corps = moi.querySelector(".lect-corps");
    moi.classList.add("partage");
    const p = moi.querySelector("[data-l=partage]"); p.classList.add("actif"); p.textContent = "Fermer le corrigé";
    corps.insertAdjacentHTML("beforeend", `<div class="lect-sep" role="separator" aria-label="Largeur des deux côtés"></div><div class="lect-cote droite"><div class="lect-tete"><select aria-label="Document de droite"></select><span class="lect-page2"></span><button type="button" class="btn" data-r="suivre" title="Aller à l'exercice affiché à gauche">Même exercice</button><button type="button" class="btn" data-r="moins" aria-label="Réduire">−</button><button type="button" class="btn" data-r="plus" aria-label="Agrandir">+</button></div><div class="lect-pages"><p class="lect-info">Ouverture…</p></div></div>`);
    separateur(corps, corps.querySelector(".lect-sep"));
    const cote = corps.querySelector(".droite"), choix = cote.querySelector("select"), r = R = panneau(cote.querySelector(".lect-pages"), cote.querySelector(".lect-page2"));
    const la = () => moi === boite && R === r, b = (n) => cote.querySelector(`[data-r=${n}]`);
    b("plus").onclick = () => r.zoomer(1.25);
    b("moins").onclick = () => r.zoomer(0.8);
    let actuel = null, tour = 0;
    const jumelle = async (doc) => EST_FICHE.test(chemin) && actuel === chemin ? Math.min(doc.numPages, G.page + (G.page <= doc.numPages / 2 ? doc.numPages / 2 : 0)) : pageJumelle(G.doc, G.page, doc);
    b("suivre").onclick = async () => { if (r.doc) { const n = await jumelle(r.doc); if (la()) r.aller(n); } };
    async function montrer(ch, n) {
      const t = ++tour;
      actuel = ch; r.vider(); r.info("Ouverture…");
      try {
        const doc = await lireDoc(await obtenir(ch));
        if (!la() || t !== tour) { doc.destroy(); return; }
        const page = n || await jumelle(doc).catch(() => 1);
        if (!la() || t !== tour) { doc.destroy(); return; }
        await r.monter(doc, page);
      } catch (e) { if (la() && t === tour) r.info(message(e)); }
    }
    choix.onchange = () => { if (choix.value) montrer(choix.value); };
    try {
      const cherche = (i) => EST_FICHE.test(chemin) ? chemin : pareil(chemin, i.fichiers, true);
      let i = await index(), ch = cherche(i);
      if (!ch) { i = await index(true).catch(() => i); ch = cherche(i); } // corrigé publié depuis
      if (!la()) return;
      const mat = chemin.split("/").slice(0, 2).join("/") + "/", l = Object.keys(i.fichiers).filter((x) => x.startsWith(mat) && (!EST_FICHE.test(x) || x === ch)).sort((x, y) => estCorrige(y) - estCorrige(x) || x.localeCompare(y));
      choix.replaceChildren(new Option("Choisir un document…", ""), ...l.map((x) => new Option(nomDe(x), x)));
      if (ch) { choix.value = ch; montrer(ch, typeof pageVoulue === "number" ? pageVoulue : 0); }
      else r.info("Pas de corrigé trouvé pour ce document. Tu peux en choisir un autre dans la liste ci-dessus.");
    } catch (e) { if (la()) r.info(message(e)); }
  }

  // Barre entre les deux côtés : on la glisse ; la position est gardée sur l'appareil.
  function separateur(corps, s) {
    const mettre = (v) => corps.style.setProperty("--sep", v + "%");
    mettre(+localStorage.getItem("lectSep") || 50);
    let actif = false, v = null;
    s.onpointerdown = (ev) => { actif = true; s.setPointerCapture(ev.pointerId); ev.preventDefault(); };
    s.onpointermove = (ev) => {
      if (!actif) return;
      const r = corps.getBoundingClientRect(), colonne = getComputedStyle(corps).flexDirection === "column";
      v = Math.round(Math.min(75, Math.max(25, 100 * (colonne ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width)))); mettre(v);
    };
    s.onpointerup = s.onpointercancel = () => { actif = false; if (v) localStorage.setItem("lectSep", v); };
  }

  // ----- Un côté du lecteur : pages d'un PDF, dessinées seulement quand elles approchent de l'écran
  function panneau(zone, etiquette) {
    let c = null, largeurVue = 0, minuterie = null;
    const base = () => Math.max(120, Math.min(zone.clientWidth - 16, 1100));
    const taille = new ResizeObserver(() => { // rotation, clavier, barre du milieu
      if (!c || zone.clientWidth === largeurVue) return;
      clearTimeout(minuterie); minuterie = setTimeout(() => zoomer(1), 150);
    });
    taille.observe(zone);
    function info(t) { zone.innerHTML = `<p class="lect-info"></p>`; zone.firstChild.textContent = t; }
    function vider() {
      if (!c) return;
      const x = c; c = null;
      x.obs.disconnect(); x.pages.forEach(effacer); x.doc.destroy();
      zone.removeEventListener("scroll", suivre); etiquette.textContent = "";
    }
    async function monter(doc, page) {
      const p1 = (await doc.getPage(1)).getViewport({ scale: 1 });
      if (!zone.isConnected) { doc.destroy(); return; }
      vider();
      zone.innerHTML = "";
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const d = document.createElement("div");
        d.className = "lect-feuille"; d.dataset.n = n;
        zone.appendChild(d);
        pages.push({ d, w: p1.width, h: p1.height, rendu: 0, tache: null });
      }
      const obs = new IntersectionObserver((es) => es.forEach((e) => { const p = pages[e.target.dataset.n - 1]; p.visible = e.isIntersecting; e.isIntersecting ? dessiner(p) : effacer(p); }), { root: zone, rootMargin: "900px 0px" });
      c = { doc, pages, obs, zoom: 1, page: 1 };
      dimensionner();
      aller(Math.min(Math.max(1, page || 1), doc.numPages));
      pages.forEach((p) => obs.observe(p.d));
      zone.addEventListener("scroll", suivre, { passive: true });
    }
    function dimensionner() {
      largeurVue = zone.clientWidth;
      for (const p of c.pages) { const l = base() * c.zoom; p.d.style.width = l + "px"; p.d.style.height = (l * p.h) / p.w + "px"; }
    }
    function aller(n) { zone.scrollTop = c.pages[n - 1].d.offsetTop - 8; suivre(); }
    function suivre() {
      if (!c) return;
      const y = zone.scrollTop + zone.clientHeight / 3;
      let n = 1;
      for (const p of c.pages) { if (p.d.offsetTop <= y) n = +p.d.dataset.n; else break; }
      c.page = n;
      etiquette.textContent = `${n} / ${c.pages.length}`;
    }
    async function dessiner(p) {
      const moi = c, largeur = base() * c.zoom;
      if (p.rendu === largeur) return;
      p.rendu = largeur;
      if (p.tache) p.tache.cancel();
      try {
        const pg = await moi.doc.getPage(+p.d.dataset.n);
        if (moi !== c || p.rendu !== largeur || !p.visible) return;
        const v1 = pg.getViewport({ scale: 1 });
        if (Math.abs(v1.height / v1.width - p.h / p.w) > 0.002) { // page d'un autre format
          p.w = v1.width; p.h = v1.height;
          const avant = p.d.offsetTop < zone.scrollTop, h0 = p.d.offsetHeight;
          p.d.style.height = (largeur * p.h) / p.w + "px";
          if (avant) zone.scrollTop += p.d.offsetHeight - h0;
        }
        // netteté de l'écran, limitée à 12 millions de pixels par page (mémoire de l'iPad)
        let k = (largeur / v1.width) * Math.min(window.devicePixelRatio || 1, 2) * 1.25;
        k = Math.min(k, Math.sqrt(12e6 / (v1.width * v1.height)));
        const v = pg.getViewport({ scale: k });
        const t = document.createElement("canvas");
        t.width = Math.floor(v.width); t.height = Math.floor(v.height);
        p.tache = pg.render({ canvasContext: t.getContext("2d"), viewport: v });
        await p.tache.promise;
        if (moi !== c || p.rendu !== largeur || !p.visible) { t.width = t.height = 0; return; }
        const vieux = p.d.querySelector("canvas");
        p.d.prepend(t); // l'écriture au stylet (svg.encre) reste au-dessus
        if (vieux) { vieux.width = vieux.height = 0; vieux.remove(); }
      } catch (e) { if (moi === c && e && e.name !== "RenderingCancelledException") { p.rendu = 0; console.error(e); } }
    }
    function effacer(p) {
      if (p.tache) p.tache.cancel();
      p.rendu = 0; p.tache = null;
      const t = p.d.querySelector("canvas");
      if (t) { t.width = t.height = 0; t.remove(); } // rend la mémoire tout de suite (Safari)
    }
    function zoomer(f) {
      if (!c) return;
      const z = Math.min(4, Math.max(0.5, c.zoom * f)), p = c.pages[c.page - 1];
      const part = (zone.scrollTop - p.d.offsetTop) / p.d.offsetHeight, mx = (zone.scrollLeft + zone.clientWidth / 2) / zone.scrollWidth;
      c.zoom = z; dimensionner();
      zone.scrollTop = p.d.offsetTop + part * p.d.offsetHeight;
      zone.scrollLeft = mx * zone.scrollWidth - zone.clientWidth / 2;
      c.pages.forEach((q) => { if (q.visible) dessiner(q); });
      suivre();
    }
    return { zone, monter, vider, info, zoomer, aller, get page() { return c ? c.page : 1; }, get doc() { return c && c.doc; } };
  }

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

  window.LECTEUR = { ouvrir, fermer, toutPrendre, separateur };
})();
