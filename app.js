/* Application : chargement des fichiers, navigation, rafraîchissement automatique. */
(function () {
  "use strict";
  const { esc } = window.MD;
  const D = window.D, UI = window.UI, V = window.V, O = window.O;

  const S = { fichiers: [], docs: {}, plan: null, progres: null, erreurs: [], journal: [], cartesEtat: {}, paquets: [], signature: "" };
  const ST = window.STOCK;
  let serveurOk = true;

  async function charger(frais) {
    S.fichiers = await D.API.fichiers();
    if (frais) D.API.vider();
    const textes = await Promise.all(S.fichiers.map((f) => D.API.md(f.chemin)));
    S.docs = {};
    S.fichiers.forEach((f, i) => (S.docs[f.chemin] = textes[i]));
    S.plan = D.lirePlan(S.docs["plan.md"] || "");
    S.progres = D.lireProgres(S.docs["progres.md"] || "");
    S.erreurs = D.lireErreurs(S.docs["erreurs.md"] || "");
    [S.journal, S.cartesEtat] = await Promise.all([D.API.journal(), D.API.cartesEtat()]);
    S.paquets = S.fichiers
      .filter((f) => /(^|\/)cartes\/[^/]+\.md$/.test(f.chemin))
      .map((f) => {
        const p = D.lireCartes(S.docs[f.chemin], f.chemin);
        const parts = f.chemin.split("/");
        p.chemin = f.chemin;
        p.slug = parts[0] === "matieres" ? parts[1] : D.matiereDe(p.titre + " " + f.chemin);
        return p;
      })
      .filter((p) => p.cartes.length);
    S.signature = signature();
    S.version = ST.version;
  }
  function signature() { return S.fichiers.map((f) => f.chemin + ":" + f.modifie).join("|"); }

  // Icônes (traits fins, style SF Symbols)
  const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICO = {
    auj: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>'),
    planning: svg('<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
    progres: svg('<path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 3 5-6"/>'),
    erreurs: svg('<path d="M5 4.5h10l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 19V6a1.5 1.5 0 0 1 1-1.5Z"/><path d="M8 12h8M8 16h5"/>'),
    cartes: svg('<rect x="3" y="7" width="14" height="13" rx="2.5"/><path d="M7 4h11.5A2.5 2.5 0 0 1 21 6.5V16"/>'),
    fiches: svg('<path d="M6.5 3.5h7l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5Z"/><path d="M13.5 3.5V8H18M8.5 12.5h6M8.5 16h4"/>'),
    journal: svg('<path d="M5 6h14M5 12h14M5 18h9"/>'),
    exercice: svg('<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5l2.5 1.5M10 3h4M19 6l1.5-1.5"/>'),
    examen: svg('<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9"/>'),
    bloc: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>'),
    qcm: svg('<path d="M7 5v6M4 8h6M14 8h6M5 19l4-4M5 15l4 4M14 17h6"/>'),
    methode: svg('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5Z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5Z"/>'),
    prompt: svg('<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5Z"/><path d="M8 9.5h8M8 12.8h5"/>'),
    documents: svg('<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5H10l2 2h6.5a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>'),
    reglages: svg('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
    menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  };

  // ---------- Navigation ----------
  function nav(route) {
    const d = D.aujourdhui();
    const errOuv = S.erreurs.filter((e) => e.ouverte).length;
    const lien = (href, ico, txt, compte, actif, chaud) => `<a href="${href}" class="${actif ? "actif" : ""}"><span class="ico">${ico}</span>${txt}${compte !== undefined && compte !== "" ? `<span class="compte ${chaud ? "chaud" : ""}">${compte}</span>` : ""}</a>`;
    let h = "";
    h += lien("#/", ICO.auj, "Aujourd'hui", "", route === "");
    h += lien("#/planning", ICO.planning, "Planning", "", route.startsWith("planning") || route.startsWith("jour"));
    h += `<div class="groupe">Matières</div>`;
    for (const m of D.MATIERES) {
      const ex = S.plan.examens.find((e) => e.slug === m.slug);
      const n = ex ? D.ecartJours(d, ex.date) : null;
      h += `<a href="#/matiere/${m.slug}" class="${route.startsWith("matiere/" + m.slug) ? "actif" : ""}"><span class="pastille" style="background:${m.couleur}"></span>${esc(m.court)}<span class="compte">${n === null ? "" : n > 0 ? "J−" + n : n === 0 ? "auj." : "✓"}</span></a>`;
    }
    h += `<div class="groupe">Suivi</div>`;
    h += lien("#/progres", ICO.progres, "Progrès", "", route.startsWith("progres"));
    h += lien("#/erreurs", ICO.erreurs, "Carnet d'erreurs", errOuv || "", route.startsWith("erreurs"), errOuv > 0);
    h += lien("#/cartes", ICO.cartes, "Flashcards", "", route.startsWith("cartes"));
    h += lien("#/fiches", ICO.fiches, "Fiches", "", route.startsWith("fiche"));
    h += lien("#/journal", ICO.journal, "Journal", S.journal.filter((s) => s.type !== "travail").length || "", route.startsWith("journal"));
    h += `<div class="groupe">Outils</div>`;
    h += lien("#/outils/exercice", ICO.exercice, "Chrono exercice", O.lire("chronoExercice") ? "●" : "", route.startsWith("outils/exercice"), true);
    h += lien("#/outils/bloc", ICO.exercice, "Chrono de bloc", O.lire("chronoBloc") ? "●" : "", route.startsWith("outils/bloc"), true);
    h += lien("#/outils/examen", ICO.examen, "Examen blanc", O.lire("chronoExamen") ? "●" : "", route.startsWith("outils/examen"), true);
    h += lien("#/outils/qcm", ICO.qcm, "Points négatifs", "", route.startsWith("outils/qcm"));
    h += `<div class="groupe">Référence</div>`;
    h += lien("#/methode", ICO.methode, "La méthode", "", route.startsWith("methode"));
    h += lien("#/prompt", ICO.prompt, "Prompt autre LLM", "", route.startsWith("prompt"));
    h += lien("#/documents", ICO.documents, "Documents", "", route.startsWith("documents") || route.startsWith("doc/"));
    const rs = ST.resume();
    h += lien("#/reglages", ICO.reglages, "Réglages et synchro", rs.niveau === "ok" ? "" : "!", route.startsWith("reglages"), rs.niveau !== "ok");
    document.getElementById("nav").innerHTML = h;
    // Barre d'onglets en bas (iPad en portrait, téléphone)
    const chrono = O.lire("chronoExercice") || O.lire("chronoExamen") || O.lire("chronoBloc");
    const lienChrono = O.lire("chronoExamen") ? "#/outils/examen" : O.lire("chronoBloc") && !O.lire("chronoExercice") ? "#/outils/bloc" : "#/outils/exercice";
    const ong = (href, ico, txt, actif, pastille) => `<a href="${href}" class="${actif ? "actif" : ""}"><span class="ico">${ico}${pastille ? `<i class="pt-badge">${pastille}</i>` : ""}</span><span>${txt}</span></a>`;
    document.getElementById("ongletsBas").innerHTML =
      ong("#/", ICO.auj, "Aujourd'hui", route === "") +
      ong("#/planning", ICO.planning, "Planning", route.startsWith("planning") || route.startsWith("jour")) +
      ong(lienChrono, ICO.exercice, "Chrono", route.startsWith("outils/exercice") || route.startsWith("outils/bloc") || route.startsWith("outils/examen"), chrono ? "●" : "") +
      ong("#/cartes", ICO.cartes, "Flashcards", route.startsWith("cartes")) +
      ong("#/fiches", ICO.fiches, "Fiches", route.startsWith("fiche")) +
      `<button type="button" id="ouvrirMenu2" class="${document.body.classList.contains("menu-ouvert") ? "actif" : ""}"><span class="ico">${ICO.menu}${rs.niveau === "mal" ? '<i class="pt-badge">!</i>' : ""}</span><span>Menu</span></button>`;
    document.getElementById("ouvrirMenu2").onclick = basculerMenu;
    const t = document.getElementById("titreHaut");
    if (t) {
      const h1 = document.querySelector("#vue h1");
      t.textContent = h1 ? h1.textContent : "Révisions BA1";
    }
  }
  function basculerMenu(force) {
    const ouvrir = typeof force === "boolean" ? force : !document.body.classList.contains("menu-ouvert");
    document.body.classList.toggle("menu-ouvert", ouvrir);
  }

  function lireRoute() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
    const [chemin, q] = h.split("?");
    const params = Object.fromEntries(new URLSearchParams(q || ""));
    return { route: chemin || "", params };
  }

  const EST_FICHE = /^matieres\/[^/]+\/fiches\/[^/]+\.md$/;
  let routeCourante = null;
  function afficher(garderDefilement) {
    const { route, params } = lireRoute();
    if (route.startsWith("pdf/")) { // par-dessus la page ouverte, qui ne change pas
      window.__pdfDepuisApp = routeCourante !== null;
      window.LECTEUR.ouvrir(route.slice(4), parseInt(params.page, 10) || 1, parseInt(params.droite, 10) || 0);
      return;
    }
    if (window.LECTEUR.fermer() && routeCourante === route) garderDefilement = true;
    // Un fichier de cartes s'ouvre toujours comme des flashcards, jamais comme du texte
    if (route.startsWith("doc/") && S.paquets.some((x) => x.chemin === route.slice(4))) { location.replace("#/cartes/p/" + route.slice(4)); return; }
    if (route.startsWith("doc/") && EST_FICHE.test(route.slice(4))) { location.replace("#/fiche/" + route.slice(4)); return; } // une fiche s'ouvre toujours en feuille à trous
    if (routeCourante !== route) plein = false;
    document.body.classList.toggle("cartes-plein", plein);
    const racine = document.getElementById("vue");
    const y = window.scrollY;
    let html;
    try {
      const p = route.split("/");
      if (route === "") html = V.aujourdhui(S);
      else if (p[0] === "planning") html = V.planning(S, params);
      else if (p[0] === "jour") html = V.jour(S, p[1]);
      else if (p[0] === "matiere") html = V.matiere(S, p[1], p[2]);
      else if (p[0] === "fiche") html = V.fiche(S, p.slice(1).join("/"), params.voir === "1");
      else if (p[0] === "fiches") html = p[1] === "m" ? V.dossierFiches(S, p[2]) : V.fiches(S);
      else if (p[0] === "doc") html = V.doc(S, p.slice(1).join("/"));
      else if (p[0] === "progres") html = V.progres(S);
      else if (p[0] === "erreurs") html = V.erreurs(S);
      else if (p[0] === "cartes" && p[1] === "dues") html = sessionCartes(null);
      else if (p[0] === "cartes" && p[1] === "p") html = sessionCartes(p.slice(2).join("/"));
      else if (p[0] === "cartes" && p[1] === "m") html = V.dossierCartes(S, p[2]);
      else if (p[0] === "cartes") html = V.cartes(S);
      else if (p[0] === "methode") html = V.methode(S);
      else if (p[0] === "prompt") html = V.prompt(S);
      else if (p[0] === "journal") html = V.journal(S);
      else if (p[0] === "documents") html = V.documents(S);
      else if (p[0] === "reglages") html = ST.vueReglages(S, params);
      else if (p[0] === "outils" && p[1] === "exercice") html = O.vueExercice(S, params);
      else if (p[0] === "outils" && p[1] === "examen") html = O.vueExamen(S, params);
      else if (p[0] === "outils" && p[1] === "bloc") html = O.vueBloc(S, params);
      else if (p[0] === "outils" && p[1] === "qcm") html = O.vueQcm(S, params);
      else html = UI.vide("Page introuvable.", `<a href="#/">Retour à Aujourd'hui</a>`);
    } catch (e) {
      console.error(e);
      html = `<div class="alerte-boite mal"><strong>Erreur d'affichage.</strong> ${esc(e.message)}. Un fichier .md a peut-être un tableau mal formé : signale-le à Claude.</div>`;
    }
    racine.innerHTML = html;
    nav(route);
    brancher(racine, route);
    if (garderDefilement && routeCourante === route) window.scrollTo(0, y);
    else { window.scrollTo(0, 0); }
    routeCourante = route;
    majBandeau(Date.now());
  }

  function brancher(racine, route) {
    const p = route.split("/");
    if (p[0] === "outils") {
      const r = () => afficher(true);
      if (p[1] === "exercice") O.brancherExercice(S, racine, r);
      if (p[1] === "examen") O.brancherExamen(S, racine, r);
      if (p[1] === "bloc") O.brancherBloc(S, racine, r);
      if (p[1] === "qcm") O.brancherQcm(S, racine, r);
    }
    if (p[0] === "cartes" && (p[1] === "dues" || p[1] === "p")) brancherCartes(racine);
    if (p[0] === "reglages") ST.brancherReglages(racine, () => recharger());
    // Liens relatifs des documents : résolus par rapport au fichier affiché
    // (hors document, par exemple le plan du jour : par rapport à la racine du projet, comme plan.md)
    racine.querySelectorAll("a[data-relatif]").forEach((a) => {
        const docEl = a.closest(".doc[data-chemin]");
        const base = docEl ? docEl.dataset.chemin.split("/").slice(0, -1) : [];
        const [rel, ancre = ""] = a.dataset.relatif.split("#"); // « livret.pdf#page=3 »
        let cible = resoudre(base, rel);
        try { cible = decodeURIComponent(cible); } catch (e) { /* « % » isolé : chemin gardé tel quel */ }
        if (/\.md$/i.test(cible)) a.setAttribute("href", (EST_FICHE.test(cible) ? "#/fiche/" : "#/doc/") + cible);
        else if (/\.pdf$/i.test(cible) && ST.mode === "local") { a.setAttribute("href", "/api/pdf?chemin=" + encodeURIComponent(cible) + (ancre ? "#" + ancre : "")); a.setAttribute("target", "_blank"); }
        else if (/\.pdf$/i.test(cible)) a.setAttribute("href", "#/pdf/" + encodeURIComponent(cible) + "?page=" + ((ancre.match(/^page=(\d+)/) || [])[1] || 1));
        else a.removeAttribute("href");
    });
    if (p[0] === "fiche") { window.FEUILLE.brancher(racine); window.STYLET.fiche(racine, p.slice(1).join("/"));
      const ch = p.slice(1).join("/"), f = racine.querySelector("[data-feuille]");
      racine.querySelectorAll("[data-action=feuille-comparer]").forEach((b) => b.addEventListener("click", () => window.COMPARER.ouvrir(S.docs[ch], ch, f.dataset.matiere)));
    }
    // Copie du prompt (page « Prompt autre LLM »)
    racine.querySelectorAll("[data-action=copier-prompt]").forEach((b) => b.addEventListener("click", async () => {
      const code = racine.querySelector("pre.code code");
      try { await navigator.clipboard.writeText(code.textContent); UI.toast("Prompt copié. Colle-le dans une nouvelle conversation."); }
      catch (e) { // copie refusée : le texte est sélectionné, il reste à toucher « Copier »
        getSelection().selectAllChildren(code); UI.toast("Copie automatique refusée : le texte est sélectionné, copie-le à la main.");
      }
    }));
    // Table des matières
    racine.querySelectorAll("[data-ancre]").forEach((a) => a.addEventListener("click", () => {
      const el = document.getElementById(a.dataset.ancre);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    // Liste de contrôle de session
    racine.querySelectorAll("[data-checklist]").forEach((box) => {
      box.querySelectorAll("input[type=checkbox]").forEach((c) => c.addEventListener("change", () => {
        const fait = [...box.querySelectorAll("input:checked")].map((x) => +x.dataset.i);
        localStorage.setItem(box.dataset.checklist, JSON.stringify(fait));
        c.closest(".check").classList.toggle("fait", c.checked);
      }));
    });
    // Minuteur d'écriture de mémoire (fiche)
    racine.querySelectorAll("[data-action=minuteur]").forEach((b) => b.addEventListener("click", () => {
      const fin = Date.now() + +b.dataset.min * 60000;
      const el = racine.querySelector("#minuteurFiche");
      clearInterval(window.__minFiche);
      window.__minFiche = setInterval(() => {
        const r = fin - Date.now();
        if (!document.body.contains(el)) { clearInterval(window.__minFiche); return; }
        el.textContent = UI.duree(Math.max(0, r));
        if (r <= 0) { clearInterval(window.__minFiche); UI.notifier("Écriture de mémoire", "10 min écoulées : passe à la vérification avec la fiche."); }
      }, 500);
      UI.demanderNotifications();
    }));
    // « Travaillé » : rond d'un exercice (changé sur place, sans recharger la page), + et − d'un chapitre
    racine.querySelectorAll("button.coche").forEach((b) => b.addEventListener("click", async () => {
      const exo = b.dataset.exo, deja = S.journal.filter((s) => s.type === "travail" && s.exo === exo);
      const peindre = (ok) => racine.querySelectorAll("button.coche").forEach((x) => { if (x.dataset.exo === exo) { x.classList.toggle("fait", ok); x.setAttribute("aria-pressed", ok); } });
      if (b.disabled) return;
      b.disabled = true; peindre(!deja.length);
      try {
        if (deja.length) {
          for (const s of deja) if (!(await D.API.supprimer(s.id))) throw new Error("coche pas retirée");
          S.journal = S.journal.filter((s) => !deja.includes(s));
        } else S.journal.push(await D.API.ajouter({ type: "travail", date: D.iso(D.aujourdhui()), matiere: exo.split("|")[0], chapitres: b.dataset.chap.split(",").filter(Boolean), exo }));
      } catch (e) { peindre(deja.length > 0); UI.toast("Pas enregistré : " + e.message); }
      b.disabled = false;
    }));
    racine.querySelectorAll("[data-travail-plus], [data-travail-moins]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        if (b.dataset.travailMoins) await D.API.supprimer(b.dataset.travailMoins);
        else { const [matiere, n] = b.dataset.travailPlus.split("|"); await D.API.ajouter({ type: "travail", date: D.iso(D.aujourdhui()), matiere, chapitres: [n], exo: null }); }
        await recharger();
      } catch (e) { b.disabled = false; UI.toast("Pas enregistré : " + e.message); }
    }));
    // Suppression d'une saisie du journal
    racine.querySelectorAll("[data-supprimer]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Supprimer définitivement cette saisie du journal ?")) return;
      if (await D.API.supprimer(b.dataset.supprimer)) { UI.toast("Saisie supprimée."); await recharger(); }
    }));
  }

  function resoudre(base, rel) {
    if (/^\//.test(rel)) return rel.slice(1);
    const out = base.slice();
    for (const seg of rel.split("/")) {
      if (seg === "..") out.pop();
      else if (seg !== "." && seg !== "") out.push(seg);
    }
    return out.join("/");
  }

  // ---------- Flashcards (20.12, demande de Gaspar : comme Quizlet) ----------
  // Page d'un paquet : la carte en haut (tout le paquet, dans l'ordre ou mélangé), la liste de toutes les cartes en bas.
  // « Flashcards du jour » (page Aujourd'hui) : même carte, mais seulement ce que la répétition espacée prévoit.
  // ← pas su, → su. À la fin du tour, on refait seulement les « pas su », jusqu'à ce qu'il n'y en ait plus.
  // Seul le premier passage change la boîte, et une carte sue avant sa date ne monte pas de boîte (elle serait revue trop tard).
  // Flashcards du jour : carte nouvelle = 2 réussites le premier jour (19.12), la deuxième dans un tour de contrôle à la fin.
  const INTERVALLES = [0, 1, 3, 7, 14, 30]; // jours, par boîte (1 à 5)
  const CLE_SESSION = "session-cartes";
  let session = null, plein = false;
  const cleSession = (chemin) => CLE_SESSION + (chemin ? ":" + chemin : "");
  const estMelange = () => localStorage.getItem("cartesMelange") === "1";
  const melanger = (l) => { for (let i = l.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [l[i], l[k]] = [l[k], l[i]]; } return l; };
  // Mode « Sans tri » (20.12, demande de Gaspar) : ← et → passent à la carte d'avant ou d'après. Rien n'est noté.
  // Seulement dans un paquet : les flashcards du jour se trient toujours (sinon la répétition espacée ne sait rien).
  let defile = null;
  const sansTri = () => !!(session && session.chemin) && localStorage.getItem("cartesSansTri") === "1";
  function defiler() {
    const p = S.paquets.find((x) => x.chemin === session.chemin);
    if (!defile || defile.chemin !== p.chemin || defile.liste.length !== p.cartes.length) defile = { chemin: p.chemin, i: 0, liste: ordonner(p.cartes.slice(), p.chemin) };
    return defile;
  }
  function ordonner(l, chemin) {   // les flashcards du jour sont toujours mélangées, un paquet seulement si Gaspar le demande
    if (!chemin || estMelange()) return melanger(l);
    const rang = {};
    ((S.paquets.find((p) => p.chemin === chemin) || {}).cartes || []).forEach((c, i) => (rang[c.id] = i));
    return l.sort((a, b) => rang[a.id] - rang[b.id]);
  }
  function garderSession() {
    try { if (session.phase === "fin") localStorage.removeItem(cleSession(session.chemin)); else localStorage.setItem(cleSession(session.chemin), JSON.stringify(session)); } catch (e) { /* */ }
  }
  function reprendreSession(chemin, d) {   // application fermée en pleine séance : on reprend à la même carte
    let s = null;
    try { s = JSON.parse(localStorage.getItem(cleSession(chemin)) || "null"); } catch (e) { /* */ }
    if (!s || s.chemin !== chemin || s.jour !== D.iso(d)) return null;
    const textes = {};
    for (const p of S.paquets) for (const c of p.cartes) textes[c.id] = c;
    const aJour = (l) => l.filter((c) => textes[c.id]).map((c) => ({ ...c, ...textes[c.id] }));
    // Flashcards du jour : une carte déjà faite aujourd'hui sur un autre appareil n'est pas redemandée
    const libre = (c) => chemin || c.fait || !S.cartesEtat[c.id] || V.carteDue(S, c.slug, S.cartesEtat[c.id], d);
    const passees = aJour(s.pile.slice(0, s.i));
    s.pile = passees.concat(aJour(s.pile.slice(s.i)).filter(libre)); s.i = passees.length;
    s.pasSues = aJour(s.pasSues); s.aConfirmer = aJour(s.aConfirmer);
    s.phase = s.i < s.pile.length ? "tri" : s.pasSues.length || s.aConfirmer.length ? "bilan" : "fin";
    return s;
  }
  function nouvelleSession(chemin, d) {
    const pile = [];
    if (chemin) {
      for (const p of S.paquets) if (p.chemin === chemin) for (const c of p.cartes) pile.push({ ...c, paquet: p.titre, slug: p.slug, nouvelle: !S.cartesEtat[c.id], reste: 1 });
      ordonner(pile, chemin);
    } else {
      for (const p of S.paquets) if (!V.examenPasse(S, p.slug, d)) for (const c of p.cartes) {
        if (V.carteDue(S, p.slug, S.cartesEtat[c.id], d)) pile.push({ ...c, paquet: p.titre, slug: p.slug, nouvelle: false, reste: 1 });
      }
      // À revoir d'abord, mélangées (entrelacement) ; puis les nouvelles du jour, dans l'ordre du cours (plafond par jour)
      melanger(pile);
      for (const { c, p } of V.nouvellesDuJour(S, d).liste) pile.push({ ...c, paquet: p.titre, slug: p.slug, nouvelle: true, reste: 2 });
    }
    return { chemin, jour: D.iso(d), tour: 1, controle: false, pile, i: 0, pasSues: [], aConfirmer: [], finies: 0, total: pile.length, sues: 0, vues: 0, phase: pile.length ? "tri" : "fin" };
  }
  function sessionCartes(chemin) {
    const d = D.aujourdhui();
    const paquet = chemin && S.paquets.find((p) => p.chemin === chemin);
    if (chemin && !paquet) return UI.vide("Paquet introuvable.", `<a href="#/cartes">Retour aux flashcards</a>`);
    if (!session || session.chemin !== chemin || session.jour !== D.iso(d)) session = reprendreSession(chemin, d) || nouvelleSession(chemin, d);
    const retour = !paquet ? ["#/", "Aujourd'hui"] : V.paquetsDe(S, paquet.slug).length > 1 ? ["#/cartes/m/" + (paquet.slug || "autres"), V.nomDossier(paquet.slug)] : ["#/cartes", "Flashcards"];
    return `<div class="page-cartes"><div class="entete"><div><div class="surtitre"><a href="${esc(retour[0])}">← ${esc(retour[1])}</a></div><h1>${esc(paquet ? paquet.titre : "Flashcards du jour")}</h1></div></div>
      <div id="etude" class="etude">${etudeHTML()}</div>${paquet ? V.listeCartes(S, paquet) : ""}</div>`;
  }
  const IC = {
    avant: svg('<path d="M14.5 5.5 8 12l6.5 6.5"/>'), apres: svg('<path d="M9.5 5.5 16 12l-6.5 6.5"/>'),

    non: svg('<path d="M6 6l12 12M18 6 6 18"/>'), oui: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
    annuler: svg('<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5H15a4.5 4.5 0 0 1 0 9h-3"/>'),
    melanger: svg('<path d="M16 4h4v4M4 20 20 4M20 16v4h-4M14.5 14.5 20 20M4 4l5 5"/>'),
    grand: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), petit: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  };
  function etudeHTML() {
    const n = session, libre = sansTri(), v = libre ? defiler() : null, c = libre ? v.liste[v.i] : n.phase === "tri" ? n.pile[n.i] : null;
    const rond = (a, ico, titre, actif, off) => `<button type="button" class="rond${actif ? " actif" : ""}" data-carte="${a}" title="${titre}" aria-label="${titre}"${off ? " disabled" : ""}>${ico}</button>`;
    let carte;
    if (c) {
      carte = `<div class="fc" data-carte="voir"><div class="fc-int">
        <div class="fc-face"><div class="fc-haut">${n.chemin ? esc(c.rubrique || "") : UI.puce(c.slug)}</div><div class="fc-texte q doc">${MD.rendre(c.q).html}</div></div>
        <div class="fc-face fc-dos"><div class="fc-haut">${c.n ? `<button type="button" class="fc-plus" data-carte="plus">Explication</button>` : ""}</div><div class="fc-texte r doc">${MD.rendre(c.r).html}</div>${c.n ? `<div class="fc-note doc" hidden>${MD.rendre(c.n).html}</div>` : ""}</div>
      </div></div>`;
    } else {
      const k = n.pasSues.length, fin = n.phase === "fin";
      const t = fin ? (n.vues ? "Tout est su !" : "Rien à revoir aujourd'hui.") : k ? `Encore ${k} carte${k > 1 ? "s" : ""} à apprendre` : "Dernier tour";
      const s = fin ? (n.vues ? `${n.total} carte${n.total > 1 ? "s" : ""}, ${n.tour} tour${n.tour > 1 ? "s" : ""}.` : "") : k ? "Le tour suivant reprend seulement celles-là." : "Les cartes nouvelles, à réussir une deuxième fois.";
      const b = fin ? (n.chemin ? ["refaire", "Recommencer"] : null) : ["suite", "Continuer"];
      carte = `<div class="fc fc-bilan"><div class="fc-titre">${t}</div><p class="muet">${s}</p>${b ? `<button type="button" class="btn prim grand" data-carte="${b[0]}">${b[1]} <span class="kbd">Entrée</span></button>` : `<a class="btn" href="#/">Retour</a>`}</div>`;
    }
    const modes = n.chemin ? `<div class="fc-modes"><div class="segment">${[["sanstri", "Sans tri", libre], ["tri", "Tri", !libre]].map(([a, t, on]) => `<button type="button" class="${on ? "actif" : ""}" aria-pressed="${on}" data-carte="${a}">${t}</button>`).join("")}</div></div>` : "";
    const aide = (g, d) => `<div class="fc-aide"><span class="kbd">Espace</span> retourner <span class="kbd">←</span> ${g} <span class="kbd">→</span> ${d}</div>`;
    const droite = (debut, rien) => `<div class="fc-droite">${debut}${n.chemin ? `<button type="button" class="fc-plus" data-carte="zero" title="${libre ? "Revenir à la première carte" : "Remettre toutes les cartes"}"${rien ? " disabled" : ""}>Reset</button>` + rond("melanger", IC.melanger, "Mélanger", estMelange()) : ""}${rond("plein", plein ? IC.petit : IC.grand, plein ? "Réduire" : "Agrandir")}</div>`;
    if (libre) {
      const N = v.liste.length;
      return `${modes}${carte}${aide("précédente", "suivante")}
        <div class="fc-barre"><div class="fc-gauche"></div><div class="fc-centre"><button type="button" class="fc-tri" data-carte="avant" aria-label="Carte précédente"${v.i ? "" : " disabled"}>${IC.avant}</button>
          <div class="fc-compte tnum">${v.i + 1} / ${N}</div><button type="button" class="fc-tri" data-carte="apres" aria-label="Carte suivante"${v.i < N - 1 ? "" : " disabled"}>${IC.apres}</button></div>${droite("", !v.i)}</div>`;
    }
    const nb = n.pile.length, fait = n.phase === "tri" ? n.i : nb;
    return `${modes}${carte}
      ${aide("pas su", "su")}
      <div class="fc-barre"><div class="fc-gauche">${c && c.nouvelle && !c.fait ? `<button type="button" class="fc-deja" data-carte="deja" title="Exacte et sans hésiter : elle revient dans 10 jours">Déjà par cœur</button>` : n.tour > 1 ? `<span class="petit muet">Tour ${n.tour}</span>` : ""}</div>
        <div class="fc-centre"><button type="button" class="fc-tri mal" data-carte="non" aria-label="Pas su"${c ? "" : " disabled"}>${IC.non}<span>${n.pasSues.length}</span></button>
          <div class="fc-compte tnum">${nb ? Math.min(fait + 1, nb) : 0} / ${nb}</div>
          <button type="button" class="fc-tri ok" data-carte="oui" aria-label="Su"${c ? "" : " disabled"}><span>${n.finies + n.aConfirmer.length}</span>${IC.oui}</button></div>
        ${droite(rond("annuler", IC.annuler, "Annuler le dernier tri", false, n.phase === "fin" || !n.i), !n.vues && !n.i && n.tour === 1)}</div>`;
  }
  function brancherCartes(racine) {
    const el = racine.querySelector("#etude");
    if (!el) return;
    el.addEventListener("click", (ev) => { const b = ev.target.closest("[data-carte]"); if (b && !b.disabled) repondreCarte(b.dataset.carte); });
    // Doigt (iPad, téléphone) : glisser à gauche = pas su, à droite = su
    let x0 = null, y0 = 0;
    el.addEventListener("touchstart", (ev) => {
      const f = ev.target.closest(".katex-display"), t = ev.touches[0];
      x0 = ev.touches.length === 1 && ev.target.closest(".fc[data-carte]") && !(f && f.scrollWidth > f.clientWidth + 2) ? t.clientX : null; y0 = t.clientY;
    }, { passive: true });
    el.addEventListener("touchend", (ev) => {
      if (x0 === null) return;
      const t = ev.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) { ev.preventDefault(); repondreCarte(sansTri() ? (dx > 0 ? "avant" : "apres") : dx > 0 ? "oui" : "non"); }
    });
  }
  function majEtude() { const el = document.getElementById("etude"); if (el) el.innerHTML = etudeHTML(); }
  async function repondreCarte(a) {
    const n = session, d = D.aujourdhui();
    if (!n) return;
    if (a === "voir") { const f = document.querySelector("#etude .fc[data-carte]"); if (f) f.classList.toggle("tournee"); return; }
    if (a === "plus") { const x = document.querySelector("#etude .fc-note"); if (x) x.hidden = !x.hidden; return; }
    if (a === "plein") { plein = !plein; document.body.classList.toggle("cartes-plein", plein); majEtude(); return; }
    if (a === "sanstri" || a === "tri") { localStorage.setItem("cartesSansTri", a === "sanstri" ? "1" : "0"); majEtude(); return; }
    if (a === "avant" || a === "apres") {
      if (!sansTri()) return;
      const v = defiler(), i = v.i + (a === "apres" ? 1 : -1);
      if (i >= 0 && i < v.liste.length) { v.i = i; majEtude(); }
      return;
    }
    if (a === "zero") {   // toutes les cartes reviennent dans la pile ; les dates de révision déjà notées ne changent pas
      if (sansTri()) { defiler().i = 0; majEtude(); return; }
      session = nouvelleSession(n.chemin, d); garderSession(); afficher(true);
      UI.toast(`Les ${session.total} cartes sont de retour.`); return;
    }
    if (a === "melanger") {
      localStorage.setItem("cartesMelange", estMelange() ? "0" : "1");
      defile = null;
      n.pile = n.pile.slice(0, n.i).concat(ordonner(n.pile.slice(n.i), n.chemin));
      UI.toast(estMelange() ? "Cartes mélangées." : "Cartes dans l'ordre.");
      garderSession(); majEtude(); return;
    }
    if (a === "refaire") { if (n.phase === "fin") { session = nouvelleSession(n.chemin, d); afficher(true); } return; }
    if (a === "annuler") {
      if (n.phase === "fin" || !n.i) return;
      const c = n.pile[--n.i], sans = (l) => l.filter((x) => x.id !== c.id);
      if (c.verdict === "non") n.pasSues = sans(n.pasSues);
      else { if (c.verdict === "confirmer") n.aConfirmer = sans(n.aConfirmer); else n.finies--; n.sues--; }
      c.reste = c.resteAvant; n.vues--; n.phase = "tri";
      if (c.premier) c.fait = false;   // la nouvelle réponse repartira de l'état d'avant (c.avant)
      garderSession(); majEtude(); return;
    }
    if (a === "suite") {
      if (n.phase !== "bilan") return;
      n.controle = !n.pasSues.length;
      n.pile = ordonner(n.controle ? n.aConfirmer : n.pasSues, n.chemin);
      if (n.controle) n.aConfirmer = []; else n.pasSues = [];
      n.tour++; n.i = 0; n.phase = "tri";
      garderSession(); majEtude(); return;
    }
    if (sansTri() || n.phase !== "tri" || !["oui", "non", "deja"].includes(a)) return;
    const c = n.pile[n.i], premier = !c.fait, deja = a === "deja" && c.nouvelle && premier, su = a !== "non";
    if (premier && c.avant === undefined) c.avant = S.cartesEtat[c.id] ? { ...S.cartesEtat[c.id] } : null;
    c.fait = true; c.premier = premier; c.resteAvant = c.reste;
    if (su) { c.reste = deja ? 0 : c.reste - 1; n.sues++; if (c.reste > 0) { c.verdict = "confirmer"; n.aConfirmer.push(c); } else { c.verdict = "fini"; n.finies++; } }
    else { c.verdict = "non"; n.pasSues.push(c); }
    n.vues++; n.i++;
    if (n.i >= n.pile.length) n.phase = n.pasSues.length || n.aConfirmer.length ? "bilan" : "fin";
    if (premier) {
      const e = c.avant ? { ...c.avant } : { boite: 0, vues: 0, ratees: 0, premiere: D.iso(d) };
      const due = !c.avant || V.carteDue(S, c.slug, c.avant, d);
      e.vues = (e.vues || 0) + 1;
      if (!su) {
        if (!(e.derniere === D.iso(d) && e.boite === 1)) e.ratees = (e.ratees || 0) + 1;   // un échec compté par jour
        e.boite = 1; e.prochaine = D.iso(D.ajouterJours(d, 1));
      } else if (due) {
        e.boite = deja ? 3 : Math.min(5, (e.boite || 0) + 1);
        e.prochaine = D.iso(D.ajouterJours(d, deja ? 10 : INTERVALLES[e.boite]));
      }
      e.derniere = D.iso(d);
      e.maj = Date.now();
      S.cartesEtat[c.id] = e;
    }
    garderSession();
    if (n.phase === "tri") majEtude(); else afficher(true);   // fin du tour : la liste du bas se met à jour aussi
    if (premier) try { await D.API.ecrireCartesEtat(S.cartesEtat); } catch (err) { UI.toast("Erreur d'enregistrement des cartes."); }
    if (n.phase === "fin") {
      try { await D.API.ajouter({ type: "carte-session", date: D.iso(d), matiere: n.chemin ? (S.paquets.find((p) => p.chemin === n.chemin) || {}).slug : null, paquet: n.chemin || "toutes", vues: n.vues, sues: n.sues, cartes: n.total, tours: n.tour }); S.journal = await D.API.journal(); } catch (err) { /* ignoré */ }
    }
  }
  document.addEventListener("keydown", (ev) => {
    if (!/^#\/cartes\/(dues|p\/)/.test(location.hash) || /input|textarea|select/i.test(ev.target.tagName)) return;
    if (!session || ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (ev.key === "Escape") { if (plein) repondreCarte("plein"); return; }
    // Carte sortie de l'écran (on lit la liste en bas) : les touches ne trient rien
    const fc = document.querySelector("#etude .fc");
    if (!fc || fc.getBoundingClientRect().bottom < 60) return;
    const a = sansTri() ? { " ": "voir", ArrowLeft: "avant", ArrowRight: "apres" }[ev.key] : session.phase === "tri" ? { " ": "voir", ArrowLeft: "non", ArrowRight: "oui", 1: "non", 2: "oui", 3: "deja" }[ev.key]
      : ev.key === "Enter" ? (session.phase === "bilan" ? "suite" : session.chemin ? "refaire" : null) : null;
    if (a === "deja") { const c = session.pile[session.i]; if (!c.nouvelle || c.fait) return; }
    if (a) { ev.preventDefault(); repondreCarte(a); }
  });

  // ---------- Bandeau du chrono en cours ----------
  // Chrono exercice en cours : panneau flottant repliable, sur toutes les pages (PDF compris), sauf la page du chrono.
  // Examen blanc et bloc : pastille qui mène à leur page. Position et repli gardés sur l'appareil.
  const etatPanneau = () => O.lire("panneauChrono") || { replie: false, haut: false };
  function majBandeau(now) {
    const el = document.getElementById("bandeauChrono");
    const pc = O.panneauExercice(now);
    const b = pc ? null : O.bandeau(now);
    const lien = pc ? "#/outils/exercice" : b && b.lien;
    const surPdf = document.body.classList.contains("pdf-ouvert");
    if (!pc && (!b || b.bloc) && surPdf) { // aucun chrono : sur un PDF d'exercices, bouton pour en lancer un (retour au PDF ensuite)
      el.hidden = false; el.classList.remove("alerte", "panneau-chrono", "en-haut");
      if (el.dataset.cle !== "lancer") { el.dataset.cle = "lancer"; el.innerHTML = `<span>⏱ Lancer le chrono</span><i></i>`; }
      el.querySelector("i").textContent = b ? "Bloc " + b.temps + (b.pause ? " (pause)" : "") : ""; // le bloc continue pendant l'exercice
      return;
    }
    if ((!pc && !b) || location.hash.startsWith(lien) && !surPdf) { el.hidden = true; el.dataset.cle = ""; return; }
    el.hidden = false;
    const ep = etatPanneau(), ouvert = pc && !ep.replie;
    el.classList.toggle("alerte", !!(pc || b).alerte && !ouvert);
    el.classList.toggle("panneau-chrono", !!ouvert);
    el.classList.toggle("en-haut", !!(pc && ep.haut));
    const cle = ouvert ? "p" + pc.cle : "b" + (pc || b).texte + (pc ? "▴" : "");
    if (el.dataset.cle !== cle) {
      el.dataset.cle = cle;
      el.innerHTML = ouvert ? pc.html : `<span>${esc((pc || b).texte)}</span><b data-live="${pc ? "exTotal" : ""}">${esc((pc || b).temps)}</b>${pc ? "<i>▴</i>" : ""}`;
    } else if (ouvert) O.majLive(el, now);
    else el.querySelector("b").textContent = (pc || b).temps;
  }
  function brancherBandeau() {
    const el = document.getElementById("bandeauChrono");
    el.addEventListener("click", (ev) => {
      const pc = O.panneauExercice(Date.now()), ep = etatPanneau();
      const x = ev.target.closest("[data-pc], [data-ex]");
      if (!pc) {
        const b = O.bandeau(Date.now());
        const l = document.querySelector(".lecteur");
        if (b && !(b.bloc && l && document.body.classList.contains("pdf-ouvert"))) { location.hash = b.lien; return; }
        if (!l) return;
        const ch = l.dataset.chemin, page = parseInt((l.querySelector(".lect-page").textContent.match(/^\d+/) || [1])[0], 10) || 1;
        // Gaspar, 21.12 : démarre tout de suite, on reste sur le PDF
        O.demarrerExercice(ch.split("/")[1] || "", ch.split("/").pop().replace(/\.pdf$/i, "") + ", p. " + page);
        el.dataset.cle = "";
        majBandeau(Date.now());
        return;
      }
      if (ep.replie) { O.ecrire("panneauChrono", { ...ep, replie: false }); }
      else if (!x) return;
      else if (x.dataset.pc === "replier") O.ecrire("panneauChrono", { ...ep, replie: true });
      else if (x.dataset.pc === "haut") O.ecrire("panneauChrono", { ...ep, haut: !ep.haut });
      else if (x.dataset.pc === "ouvrir") { location.hash = "#/outils/exercice"; return; }
      else O.actionExercice(x.dataset.ex);
      el.dataset.cle = "";
      majBandeau(Date.now());
      if (location.hash.startsWith("#/outils/exercice")) afficher(true);
    });
  }

  async function recharger() {
    try { await charger(true); serveurOk = true; } catch (e) { serveurOk = false; }
    etatServeur();
    afficher(true);
  }
  function etatServeur() {
    let texte, niveau;
    if (ST.mode === "local") {
      niveau = serveurOk ? "ok" : "mal";
      texte = serveurOk ? `Fichiers lus en direct · ${new Date().toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" })}` : "Serveur arrêté : relance « Lancer la plateforme.bat ».";
    } else ({ texte, niveau } = ST.resume());
    for (const id of ["etatServeur", "etatHaut"]) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.className = (id === "etatServeur" ? "etat" : "etat-haut") + " " + niveau + (ST.etat().enCours ? " tourne" : "");
      el.title = texte;
      if (id === "etatServeur") el.textContent = texte;
      else el.innerHTML = `<i></i><span>${esc(ST.etat().horsLigne ? "Hors ligne" : ST.etat().enAttente ? ST.etat().attente + " en attente" : niveau === "mal" ? "Erreur" : "À jour")}</span>`;
    }
  }

  // Surveillance des fichiers : si Claude modifie un .md, la page se met à jour (sauf sur un outil en cours de saisie).
  async function surveiller() {
    if (ST.mode === "github") {
      etatServeur();
      if (ST.version === S.version) return;
      const { route } = lireRoute();
      const sig = S.signature, nJ = S.journal.length;
      await charger(true);
      const actifEl = document.activeElement;
      const saisie = actifEl && /input|textarea|select/i.test(actifEl.tagName);
      if (!route.startsWith("outils") && !/^cartes\/(dues|p\/)/.test(route) && !saisie) {
        afficher(true);
        if (sig !== S.signature) UI.toast("Fichiers mis à jour.");
      } else nav(route);
      return;
    }
    try {
      const f = await D.API.fichiers();
      serveurOk = true;
      const sig = f.map((x) => x.chemin + ":" + x.modifie).join("|");
      if (sig !== S.signature) {
        const { route } = lireRoute();
        await charger(true);
        if (!route.startsWith("outils") && !/^cartes\/(dues|p\/)/.test(route)) { afficher(true); UI.toast("Fichiers mis à jour."); }
      }
    } catch (e) { serveurOk = false; }
    etatServeur();
  }

  // ---------- Date simulée ----------
  function initDate() {
    const inp = document.getElementById("dateSim");
    const lab = inp.closest(".date-sim");
    const sim = localStorage.getItem("dateSimulee");
    inp.value = sim || "";
    lab.classList.toggle("simulee", !!sim);
    inp.addEventListener("change", () => {
      if (inp.value) localStorage.setItem("dateSimulee", inp.value); else localStorage.removeItem("dateSimulee");
      lab.classList.toggle("simulee", !!inp.value);
      session = null;
      afficher();
      UI.toast(inp.value ? "Aperçu à une autre date (les saisies gardent cette date)." : "Retour à la vraie date.");
    });
  }

  // Garde l'écran allumé pendant un chrono (iPad, téléphone).
  let verrouEcran = null;
  async function majVerrouEcran() {
    const actif = ["chronoExercice", "chronoExamen"].some((k) => { const s = O.lire(k); return s && !s.fin; });
    try {
      if (actif && !verrouEcran && "wakeLock" in navigator && document.visibilityState === "visible") {
        verrouEcran = await navigator.wakeLock.request("screen");
        verrouEcran.addEventListener("release", () => { verrouEcran = null; });
      } else if (!actif && verrouEcran) { await verrouEcran.release(); verrouEcran = null; }
    } catch (e) { verrouEcran = null; }
  }

  async function demarrer() {
    initDate();
    document.getElementById("voileMenu").addEventListener("click", () => basculerMenu(false));
    document.getElementById("ouvrirMenu").addEventListener("click", () => basculerMenu());
    window.addEventListener("hashchange", () => basculerMenu(false));
    if (ST.mode === "github") {
      await ST.init();
      const vue = document.getElementById("vue");
      if (!ST.configure() || !location.hash) { if (!ST.configure()) location.hash = "#/reglages"; }
      if (ST.configure() && !ST.etat().aDesDonnees) {
        vue.innerHTML = `<div class="carte"><strong>Premier téléchargement des fichiers…</strong><p class="muet petit">Quelques secondes avec du réseau. Ensuite, tout marche hors ligne.</p></div>`;
        try { await ST.synchroniser({ force: true, lancer: true }); } catch (e) {
          vue.innerHTML = `<div class="alerte-boite mal"><strong>Téléchargement impossible.</strong> ${esc(e.message)}. <a href="#/reglages">Vérifie les réglages</a>.</div>`;
        }
      } else if (ST.configure()) ST.synchroniser();
      ST.surChangement(() => etatServeur());
    }
    try { await charger(); } catch (e) {
      document.getElementById("vue").innerHTML = `<div class="alerte-boite mal"><strong>Impossible de lire les fichiers.</strong> Lance la plateforme avec « Lancer la plateforme.bat » à la racine du projet (ou <code>python plateforme/serveur.py</code>), puis recharge cette page.</div>`;
      serveurOk = false; etatServeur();
      return;
    }
    etatServeur();
    afficher();
    window.addEventListener("hashchange", () => afficher());
    brancherBandeau();
    setInterval(() => {
      const now = Date.now();
      const r = O.tic(now);
      if (r.examenFini && location.hash.startsWith("#/outils/examen")) afficher(true);
      O.majLive(document.getElementById("vue"), now);
      majBandeau(now);
    }, 1000);
    setInterval(surveiller, ST.mode === "local" ? 8000 : 2000);
    setInterval(majVerrouEcran, 5000);
    document.addEventListener("visibilitychange", () => { verrouEcran = null; majVerrouEcran(); });
    // Redessine les outils toutes les 15 s (changements d'état : seuils, phases)
    setInterval(() => {
      const { route } = lireRoute();
      const actifEl = document.activeElement;
      const saisie = actifEl && /input|textarea|select/i.test(actifEl.tagName);
      const cle = { "outils/exercice": "chronoExercice", "outils/examen": "chronoExamen" }[route];
      const st = cle && O.lire(cle);
      // Seulement l'outil affiché, seulement s'il tourne, jamais sur un formulaire de résultat.
      if (st && !st.fin && !saisie) afficher(true);
    }, 15000);
  }

  window.APP = { recharger, S };
  demarrer();
})();
