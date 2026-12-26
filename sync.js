/* Stockage et synchronisation.
   Deux modes, même interface (window.STOCK.API) :
   - « local »  : la page est servie par serveur.py sur le PC (127.0.0.1). Lecture directe des fichiers.
   - « github » : la page est servie en ligne (GitHub Pages) et installée sur iPad, téléphone ou PC.
                  Les fichiers du projet viennent du dépôt GitHub privé et sont gardés sur l'appareil
                  (IndexedDB) : tout fonctionne hors ligne. Les saisies sont mises en file d'attente
                  sur l'appareil et envoyées dès que le réseau revient.
   Chaque appareil écrit seulement ses propres fichiers : journal/<appareil>.jsonl et
   journal/cartes-<appareil>.json. Aucune écriture concurrente sur un même fichier, donc pas de conflit. */
(function () {
  "use strict";

  const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname) && !/[?&]github\b/.test(location.search);
  const MOTIFS_MD = [
    /^[^/]+\.md$/,
    /^matieres\/[^/]+\/(index|exercices|diagnostic)\.md$/,
    /^matieres\/[^/]+\/(fiches|cartes|exemples)\/[^/]+\.md$/,
    /^cartes\/[^/]+\.md$/,
  ];
  const RE_JOURNAL = /^journal\/[^/]+\.jsonl$/;
  const RE_CARTES = /^journal\/cartes[^/]*\.json$/;
  const TYPES = new Set(["exercice", "examen-blanc", "journee", "carte-session", "bloc", "note", "travail", "suppression"]);
  const INTERVALLE_SYNC = 60000;

  const voulu = (ch) => MOTIFS_MD.some((re) => re.test(ch)) || RE_JOURNAL.test(ch) || RE_CARTES.test(ch);
  const estMd = (ch) => MOTIFS_MD.some((re) => re.test(ch));

  // ======================= Configuration =======================
  function config() {
    try { return JSON.parse(localStorage.getItem("github-config") || "null"); } catch (e) { return null; }
  }
  function configure() {
    const c = config();
    return !!(c && c.depot && c.jeton && c.appareil);
  }

  // ======================= IndexedDB (secours : localStorage) =======================
  let dbP = null;
  function db() {
    if (!dbP) dbP = new Promise((ok, ko) => {
      try {
        const r = indexedDB.open("revision-epfl", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(r.error);
      } catch (e) { ko(e); }
    });
    return dbP;
  }
  async function lireKV(k) {
    try {
      const d = await db();
      return await new Promise((ok, ko) => {
        const q = d.transaction("kv").objectStore("kv").get(k);
        q.onsuccess = () => ok(q.result);
        q.onerror = () => ko(q.error);
      });
    } catch (e) {
      try { return JSON.parse(localStorage.getItem("kv-" + k) || "null"); } catch (e2) { return null; }
    }
  }
  async function ecrireKV(k, v) {
    try {
      const d = await db();
      await new Promise((ok, ko) => {
        const t = d.transaction("kv", "readwrite");
        t.objectStore("kv").put(v, k);
        t.oncomplete = ok;
        t.onerror = () => ko(t.error);
        t.onabort = () => ko(t.error);
      });
    } catch (e) {
      try { localStorage.setItem("kv-" + k, JSON.stringify(v)); } catch (e2) { /* plein */ }
    }
  }

  // ======================= État en mémoire =======================
  // docs : { chemin: { sha, texte, vu } } (fichiers .md, journaux, cartes de tous les appareils)
  // attente : saisies pas encore envoyées · cartesLocal : états de cartes modifiés sur cet appareil
  const M = { docs: {}, attente: [], cartesLocal: {}, cartesSale: false, head: null };
  const E = { enCours: false, derniere: 0, erreur: "", hs: false };
  let version = 0;
  const abonnes = [];
  function changer() { version++; abonnes.forEach((f) => { try { f(); } catch (e) { /* */ } }); }

  // La file d'attente est la seule donnée qui n'existe nulle part ailleurs : double copie
  // (IndexedDB + localStorage), relue en union au démarrage.
  async function sauverAttente() {
    try { localStorage.setItem("attente-saisies", JSON.stringify(M.attente)); } catch (e) { /* */ }
    try { localStorage.setItem("attente-cartes", JSON.stringify({ c: M.cartesLocal, sale: M.cartesSale })); } catch (e) { /* */ }
    await ecrireKV("attente", { attente: M.attente, cartesLocal: M.cartesLocal, cartesSale: M.cartesSale });
  }
  async function chargerLocal() {
    const [docs, att, meta] = await Promise.all([lireKV("docs"), lireKV("attente"), lireKV("meta")]);
    M.docs = docs || {};
    M.head = (meta && meta.head) || null;
    E.derniere = (meta && meta.derniere) || 0;
    const parId = new Map();
    let ls = [];
    try { ls = JSON.parse(localStorage.getItem("attente-saisies") || "[]"); } catch (e) { /* */ }
    for (const s of [...((att && att.attente) || []), ...ls]) if (s && s.id) parId.set(s.id, s);
    M.attente = [...parId.values()];
    let lc = {};
    try { lc = JSON.parse(localStorage.getItem("attente-cartes") || "null") || {}; } catch (e) { /* */ }
    M.cartesLocal = fusionCartes([(att && att.cartesLocal) || {}, lc.c || {}]);
    M.cartesSale = !!((att && att.cartesSale) || lc.sale);
  }

  // ======================= Utilitaires =======================
  function b64(texte) {
    const o = new TextEncoder().encode(texte);
    let s = "";
    for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode.apply(null, o.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function deB64(b) {
    const s = atob(String(b || "").replace(/\s/g, ""));
    const o = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
    return new TextDecoder().decode(o);
  }
  function idAleatoire() {
    const a = new Uint8Array(6);
    crypto.getRandomValues(a);
    return [...a].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  function horodatage() {
    const d = new Date(), p = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  function majCarte(e) {
    if (!e) return 0;
    if (e.maj) return e.maj;
    const m = String(e.derniere || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0;
  }
  function fusionCartes(liste) {
    const out = {};
    for (const etat of liste) for (const [id, e] of Object.entries(etat || {})) {
      if (!out[id] || majCarte(e) > majCarte(out[id])) out[id] = e;
    }
    return out;
  }
  async function enParallele(items, n, f) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) { const k = i++; await f(items[k]); }
    }));
  }

  // ======================= GitHub =======================
  class ErreurGH extends Error { constructor(msg, statut) { super(msg); this.statut = statut; } }
  async function gh(chemin, opts = {}) {
    const c = config();
    let r;
    try {
      r = await fetch(`${c.api || "https://api.github.com"}/repos/${c.depot}${chemin}`, {
        method: opts.method || "GET",
        cache: "no-store",
        headers: Object.assign(
          { Authorization: "Bearer " + c.jeton, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
          opts.body ? { "Content-Type": "application/json" } : {}
        ),
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch (e) {
      throw new ErreurGH("hors ligne", 0);
    }
    if (r.ok) return r.json();
    if (opts.ok404 && r.status === 404) return null;
    let msg = "";
    try { msg = (await r.json()).message || ""; } catch (e) { /* */ }
    if (r.status === 401) throw new ErreurGH("jeton refusé ou expiré : crée un nouveau jeton (Réglages)", 401);
    if (r.status === 403 && /rate limit/i.test(msg)) throw new ErreurGH("limite de requêtes GitHub atteinte, réessaie dans une heure", 403);
    if (r.status === 403) throw new ErreurGH("accès refusé : le jeton n'a pas le droit « Contents : Read and write » sur ce dépôt", 403);
    if (r.status === 404) throw new ErreurGH("dépôt ou branche introuvable (nom du dépôt ? droits du jeton ?)", 404);
    throw new ErreurGH(`GitHub a répondu ${r.status}${msg ? " : " + msg : ""}`, r.status);
  }
  const encChemin = (ch) => ch.split("/").map(encodeURIComponent).join("/");
  const branche = () => (config() || {}).branche || "main";

  // Lit un fichier du dépôt (texte + sha), null s'il n'existe pas.
  async function lireDistant(chemin) {
    const j = await gh(`/contents/${encChemin(chemin)}?ref=${encodeURIComponent(branche())}`, { ok404: true });
    if (!j) return null;
    if (j.content || !j.size) return { sha: j.sha, texte: deB64(j.content || "") };
    const b = await gh(`/git/blobs/${j.sha}`); // fichier > 1 Mo
    return { sha: j.sha, texte: deB64(b.content) };
  }
  // Écrit un fichier ; `construire(texteActuel)` donne le nouveau texte. Réessaie si le fichier a bougé entre-temps.
  async function ecrireDistant(chemin, construire, message) {
    for (let essai = 0; essai < 4; essai++) {
      const actuel = await lireDistant(chemin);
      const texte = construire(actuel ? actuel.texte : "");
      try {
        const r = await gh(`/contents/${encChemin(chemin)}`, {
          method: "PUT",
          body: Object.assign({ message, content: b64(texte), branch: branche() }, actuel ? { sha: actuel.sha } : {}),
        });
        M.docs[chemin] = { sha: r.content.sha, texte, vu: Date.now() };
        return;
      } catch (e) {
        if (e.statut !== 409 && e.statut !== 422) throw e;
        await new Promise((ok) => setTimeout(ok, 800 * (essai + 1)));
      }
    }
    throw new ErreurGH("conflit d'écriture répété sur " + chemin, 409);
  }

  async function envoyer() {
    const c = config();
    let change = false;
    if (M.attente.length) {
      const lot = M.attente.slice();
      const ids = new Set(lot.map((s) => s.id));
      await ecrireDistant(`journal/${c.appareil}.jsonl`, (actuel) => {
        const deja = new Set();
        for (const l of actuel.split("\n")) { try { deja.add(JSON.parse(l).id); } catch (e) { /* */ } }
        const nouvelles = lot.filter((s) => !deja.has(s.id)).map((s) => JSON.stringify(s)).join("\n");
        return (actuel && !actuel.endsWith("\n") ? actuel + "\n" : actuel) + (nouvelles ? nouvelles + "\n" : "");
      }, `journal (${c.appareil}) : ${lot.length} saisie(s)`);
      M.attente = M.attente.filter((s) => !ids.has(s.id));
      change = true;
    }
    if (M.cartesSale) {
      const local = M.cartesLocal;
      await ecrireDistant(`journal/cartes-${c.appareil}.json`, (actuel) => {
        let distant = {};
        try { distant = JSON.parse(actuel || "{}"); } catch (e) { /* */ }
        return JSON.stringify(fusionCartes([distant, local]), null, 1) + "\n";
      }, `cartes (${c.appareil})`);
      M.cartesSale = false;
      change = true;
    }
    if (change) await sauverAttente();
    return change;
  }

  async function recevoir(force) {
    const ref = await gh(`/git/ref/heads/${encodeURIComponent(branche())}`);
    const head = ref.object.sha;
    if (head === M.head && !force) return false;
    const commit = await gh(`/git/commits/${head}`);
    const arbre = await gh(`/git/trees/${commit.tree.sha}?recursive=1`);
    const distants = arbre.tree.filter((x) => x.type === "blob" && voulu(x.path));
    const aCharger = distants.filter((x) => !M.docs[x.path] || M.docs[x.path].sha !== x.sha);
    const nouveaux = {};
    await enParallele(aCharger, 6, async (x) => {
      const b = await gh(`/git/blobs/${x.sha}`);
      nouveaux[x.path] = { sha: x.sha, texte: deB64(b.content), vu: Date.now() };
    });
    const presents = new Set(distants.map((x) => x.path));
    let change = aCharger.length > 0;
    const docs = {};
    for (const [ch, d] of Object.entries(M.docs)) if (presents.has(ch)) docs[ch] = d; else change = true;
    Object.assign(docs, nouveaux);
    M.docs = docs;
    M.head = head;
    E.tronque = !!arbre.truncated;
    await ecrireKV("docs", M.docs);
    return change;
  }

  let enVol = null;
  function synchroniser(opts = {}) {
    if (LOCAL || !configure()) return Promise.resolve(false);
    if (enVol) return enVol;
    enVol = (async () => {
      E.enCours = true;
      changer();
      let change = false;
      try {
        change = (await envoyer()) || change;
        change = (await recevoir(!!opts.force)) || change;
        E.derniere = Date.now();
        E.erreur = "";
        E.hs = false;
        await ecrireKV("meta", { head: M.head, derniere: E.derniere });
      } catch (e) {
        E.hs = e.statut === 0;
        E.erreur = e.statut === 0 ? "" : e.message;
        if (opts.lancer) throw e;
      } finally {
        E.enCours = false;
        enVol = null;
        changer();
      }
      return change;
    })();
    return enVol;
  }

  // ======================= Interface commune (API) =======================
  const cacheLocal = new Map();
  const API_LOCAL = {
    async fichiers() {
      const r = await fetch("/api/fichiers");
      if (!r.ok) throw new Error("serveur");
      return r.json();
    },
    async md(chemin, frais) {
      if (!frais && cacheLocal.has(chemin)) return cacheLocal.get(chemin);
      const r = await fetch("/api/md?chemin=" + encodeURIComponent(chemin));
      const t = r.ok ? await r.text() : null;
      cacheLocal.set(chemin, t);
      return t;
    },
    vider() { cacheLocal.clear(); },
    async journal() {
      const r = await fetch("/api/journal");
      return r.ok ? r.json() : [];
    },
    async ajouter(saisie) {
      const r = await fetch("/api/journal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(saisie) });
      if (!r.ok) throw new Error((await r.json()).erreur || "erreur d'enregistrement");
      return r.json();
    },
    async supprimer(id) {
      const r = await fetch("/api/journal/supprimer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      return r.ok;
    },
    async cartesEtat() {
      const r = await fetch("/api/cartes-etat");
      return r.ok ? r.json() : {};
    },
    async ecrireCartesEtat(etat) {
      const r = await fetch("/api/cartes-etat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(etat) });
      if (!r.ok) throw new Error("erreur d'enregistrement des cartes");
    },
  };

  function journalFusionne() {
    const parId = new Map();
    const supprimes = new Set();
    const prendre = (s, attente) => {
      if (!s || typeof s !== "object") return;
      if (s.type === "suppression") { supprimes.add(s.cible); return; }
      if (s.id) parId.set(s.id, attente ? Object.assign({}, s, { _attente: true }) : s);
    };
    for (const [ch, d] of Object.entries(M.docs)) {
      if (!RE_JOURNAL.test(ch)) continue;
      for (const l of d.texte.split("\n")) { const t = l.trim(); if (t) { try { prendre(JSON.parse(t)); } catch (e) { /* ligne abîmée */ } } }
    }
    for (const s of M.attente) prendre(s, true);
    return [...parId.values()].filter((s) => !supprimes.has(s.id))
      .sort((a, b) => String(a.enregistre || "").localeCompare(String(b.enregistre || "")));
  }
  function cartesFusionnees() {
    const etats = [];
    for (const [ch, d] of Object.entries(M.docs)) if (RE_CARTES.test(ch)) { try { etats.push(JSON.parse(d.texte)); } catch (e) { /* */ } }
    etats.push(M.cartesLocal);
    return fusionCartes(etats);
  }

  let minuterieCartes = null;
  const API_GITHUB = {
    async fichiers() {
      return Object.entries(M.docs).filter(([ch]) => estMd(ch))
        .map(([ch, d]) => ({ chemin: ch, modifie: (d.vu || 0) / 1000, sha: d.sha }))
        .sort((a, b) => a.chemin.localeCompare(b.chemin));
    },
    async md(chemin) { return M.docs[chemin] ? M.docs[chemin].texte : null; },
    vider() {},
    async journal() { return journalFusionne(); },
    async ajouter(saisie) {
      if (!saisie || !TYPES.has(saisie.type)) throw new Error("type de saisie inconnu");
      const s = Object.assign({}, saisie, { id: idAleatoire(), enregistre: horodatage(), appareil: config().appareil });
      if (JSON.stringify(s).length > 20000) throw new Error("saisie trop longue");
      M.attente.push(s);
      await sauverAttente();
      changer();
      synchroniser();
      return s;
    },
    async supprimer(id) {
      const i = M.attente.findIndex((s) => s.id === id);
      if (i >= 0) M.attente.splice(i, 1);
      else M.attente.push({ type: "suppression", cible: id, id: idAleatoire(), enregistre: horodatage(), appareil: config().appareil });
      await sauverAttente();
      changer();
      synchroniser();
      return true;
    },
    async cartesEtat() { return cartesFusionnees(); },
    async ecrireCartesEtat(etat) {
      const avant = cartesFusionnees();
      for (const [id, e] of Object.entries(etat || {})) {
        if (!avant[id] || majCarte(e) > majCarte(avant[id])) { M.cartesLocal[id] = e; M.cartesSale = true; }
      }
      await sauverAttente();
      clearTimeout(minuterieCartes);
      minuterieCartes = setTimeout(() => synchroniser(), 5000);
    },
  };

  // ======================= Démarrage =======================
  async function init() {
    if (LOCAL) return;
    await chargerLocal();
    try { if (navigator.storage && navigator.storage.persist) E.persistant = await navigator.storage.persist(); } catch (e) { /* */ }
    window.addEventListener("online", () => synchroniser());
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") synchroniser(); });
    window.addEventListener("pagehide", () => { if (M.attente.length || M.cartesSale) synchroniser(); });
    setInterval(() => { if (document.visibilityState === "visible") synchroniser(); }, INTERVALLE_SYNC);
    if ("serviceWorker" in navigator) {
      try {
        await navigator.serviceWorker.register("sw.js");
        let deja = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (!deja) { deja = true; return; }
          const a = document.activeElement;
          const occupe = /^#\/(outils|cartes\/)/.test(location.hash) || (a && /input|textarea|select/i.test(a.tagName));
          if (!occupe) location.reload();
          else if (window.UI) window.UI.toast("Nouvelle version de la plateforme prête : elle s'appliquera au prochain lancement.");
        });
      } catch (e) { /* pas de mode hors ligne pour l'application elle-même */ }
    }
  }

  function etat() {
    const enAttente = M.attente.length + (M.cartesSale ? 1 : 0);
    const age = E.derniere ? Date.now() - E.derniere : null;
    return {
      mode: LOCAL ? "local" : "github", configure: LOCAL || configure(), enCours: E.enCours, derniere: E.derniere,
      erreur: E.erreur, horsLigne: E.hs || (!LOCAL && !navigator.onLine), attente: M.attente.length, cartesSale: M.cartesSale,
      enAttente, age, aDesDonnees: LOCAL || Object.keys(M.docs).length > 0, persistant: E.persistant, tronque: E.tronque,
    };
  }
  function depuis(ms) {
    if (!ms) return "jamais";
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return "à l'instant";
    if (m < 60) return `il y a ${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `il y a ${h} h`;
    return `il y a ${Math.round(h / 24)} j`;
  }
  // Résumé court pour la barre : { texte, niveau : ok | att | mal }
  function resume() {
    const e = etat();
    if (e.mode === "local") return { texte: "PC · fichiers lus en direct", niveau: "ok" };
    if (!e.configure) return { texte: "À configurer (Réglages)", niveau: "mal" };
    const att = e.enAttente ? ` · ${e.attente} saisie(s) en attente` : "";
    if (e.enCours) return { texte: "Synchronisation…" + att, niveau: "ok" };
    if (e.erreur) return { texte: "Erreur : " + e.erreur, niveau: "mal" };
    if (e.horsLigne) return { texte: `Hors ligne · tout est gardé sur l'appareil${att}`, niveau: e.enAttente ? "att" : "ok" };
    if (e.age !== null && e.age > 6 * 3600000) return { texte: `Synchronisé ${depuis(e.derniere)}${att}`, niveau: "att" };
    return { texte: `Synchronisé ${depuis(e.derniere)}${att}`, niveau: e.enAttente ? "att" : "ok" };
  }

  // ======================= Page Réglages =======================
  function vueReglages(S, params) {
    const esc = window.MD.esc;
    const e = etat();
    const c = config() || {};
    let pre = {};
    if (params && params.cfg) { try { pre = JSON.parse(deB64(params.cfg)); } catch (x) { /* */ } }
    const v = (k, d) => esc(pre[k] || c[k] || d || "");
    const r = resume();
    let h = `<div class="entete"><div><div class="surtitre">Plateforme</div><h1>Réglages et synchronisation</h1>
      <div class="sous">${e.mode === "local" ? "Cette page est servie par ton PC (serveur local). Sur iPad et téléphone, utilise l'adresse en ligne : voir plus bas." : "Les fichiers du projet viennent de ton dépôt GitHub privé et restent sur cet appareil : tout marche hors ligne."}</div></div></div>`;
    h += `<div class="alerte-boite ${r.niveau === "ok" ? "ok" : r.niveau}"><strong>État :</strong> ${esc(r.texte)}</div>`;
    if (e.mode === "github") {
      h += `<div class="ligne" style="margin:10px 0 4px"><button class="btn prim" data-rg="sync">Synchroniser maintenant</button><button class="btn" data-rg="tout">Tout retélécharger</button>${e.enAttente ? `<button class="btn" data-rg="export">Exporter les saisies en attente (secours)</button>` : ""}</div>`;
      h += `<p class="petit muet">Dernière synchronisation : ${esc(depuis(e.derniere))} · ${Object.keys(M.docs).length} fichiers sur l'appareil · stockage ${e.persistant ? "protégé" : "non protégé (installe l'app sur l'écran d'accueil)"}${e.tronque ? " · <b>liste GitHub tronquée</b>" : ""}.</p>`;
      h += `<h2 class="titre-zone">Connexion au dépôt GitHub</h2>
      <div class="carte"><div class="form">
        <label class="champ">Dépôt (propriétaire/nom)<input id="rgDepot" placeholder="gasparweiler/revision-e" value="${v("depot")}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        <label class="champ">Branche<input id="rgBranche" value="${v("branche", "main")}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        <label class="champ">Nom de cet appareil<input id="rgAppareil" placeholder="ipad, iphone, pc" value="${esc(c.appareil ? c.appareil.replace(/-[0-9a-f]{4}$/, "") : "")}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      </div>
      <label class="champ" style="margin-top:14px">Jeton d'accès (fine-grained, « Contents : Read and write » sur ce seul dépôt)<input id="rgJeton" type="password" placeholder="github_pat_…" value="${v("jeton")}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      <div class="ligne" style="margin-top:14px"><button class="btn prim" data-rg="enregistrer">Tester et enregistrer</button>${c.jeton ? `<button class="btn" data-rg="lien">Copier un lien de configuration</button><button class="btn discret" data-rg="oublier">Déconnecter cet appareil</button>` : ""}</div>
      <p class="petit muet" style="margin-bottom:0">Le jeton reste sur cet appareil. Il ne donne accès qu'à ce dépôt. Le lien de configuration contient le jeton : envoie-le seulement à toi-même, puis efface le message.</p></div>`;
    }
    h += `<h2 class="titre-zone">Flashcards</h2><div class="carte"><label class="champ" style="max-width:260px">Nouvelles cartes par jour au plus dans « Flashcards du jour » (sur cet appareil). 6 par défaut, plus ce qu'impose la date de l'examen.<input type="number" id="rgNouvelles" min="0" max="100" inputmode="numeric" value="${esc(localStorage.getItem("nouvellesParJour") || "6")}"></label></div>`;
    h += `<h2 class="titre-zone">Date affichée</h2><div class="carte"><label class="champ" style="max-width:260px">Pour voir la plateforme à une autre date (aperçu). Laisse vide en temps normal.<input type="date" id="rgDate" value="${esc(localStorage.getItem("dateSimulee") || "")}"></label></div>`;
    h += `<h2 class="titre-zone">Installer sur iPad ou iPhone</h2><div class="carte doc"><ol>
      <li>Ouvre l'adresse en ligne de la plateforme dans <b>Safari</b>.</li>
      <li>Bouton Partager → <b>Sur l'écran d'accueil</b>. Ouvre ensuite toujours la plateforme depuis cette icône (son stockage est protégé, celui de Safari peut être vidé après 7 jours sans visite).</li>
      <li>Ouvre-la une fois avec du réseau, puis Réglages : colle le jeton, nomme l'appareil, « Tester et enregistrer ».</li>
      <li>Test : mode Avion, ferme l'app, rouvre-la : tout doit s'afficher. Fais une saisie, enlève le mode Avion : elle part en quelques secondes.</li></ol>
      </div>`;
    if (e.mode === "github") h += `<h2 class="titre-zone">PDF</h2><div class="carte"><p style="margin-top:0">Un lien ouvre le PDF ici, à la bonne page, et le garde sur l'appareil. Pour travailler sans réseau, prends-les tous d'avance, en Wi-Fi (environ 120 Mo).</p><button class="btn prim" data-rg="pdf">Télécharger tous les PDF</button><p class="petit muet" id="rgPdf" style="margin-bottom:0"></p></div>`;
    return h;
  }

  function brancherReglages(racine, rafraichir) {
    const UI = window.UI;
    const q = (s) => racine.querySelector(s);
    const nv = q("#rgNouvelles");
    if (nv) nv.addEventListener("change", () => {
      const n = parseInt(nv.value, 10);
      if (n >= 0) { localStorage.setItem("nouvellesParJour", String(n)); UI.toast(n + " nouvelles cartes par jour au plus."); }
    });
    const dt = q("#rgDate");
    if (dt) dt.addEventListener("change", () => {
      if (dt.value) localStorage.setItem("dateSimulee", dt.value); else localStorage.removeItem("dateSimulee");
      UI.toast(dt.value ? "Aperçu à une autre date (les saisies gardent cette date)." : "Retour à la vraie date.");
      rafraichir();
    });
    racine.querySelectorAll("[data-rg]").forEach((b) => b.addEventListener("click", async () => {
      const a = b.dataset.rg;
      if (a === "sync" || a === "tout") {
        b.disabled = true;
        try {
          if (a === "tout") { M.head = null; M.docs = {}; }
          await synchroniser({ force: true, lancer: true });
          UI.toast(etat().horsLigne ? "Hors ligne : réessaie avec du réseau." : "Synchronisé.");
        } catch (e) { UI.toast("Échec : " + e.message); }
        rafraichir();
      }
      if (a === "pdf") {
        const info = q("#rgPdf"), mo = (x) => Math.round(x / 1048576);
        b.disabled = true;
        try {
          const n = await window.LECTEUR.toutPrendre((f, t, k) => { info.textContent = k ? `${mo(f)} / ${mo(t)} Mo. Laisse l'app ouverte.` : ""; });
          info.textContent = `${n} PDF sur cet appareil : ils s'ouvrent sans réseau.`;
        } catch (e) { info.textContent = "Arrêté : " + e.message + ". Appuie encore pour continuer."; }
        b.disabled = false;
      }
      if (a === "export") {
        const blob = new Blob([JSON.stringify({ attente: M.attente, cartes: M.cartesLocal }, null, 1)], { type: "application/json" });
        const u = URL.createObjectURL(blob);
        const l = document.createElement("a");
        l.href = u; l.download = `saisies-en-attente-${horodatage().replace(/[:T]/g, "-")}.json`;
        document.body.appendChild(l); l.click(); l.remove();
      }
      if (a === "oublier") {
        if (M.attente.length || M.cartesSale) { alert("Des saisies ne sont pas encore envoyées. Synchronise d'abord (ou exporte-les)."); return; }
        if (!confirm("Déconnecter cet appareil ? Les fichiers gardés ici seront effacés.")) return;
        localStorage.removeItem("github-config");
        M.docs = {}; M.head = null;
        await ecrireKV("docs", {}); await ecrireKV("meta", {});
        rafraichir();
      }
      if (a === "lien") {
        const c = config();
        const url = location.origin + location.pathname + "#/reglages?cfg=" + encodeURIComponent(b64(JSON.stringify({ depot: c.depot, branche: c.branche, jeton: c.jeton })));
        try { await navigator.clipboard.writeText(url); UI.toast("Lien copié. Ouvre-le sur l'autre appareil, puis nomme cet appareil."); }
        catch (e) { prompt("Copie ce lien :", url); }
      }
      if (a === "enregistrer") {
        const depot = q("#rgDepot").value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
        const jeton = q("#rgJeton").value.trim();
        const nom = q("#rgAppareil").value.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        if (!/^[\w.-]+\/[\w.-]+$/.test(depot)) { UI.toast("Dépôt : écris « propriétaire/nom »."); return; }
        if (!jeton) { UI.toast("Colle le jeton."); return; }
        if (!nom) { UI.toast("Donne un nom à cet appareil (ipad, iphone…)."); return; }
        const ancien = config();
        const garderId = ancien && ancien.appareil && ancien.appareil.replace(/-[0-9a-f]{4}$/, "") === nom;
        const appareil = garderId ? ancien.appareil : nom + "-" + idAleatoire().slice(0, 4);
        const changeDepot = !ancien || ancien.depot !== depot;
        localStorage.setItem("github-config", JSON.stringify(Object.assign(ancien && ancien.api ? { api: ancien.api } : {}, { depot, jeton, branche: q("#rgBranche").value.trim() || "main", appareil })));
        if (changeDepot) { M.docs = {}; M.head = null; }
        b.disabled = true;
        try {
          await synchroniser({ force: true, lancer: true });
          if (etat().horsLigne) throw new Error("pas de réseau");
          UI.toast(`Connecté : ${Object.keys(M.docs).length} fichiers téléchargés.`);
          if (location.hash.includes("cfg=")) history.replaceState(null, "", "#/reglages");
          if (window.APP) await window.APP.recharger();
          location.hash = "#/";
        } catch (e) {
          UI.toast("Échec : " + e.message);
          b.disabled = false;
        }
      }
    }));
  }

  // Fichier binaire du dépôt (PDF), pour lecteur.js
  async function brut(chemin) {
    const c = config();
    let r;
    try {
      r = await fetch(`${c.api || "https://api.github.com"}/repos/${c.depot}${chemin}`, { headers: { Authorization: "Bearer " + c.jeton, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" } });
      if (r.ok) return await r.arrayBuffer();
    } catch (e) { throw new ErreurGH("hors ligne", 0); }
    throw new ErreurGH("GitHub a répondu " + r.status, r.status);
  }

  window.STOCK = {
    mode: LOCAL ? "local" : "github",
    API: LOCAL ? API_LOCAL : API_GITHUB,
    init, synchroniser, etat, resume, depuis, configure,
    get version() { return version; },
    surChangement(f) { abonnes.push(f); },
    vueReglages, brancherReglages,
    pdf: { lire: lireKV, ecrire: ecrireKV, gh, brut },
  };
})();
