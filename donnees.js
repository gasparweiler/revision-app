/* Données : accès au serveur, dates, et lecture des fichiers Markdown du projet.
   Les fichiers .md restent la seule source de vérité : rien n'est recopié ici. */
(function () {
  "use strict";
  const { cellules, brut } = window.MD;

  // ---------- Matières (couleurs et mots-clés de détection uniquement) ----------
  const MATIERES = [
    { slug: "analyse", nom: "Analyse I", court: "Analyse", code: "MATH-101(en)", couleur: "var(--c-analyse)", cles: [/analyse/i] },
    { slug: "construction-meca", nom: "Construction mécanique I", court: "Constr. méca", code: "ME-101", couleur: "var(--c-construction)", cles: [/construction/i] },
    { slug: "physique", nom: "Physique générale : mécanique", court: "Physique", code: "PHYS-101(d)", couleur: "var(--c-physique)", cles: [/physique/i] },
    { slug: "algebre-lineaire", nom: "Algèbre linéaire", court: "Algèbre", code: "MATH-111(c)", couleur: "var(--c-algebre)", cles: [/alg[èe]bre/i] },
    { slug: "lois-echelle", nom: "Lois d'échelle", court: "Lois d'échelle", code: "ME-108", couleur: "var(--c-lois)", cles: [/lois d.[ée]chelle/i] },
    { slug: "materiaux", nom: "Matériaux", court: "Matériaux", code: "MSE-101(a)", couleur: "var(--c-materiaux)", cles: [/mat[ée]riaux/i] },
  ];
  const PAR_SLUG = Object.fromEntries(MATIERES.map((m) => [m.slug, m]));

  function matieresDans(texte) {
    const t = brut(texte || "");
    return MATIERES.filter((m) => m.cles.some((re) => re.test(t))).map((m) => m.slug);
  }
  function matiereDe(texte) {
    return matieresDans(texte)[0] || null;
  }

  // ---------- Accès aux fichiers : serveur local (PC) ou GitHub + cache hors ligne (sync.js) ----------
  const API = window.STOCK.API;

  // ---------- Dates ----------
  // Année scolaire 2026-2027 : août-décembre = 2026, janvier-juillet = 2027.
  const AN_AUTOMNE = 2026;
  const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  const JOURS_COURTS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

  function dateJM(j, m, a) {
    if (a === undefined || a === null || isNaN(a)) a = m >= 8 ? AN_AUTOMNE : AN_AUTOMNE + 1;
    if (a < 100) a += 2000;
    return new Date(a, m - 1, j);
  }
  // Toutes les dates « jj.mm » ou « jj.mm.aaaa » d'un texte (les dates barrées ~~…~~ à part).
  function datesDans(texte) {
    const t = String(texte || "");
    const barrees = [];
    const libres = t.replace(/~~([^~]*)~~/g, (m, x) => { barrees.push(x); return " "; });
    const extraire = (s) => {
      const out = [];
      const re = /(?<![\d.])(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?![\d])/g;
      let m;
      while ((m = re.exec(s))) {
        const j = +m[1], mo = +m[2];
        if (j >= 1 && j <= 31 && mo >= 1 && mo <= 12) out.push(dateJM(j, mo, m[3] ? +m[3] : undefined));
      }
      return out;
    };
    return { libres: extraire(libres), barrees: extraire(barrees.join(" ")) };
  }
  function iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function depuisIso(s) {
    const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function jm(d) {
    return String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0");
  }
  function ajouterJours(d, n) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }
  function ecartJours(a, b) {
    // b − a en jours entiers (heure d'été comprise)
    const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((ub - ua) / 86400000);
  }
  function memeJour(a, b) { return a && b && ecartJours(a, b) === 0; }
  function longue(d) { return `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`; }
  const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  function moyenne(d) { return `${JOURS_COURTS[d.getDay()]} ${d.getDate()} ${MOIS_COURTS[d.getMonth()]}`; }

  function aujourdhui() {
    // Aperçu à une autre date : ?date=AAAA-MM-JJ dans l'adresse, ou le champ « Date affichée ».
    const url = typeof location !== "undefined" ? new URLSearchParams(location.search).get("date") : null;
    const sim = url || localStorage.getItem("dateSimulee");
    const d = sim ? depuisIso(sim) : null;
    const n = new Date();
    return d || new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }

  // ---------- Outils Markdown ----------
  // Découpe un texte en sections selon les titres ; renvoie [{niveau, titre, debut, fin, lignes}]
  function sections(texte) {
    const lignes = String(texte || "").replace(/\r\n?/g, "\n").split("\n");
    const out = [{ niveau: 0, titre: "", lignes: [] }];
    let dansCode = false;
    for (const l of lignes) {
      if (/^\s*```/.test(l)) dansCode = !dansCode;
      const m = !dansCode && l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (m) out.push({ niveau: m[1].length, titre: brut(m[2]), lignes: [] });
      else out[out.length - 1].lignes.push(l);
    }
    return out;
  }
  // Texte d'une section (et de ses sous-sections) dont le titre correspond au motif.
  function section(texte, motif) {
    const lignes = String(texte || "").replace(/\r\n?/g, "\n").split("\n");
    let debut = -1, niv = 0;
    for (let i = 0; i < lignes.length; i++) {
      const m = lignes[i].match(/^(#{1,6})\s+(.*)$/);
      if (!m) continue;
      if (debut < 0 && motif.test(brut(m[2]))) { debut = i; niv = m[1].length; continue; }
      if (debut >= 0 && m[1].length <= niv) return lignes.slice(debut, i).join("\n");
    }
    return debut >= 0 ? lignes.slice(debut).join("\n") : "";
  }
  // Tous les tableaux d'un texte, avec le titre de section qui les précède.
  function tableaux(texte) {
    const lignes = String(texte || "").replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let titre = "", titres = [];
    const RE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
    for (let i = 0; i < lignes.length; i++) {
      const h = lignes[i].match(/^(#{1,6})\s+(.*)$/);
      if (h) { titre = brut(h[2]); titres = titres.slice(0, h[1].length - 1); titres[h[1].length - 1] = titre; continue; }
      if (lignes[i].includes("|") && i + 1 < lignes.length && RE_SEP.test(lignes[i + 1])) {
        const entetes = cellules(lignes[i]).map(brut);
        const rangs = [];
        let k = i + 2;
        while (k < lignes.length && lignes[k].includes("|") && !/^\s*$/.test(lignes[k])) rangs.push(cellules(lignes[k++]));
        out.push({ titre, titres: titres.filter(Boolean), entetes, rangs, ligne: i });
        i = k - 1;
      }
    }
    return out;
  }
  function col(entetes, motif) {
    return entetes.findIndex((e) => motif.test(e));
  }
  function nombre(s) {
    const m = brut(s || "").replace(",", ".").match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }

  // ---------- plan.md ----------
  const RE_JOUR = /^(?:\*\*)?\s*(Lun|Mar|Mer|Jeu|Ven|Sam|Dim)\.?\s+(\d{1,2})\.(\d{1,2})/i;

  function lirePlan(texte) {
    const tabs = tableaux(texte);
    // Examens
    const examens = [];
    const tExam = tabs.find((t) => col(t.entetes, /^date$/i) >= 0 && col(t.entetes, /mati[èe]re/i) >= 0 && col(t.entetes, /coef/i) >= 0);
    if (tExam) {
      const e = tExam.entetes;
      const iD = col(e, /^date$/i), iH = col(e, /heure/i), iM = col(e, /mati[èe]re/i), iC = col(e, /^code$/i), iDu = col(e, /dur[ée]e/i), iK = col(e, /coef/i);
      for (const r of tExam.rangs) {
        const m = brut(r[iD]).match(/(\d{1,2})\.(\d{1,2})/);
        if (!m) continue;
        const slug = matiereDe(r[iM]) || matiereDe(r[iC] || "");
        const heure = brut(r[iH] || "");
        const h = heure.match(/(\d{1,2})h(\d{2})/);
        examens.push({
          slug,
          date: dateJM(+m[1], +m[2]),
          heure,
          debut: h ? { h: +h[1], m: +h[2] } : null,
          matiere: brut(r[iM]),
          code: brut(r[iC] || ""),
          duree: brut(r[iDu] || ""),
          dureeMin: dureeMinutes(r[iDu] || ""),
          coef: nombre(r[iK]),
        });
      }
    }
    // Vue d'ensemble des phases (objectifs) ; les dates viennent des tableaux de jours
    const phases = [];
    const tPh = tabs.find((t) => /^phase$/i.test(t.entetes[0] || "") && col(t.entetes, /objectif/i) >= 0);
    if (tPh) {
      const e = tPh.entetes;
      const lire = (r, motif) => { const i = col(e, motif); return i >= 0 ? r[i] || "" : ""; };
      for (const r of tPh.rangs) {
        const m = brut(r[0]).match(/^(\d)\s*(.*)$/);
        if (m) phases.push({ num: m[1], nom: m[2], objectif: lire(r, /objectif/i), fais: lire(r, /fais/i), reussie: lire(r, /r[ée]ussie/i) });
      }
    }
    // Jours
    const jours = [];
    const lignesTxt = String(texte || "").replace(/\r\n?/g, "\n").split("\n");
    for (const t of tabs) {
      if (!/^jour$/i.test(t.entetes[0] || "")) continue;
      // phase = dernier titre « Phase … »
      let phase = "";
      for (let i = t.ligne; i >= 0; i--) {
        const h = lignesTxt[i].match(/^##\s+(.*)$/);
        if (h) { phase = brut(h[1]); break; }
      }
      for (const r of t.rangs) {
        const m = brut(r[0]).match(RE_JOUR) || (r[0] || "").match(RE_JOUR);
        if (!m) continue;
        const blocs = t.entetes.slice(1).map((ent, k) => ({ nom: ent, texte: r[k + 1] || "" }));
        const tout = r.slice(1).join(" ");
        jours.push({
          date: dateJM(+m[2], +m[3]),
          libelle: brut(r[0]),
          phase,
          blocs,
          conge: /cong[ée]/i.test(tout) && !/EXAMEN/i.test(tout),
          examen: /\bEXAMEN\b/.test(tout) ? matiereDe((tout.match(/EXAMEN\s+([^|*(]+)/) || [])[1] || "") : null,
          libre: /\blibre\b/i.test(tout),
        });
      }
    }
    jours.sort((a, b) => a.date - b.date);
    // Horaires des blocs (tableau « Heure | Activité »)
    // + journée type complète (routine), en minutes depuis minuit : { debut, fin|null, texte, bloc|null }
    const horaires = {};
    const routine = [];
    const tH = tabs.find((t) => /^heure$/i.test(t.entetes[0] || "") && /activit/i.test(t.entetes[1] || ""));
    if (tH) {
      for (const r of tH.rangs) {
        const act = brut(r[1] || "");
        const b = act.match(/Bloc\s+([MAS])\b/);
        if (b) horaires[b[1]] = { heure: brut(r[0]), texte: act };
        const h = plage(r[0]);
        if (h) routine.push({ ...h, texte: act, bloc: b ? b[1] : null });
      }
    }
    return { examens: examens.sort((a, b) => a.date - b.date), jours, phases, horaires, routine };
  }

  // « 08h30-12h30 » → { debut: 510, fin: 750 } ; « 07h30 » → { debut: 450, fin: null }
  function plage(s) {
    const t = [...brut(s || "").matchAll(/(\d{1,2})\s*h\s*(\d{2})?/g)].map((m) => +m[1] * 60 + (m[2] ? +m[2] : 0));
    if (!t.length) return null;
    return { debut: t[0], fin: t.length > 1 ? t[1] : null };
  }

  function dureeMinutes(s) {
    const t = brut(s);
    const m = t.match(/(\d+)\s*h\s*(\d{1,2})?/);
    if (!m) return null;
    return +m[1] * 60 + (m[2] ? +m[2] : 0);
  }

  // ---------- progres.md ----------
  function lireProgres(texte) {
    const tabs = tableaux(texte);
    const res = { vue: {}, chapitres: {}, moyenneTexte: "" };
    const tVue = tabs.find((t) => /vue d.ensemble/i.test(t.titre));
    if (tVue) {
      const e = tVue.entetes;
      const iM = col(e, /mati[èe]re/i), iK = col(e, /coef/i), iDiag = col(e, /diagnostic/i), iEst = col(e, /estim/i), iPret = col(e, /pr[êe]te/i);
      const iEB = e.map((x, k) => (/^EB/i.test(x) ? k : -1)).filter((k) => k >= 0);
      for (const r of tVue.rangs) {
        const slug = matiereDe(r[iM]);
        if (!slug) continue;
        res.vue[slug] = {
          coef: nombre(r[iK]),
          diagnostic: brut(r[iDiag] || ""),
          eb: iEB.map((k) => brut(r[k] || "")),
          ebNoms: iEB.map((k) => e[k]),
          estimee: brut(r[iEst] || ""),
          noteEstimee: nombre(r[iEst]),
          prete: brut(r[iPret] || ""),
        };
      }
    }
    const moy = String(texte || "").match(/Moyenne pond[ée]r[ée]e estim[ée]e\s*:?\**\s*:?\s*(.*)/i);
    if (moy) res.moyenneTexte = brut(moy[1]);
    for (const t of tabs) {
      if (col(t.entetes, /^chapitre$/i) !== 0) continue;
      const slug = matiereDe(t.titre);
      if (!slug) continue;
      const e = t.entetes;
      const iN = col(e, /niveau/i), iT = col(e, /dernier/i), iR = col(e, /prochaine/i);
      res.chapitres[slug] = t.rangs.map((r) => {
        const dates = datesDans(r[iR] || "");
        const libres = dates.libres.slice().sort((a, b) => a - b);
        return {
          slug,
          nom: brut(r[0]),
          numero: (brut(r[0]).match(/\d+/) || [null])[0],
          niveau: nombre(r[iN]),
          dernier: brut(r[iT] || ""),
          revisionsTexte: brut(r[iR] || ""),
          prochaine: libres[0] || null,
          revisions: libres,
          faites: dates.barrees,
        };
      });
    }
    return res;
  }

  // ---------- erreurs.md ----------
  function lireErreurs(texte) {
    const t = tableaux(texte).find((x) => col(x.entetes, /erreur/i) >= 0 && col(x.entetes, /statut/i) >= 0);
    if (!t) return [];
    const e = t.entetes;
    const g = (r, re) => { const k = col(e, re); return k >= 0 ? r[k] || "" : ""; };
    return t.rangs
      .filter((r) => r.some((c) => brut(c)))
      .map((r) => {
        const statut = brut(g(r, /statut/i));
        const retest = datesDans(g(r, /retest/i)).libres.sort((a, b) => a - b)[0] || null;
        return {
          num: brut(g(r, /^#$/)),
          date: brut(g(r, /^date$/i)),
          matiere: brut(g(r, /mati[èe]re/i)),
          slug: matiereDe(g(r, /mati[èe]re/i)),
          chapitre: brut(g(r, /chapitre/i)),
          source: g(r, /exercice|source/i),
          erreur: g(r, /^erreur$/i),
          cause: brut(g(r, /cause/i)),
          retest,
          avec: g(r, /se r[èe]gle/i),
          reussites: brut(g(r, /r[ée]ussites/i)),
          statut,
          ouverte: !/clos/i.test(statut),
        };
      });
  }

  // ---------- Cartes question-réponse ----------
  // Format : « Q: … » puis « R: … » (la réponse continue jusqu'à la ligne vide ou la Q suivante).
  // « N: … » facultatif après R : explication pour comprendre, affichée en petit, pas à apprendre.
  function lireCartes(texte, chemin) {
    const lignes = String(texte || "").replace(/\r\n?/g, "\n").split("\n");
    const cartes = [];
    let titre = "", rubrique = "", cur = null, champ = null;
    const fermer = () => { if (cur && cur.q && cur.r) cartes.push(cur); cur = null; champ = null; };
    for (const l of lignes) {
      const h = l.match(/^(#{1,3})\s+(.*)$/);
      if (h) { fermer(); if (h[1].length === 1 && !titre) titre = brut(h[2]); else rubrique = brut(h[2]); continue; }
      const q = l.match(/^\s*(?:[-*]\s*)?(?:\*\*)?Q\s*(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/);
      const r = l.match(/^\s*(?:[-*]\s*)?(?:\*\*)?R\s*(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/);
      const n = l.match(/^\s*(?:[-*]\s*)?(?:\*\*)?N\s*(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/);
      if (q) { fermer(); cur = { q: q[1], r: "", n: "", rubrique }; champ = "q"; continue; }
      if (r && cur) { cur.r = r[1]; champ = "r"; continue; }
      if (n && cur && cur.r) { cur.n = n[1]; champ = "n"; continue; }
      if (/^\s*$/.test(l)) { if (champ === "r" || champ === "n") fermer(); continue; }
      if (cur && champ) cur[champ] += "\n" + l;
    }
    fermer();
    for (const c of cartes) c.id = hash(chemin + "|" + c.q.trim());
    return { titre: titre || chemin, cartes };
  }
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  // ---------- Notes ----------
  // Conversion APPROXIMATIVE points → note sur 6 (échelle linéaire, arrondi au quart).
  // L'échelle réelle de chaque cours n'est pas connue : toujours l'afficher comme estimation.
  function noteApprox(pct) {
    if (pct === null || isNaN(pct)) return null;
    const n = 1 + 5 * Math.max(0, Math.min(1, pct));
    return Math.round(n * 4) / 4;
  }

  const AIDES = ["seul", "indice 1", "indice 2", "indice 3", "solution"];

  window.D = {
    MATIERES, PAR_SLUG, matieresDans, matiereDe, API,
    dateJM, datesDans, iso, depuisIso, jm, ajouterJours, ecartJours, memeJour, longue, moyenne, aujourdhui,
    JOURS, JOURS_COURTS, MOIS, MOIS_COURTS,
    sections, section, tableaux, col, nombre,
    lirePlan, plage, lireProgres, lireErreurs, lireCartes, noteApprox, dureeMinutes, AIDES, hash,
  };
})();
