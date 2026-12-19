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
    journal: svg('<path d="M5 6h14M5 12h14M5 18h9"/>'),
    exercice: svg('<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5l2.5 1.5M10 3h4M19 6l1.5-1.5"/>'),
    examen: svg('<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9"/>'),
    bloc: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>'),
    journee: svg('<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>'),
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
    const dus = V.elementsDus(S, d);
    const cd = V.cartesDues(S, d);
    const errOuv = S.erreurs.filter((e) => e.ouverte).length;
    const lien = (href, ico, txt, compte, actif, chaud) => `<a href="${href}" class="${actif ? "actif" : ""}"><span class="ico">${ico}</span>${txt}${compte !== undefined && compte !== "" ? `<span class="compte ${chaud ? "chaud" : ""}">${compte}</span>` : ""}</a>`;
    let h = "";
    h += lien("#/", ICO.auj, "Aujourd'hui", dus.length || "", route === "" , dus.length > 0);
    h += lien("#/planning", ICO.planning, "Planning", "", route.startsWith("planning") || route.startsWith("jour"));
    h += `<div class="groupe">Matières</div>`;
    for (const m of D.MATIERES) {
      const ex = S.plan.examens.find((e) => e.slug === m.slug);
      const n = ex ? D.ecartJours(d, ex.date) : null;
      h += `<a href="#/matiere/${m.slug}" class="${route.startsWith("matiere/" + m.slug) || route.startsWith("fiche/matieres/" + m.slug) ? "actif" : ""}"><span class="pastille" style="background:${m.couleur}"></span>${esc(m.court)}<span class="compte">${n === null ? "" : n > 0 ? "J−" + n : n === 0 ? "auj." : "✓"}</span></a>`;
    }
    h += `<div class="groupe">Suivi</div>`;
    h += lien("#/progres", ICO.progres, "Progrès", "", route.startsWith("progres"));
    h += lien("#/erreurs", ICO.erreurs, "Carnet d'erreurs", errOuv || "", route.startsWith("erreurs"), errOuv > 0);
    h += lien("#/cartes", ICO.cartes, "Cartes Q-R", cd.dues || "", route.startsWith("cartes"), cd.dues > 0);
    h += lien("#/journal", ICO.journal, "Journal", S.journal.length || "", route.startsWith("journal"));
    h += `<div class="groupe">Outils</div>`;
    h += lien("#/outils/exercice", ICO.exercice, "Chrono exercice", O.lire("chronoExercice") ? "●" : "", route.startsWith("outils/exercice"), true);
    h += lien("#/outils/examen", ICO.examen, "Examen blanc", O.lire("chronoExamen") ? "●" : "", route.startsWith("outils/examen"), true);
    h += lien("#/outils/bloc", ICO.bloc, "Chrono de bloc", O.lire("chronoBloc") ? "●" : "", route.startsWith("outils/bloc"), true);
    h += lien("#/outils/journee", ICO.journee, "Fin de journée", "", route.startsWith("outils/journee"));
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
      ong("#/", ICO.auj, "Aujourd'hui", route === "", dus.length || "") +
      ong("#/planning", ICO.planning, "Planning", route.startsWith("planning") || route.startsWith("jour")) +
      ong(lienChrono, ICO.exercice, "Chrono", route.startsWith("outils/exercice") || route.startsWith("outils/examen") || route.startsWith("outils/bloc"), chrono ? "●" : "") +
      ong("#/cartes", ICO.cartes, "Cartes", route.startsWith("cartes"), cd.dues || "") +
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

  let routeCourante = null;
  function afficher(garderDefilement) {
    const { route, params } = lireRoute();
    if (route.startsWith("pdf/")) { // par-dessus la page ouverte, qui ne change pas
      window.__pdfDepuisApp = routeCourante !== null;
      window.LECTEUR.ouvrir(route.slice(4), parseInt(params.page, 10) || 1);
      return;
    }
    if (window.LECTEUR.fermer() && routeCourante === route) garderDefilement = true;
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
      else if (p[0] === "doc") html = V.doc(S, p.slice(1).join("/"));
      else if (p[0] === "progres") html = V.progres(S);
      else if (p[0] === "erreurs") html = V.erreurs(S);
      else if (p[0] === "cartes" && p[1] === "dues") html = sessionCartes(null);
      else if (p[0] === "cartes" && p[1] === "p") html = sessionCartes(p.slice(2).join("/"));
      else if (p[0] === "cartes") html = V.cartes(S);
      else if (p[0] === "methode") html = V.methode(S);
      else if (p[0] === "prompt") html = V.prompt(S);
      else if (p[0] === "journal") html = V.journal(S);
      else if (p[0] === "documents") html = V.documents(S);
      else if (p[0] === "reglages") html = ST.vueReglages(S, params);
      else if (p[0] === "outils" && p[1] === "exercice") html = O.vueExercice(S, params);
      else if (p[0] === "outils" && p[1] === "examen") html = O.vueExamen(S, params);
      else if (p[0] === "outils" && p[1] === "bloc") html = O.vueBloc(S, params);
      else if (p[0] === "outils" && p[1] === "journee") html = O.vueJournee(S, params);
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
      if (p[1] === "journee") O.brancherJournee(S, racine, r);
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
        if (/\.md$/i.test(cible)) a.setAttribute("href", "#/doc/" + cible);
        else if (/\.pdf$/i.test(cible) && ST.mode === "local") { a.setAttribute("href", "/api/pdf?chemin=" + encodeURIComponent(cible) + (ancre ? "#" + ancre : "")); a.setAttribute("target", "_blank"); }
        else if (/\.pdf$/i.test(cible)) a.setAttribute("href", "#/pdf/" + encodeURIComponent(cible) + "?page=" + ((ancre.match(/^page=(\d+)/) || [])[1] || 1));
        else a.removeAttribute("href");
    });
    if (p[0] === "fiche") window.FEUILLE.brancher(racine);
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

  // ---------- Session de cartes ----------
  const INTERVALLES = [0, 1, 3, 7, 14, 30]; // jours, par boîte (1 à 5)
  let session = null;
  function sessionCartes(chemin) {
    const d = D.aujourdhui();
    if (!session || session.chemin !== chemin || session.jour !== D.iso(d)) {
      const paquets = chemin ? S.paquets.filter((p) => p.chemin === chemin) : S.paquets;
      const pile = [];
      for (const p of paquets) if (!V.examenPasse(S, p.slug, d)) for (const c of p.cartes) {
        const e = S.cartesEtat[c.id];
        if (V.carteDue(S, p.slug, e, d)) pile.push({ ...c, paquet: p.titre, slug: p.slug, nouvelle: false });
      }
      // Dues d'abord, mélangées (entrelacement) ; puis les nouvelles du jour, dans l'ordre du cours (plafond par jour)
      pile.sort(() => Math.random() - 0.5);
      for (const { c, p } of V.nouvellesDuJour(S, d, chemin).liste) pile.push({ ...c, paquet: p.titre, slug: p.slug, nouvelle: true });
      session = { chemin, jour: D.iso(d), pile, i: 0, vu: false, sues: 0, vues: 0 };
    }
    const titre = chemin ? (S.paquets.find((p) => p.chemin === chemin) || {}).titre || chemin : "Toutes les cartes dues";
    let h = `<div class="entete"><div><div class="surtitre"><a href="#/cartes">← Cartes</a></div><h1>${esc(titre)}</h1><div class="sous">${session.pile.length} carte(s) dans cette session · réponds avant de retourner.</div></div></div>`;
    if (session.i >= session.pile.length) {
      h += `<div class="carte flash"><div class="q">${session.pile.length ? "Session terminée." : "Rien à revoir pour l'instant."}</div>${session.vues ? `<p class="muet">${session.sues} sue(s) sur ${session.vues}.</p>` : ""}<div class="ligne" style="justify-content:center;margin-top:14px"><a class="btn" href="#/cartes">Retour aux paquets</a></div></div>`;
      return h;
    }
    const c = session.pile[session.i];
    const e = S.cartesEtat[c.id];
    h += `<div class="ligne espace petit muet" style="margin-bottom:8px"><span>${UI.puce(c.slug)} ${esc(c.paquet)}${c.rubrique ? " · " + esc(c.rubrique) : ""}</span><span>${session.i + 1} / ${session.pile.length} · ${c.reprise ? "à reprendre" : c.nouvelle ? "nouvelle" : "boîte " + e.boite}</span></div>
      <div class="carte flash" ${session.vu ? "" : 'data-carte="voir"'}><div class="q doc">${MD.rendre(c.q).html}</div>
      ${session.vu ? `<div class="r doc">${MD.rendre(c.r).html}</div>${c.n ? `<div class="n-carte doc"><span>Pour comprendre · pas à apprendre</span>${MD.rendre(c.n).html}</div>` : ""}` : ""}</div>
      <div class="ligne" style="justify-content:center;margin-top:14px">${session.vu
        ? `<button class="btn rouge grand" data-carte="non">Pas su <span class="kbd">1</span></button><button class="btn vert grand" data-carte="oui">Su <span class="kbd">2</span></button>${c.nouvelle && !c.reprise ? `<button class="btn grand" data-carte="deja">Déjà par cœur <span class="kbd">3</span></button>` : ""}`
        : `<button class="btn prim grand" data-carte="voir">Montrer la réponse <span class="kbd">Espace</span></button>`}</div>
      <p class="petit muet" style="text-align:center">« Su » seulement si ta réponse est exacte : un signe, une borne ou une hypothèse en moins, c'est « pas su ».${c.nouvelle && !c.reprise ? " « Déjà par cœur » : exacte et sans hésiter, elle revient dans 10 jours." : ""} La partie « pour comprendre » ne compte pas.</p>`;
    return h;
  }
  function brancherCartes(racine) {
    racine.querySelectorAll("[data-carte]").forEach((b) => b.addEventListener("click", () => repondreCarte(b.dataset.carte)));
  }
  async function repondreCarte(a) {
    if (!session || session.i >= session.pile.length) return;
    const c = session.pile[session.i];
    if (a === "voir") { session.vu = true; afficher(true); return; }
    if (!session.vu) return;   // double appui
    const d = D.aujourdhui();
    // Réapprentissage : une carte ratée revient ~4 cartes plus loin dans la même séance, jusqu'à être sue
    // (par cœur : Rawson & Dunlosky, « successive relearning »). Le passage repris ne change pas la boîte.
    if (c.reprise) {
      const reste = a === "oui" ? (c.reste || 1) - 1 : c.reste || 1;
      if (a === "oui") session.sues++;
      if (reste > 0) session.pile.splice(Math.min(session.pile.length, session.i + 5), 0, { ...c, reste });
      session.vues++; session.i++; session.vu = false; await finSession(d); afficher(true); return;
    }
    // Carte nouvelle : 2 réussites le premier jour, séparées par d'autres cartes (19.12). Carte déjà vue et ratée : 1 réussite.
    const deja = a === "deja" && c.nouvelle;
    const aReussir = deja ? 0 : c.nouvelle ? (a === "oui" ? 1 : 2) : a === "oui" ? 0 : 1;
    if (aReussir) session.pile.splice(Math.min(session.pile.length, session.i + 5), 0, { ...c, reprise: true, reste: aReussir });
    const e = S.cartesEtat[c.id] || { boite: 0, vues: 0, ratees: 0, premiere: D.iso(d) };
    e.vues = (e.vues || 0) + 1;
    if (deja) { e.boite = 3; session.sues++; }
    else if (a === "oui") { e.boite = Math.min(5, (e.boite || 0) + 1); session.sues++; }
    else { e.boite = 1; e.ratees = (e.ratees || 0) + 1; }
    e.prochaine = D.iso(D.ajouterJours(d, deja ? 10 : a === "oui" ? INTERVALLES[e.boite] : 1));
    e.derniere = D.iso(d);
    e.maj = Date.now();
    S.cartesEtat[c.id] = e;
    session.vues++;
    session.i++;
    session.vu = false;
    try { await D.API.ecrireCartesEtat(S.cartesEtat); } catch (err) { UI.toast("Erreur d'enregistrement des cartes."); }
    await finSession(d);
    afficher(true);
  }
  async function finSession(d) {   // aussi quand la dernière carte est une reprise
    if (session.i >= session.pile.length && session.vues) {
      try { await D.API.ajouter({ type: "carte-session", date: D.iso(d), matiere: session.chemin ? (S.paquets.find((p) => p.chemin === session.chemin) || {}).slug : null, paquet: session.chemin || "toutes", vues: session.vues, sues: session.sues }); S.journal = await D.API.journal(); } catch (err) { /* ignoré */ }
    }
  }
  document.addEventListener("keydown", (ev) => {
    if (!/^#\/cartes\/(dues|p\/)/.test(location.hash) || /input|textarea|select/i.test(ev.target.tagName)) return;
    if (!session) return;
    if (ev.code === "Space" && !session.vu) { ev.preventDefault(); repondreCarte("voir"); }
    else if (session.vu && ev.key === "1") repondreCarte("non");
    else if (session.vu && ev.key === "2") repondreCarte("oui");
    else if (session.vu && ev.key === "3" && session.pile[session.i] && session.pile[session.i].nouvelle && !session.pile[session.i].reprise) repondreCarte("deja");
  });

  // ---------- Bandeau du chrono en cours ----------
  function majBandeau(now) {
    const b = O.bandeau(now);
    const el = document.getElementById("bandeauChrono");
    const surOutil = b && location.hash.startsWith(b.lien);
    if (!b || surOutil) { el.hidden = true; return; }
    el.hidden = false;
    el.classList.toggle("alerte", !!b.alerte);
    el.innerHTML = `<span>${esc(b.texte)}</span><b>${esc(b.temps)}</b>`;
    el.onclick = () => (location.hash = b.lien);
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
      if (!route.startsWith("outils") && !route.startsWith("cartes/") && !saisie) {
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
        if (!route.startsWith("outils") && !route.startsWith("cartes/")) { afficher(true); UI.toast("Fichiers mis à jour."); }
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
    const actif = ["chronoExercice", "chronoExamen", "chronoBloc"].some((k) => { const s = O.lire(k); return s && !s.fin; });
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
      const cle = { "outils/exercice": "chronoExercice", "outils/examen": "chronoExamen", "outils/bloc": "chronoBloc" }[route];
      const st = cle && O.lire(cle);
      // Seulement l'outil affiché, seulement s'il tourne, jamais sur un formulaire de résultat.
      if (st && !st.fin && !saisie) afficher(true);
    }, 15000);
  }

  window.APP = { recharger, S };
  demarrer();
})();
