/* Écrans de la plateforme. Chaque vue renvoie du HTML ; S = état chargé (voir app.js). */
(function () {
  "use strict";
  const { esc, rendre, brut } = window.MD;
  const D = window.D, UI = window.UI, A = window.A;

  const DEBUT = D.dateJM(18, 12, 2026);
  const DEBUT_PHASE3 = D.dateJM(4, 1, 2027);
  const FIN = D.dateJM(22, 1, 2027);

  // Matériel la veille de chaque examen (d'après les index ; « à confirmer » si inconnu).
  const MATERIEL = {
    analyse: "Aucun document, aucune calculatrice. Stylos (encre), carte CAMIPRO. Rappel : QCM +3/0/−1, V/F +1/0/−1 ; ne répondre que si au moins une option est éliminée.",
    "construction-meca": "Polycopié annoté avec post-it, calculatrice non connectée, règle graduée, crayon, gomme, stylos, montre non connectée, carte CAMIPRO. Rappel : +1 par case juste, −0,5 par case fausse.",
    physique: "Ta feuille A4 manuscrite, une seule face ; aucune calculatrice ; stylos, règle, carte CAMIPRO. Le formulaire officiel est fourni. QCM sans points négatifs : réponds à toutes les questions.",
    "algebre-lineaire": "Aucun document, aucune calculatrice. Stylos (encre), carte CAMIPRO. Même stratégie de points négatifs qu'en Analyse.",
    "lois-echelle": "Ta feuille A4 recto verso manuscrite, calculatrice simple, crayon, gomme, règle (tracés log-log au crayon et à la règle), carte CAMIPRO.",
    materiaux: "Calculatrice (non programmable type TI-30, ou programmable en mode examen), règle (graphiques à la règle), stylos à encre, carte CAMIPRO. Le formulaire est fourni.",
  };

  function phaseDe(S, d) {
    if (d < DEBUT) return { nom: "Pré-révision", detail: `Les révisions commencent le vendredi 18.12 au soir (${UI.jRestants(D.ecartJours(d, DEBUT))}).`, cle: "pre" };
    if (d > FIN) return { nom: "Session terminée", detail: "Les examens sont finis.", cle: "fin" };
    const j = S.plan.jours.find((x) => D.memeJour(x.date, d));
    const nom = j ? j.phase.replace(/^Phase\s*\d\s*:\s*/i, "") : "";
    const num = j ? (j.phase.match(/Phase\s*(\d)/i) || [])[1] : null;
    return { nom: num ? `Phase ${num} · ${nom}` : nom || "Révisions", detail: "", cle: "p" + (num || "") };
  }

  function examenDe(S, slug) { return S.plan.examens.find((e) => e.slug === slug); }
  // Après l'examen d'une matière, ses cartes ne reviennent plus (ni dues ni nouvelles).
  function examenPasse(S, slug, d) { const e = examenDe(S, slug); return !!e && D.ecartJours(d, e.date) < 0; }
  // Une carte est due à sa date, et en plus la veille de l'examen de sa matière (19.12 : reports/Flashcards par cœur avant examen.md).
  function veilleExamen(S, slug, d) { const e = examenDe(S, slug); return !!e && D.ecartJours(d, e.date) === 1; }
  function carteDue(S, slug, e, d) {
    if (!e) return false;
    return !e.prochaine || D.depuisIso(e.prochaine) <= d || (veilleExamen(S, slug, d) && e.derniere !== D.iso(d));
  }
  const ECHECS_ALERTE = 3;   // ratée 3 jours différents : la carte est mal faite, on la réécrit
  function couleur(slug) { return D.PAR_SLUG[slug] ? D.PAR_SLUG[slug].couleur : "var(--texte-3)"; }

  // ---------- Bandeau des examens ----------
  function bandeauExamens(S, d) {
    const prochain = S.plan.examens.find((e) => D.ecartJours(d, e.date) >= 0);
    return `<div class="examens">${S.plan.examens.map((e) => {
      const n = D.ecartJours(d, e.date);
      const m = D.PAR_SLUG[e.slug];
      const cls = n < 0 ? "passe" : e === prochain ? "prochain" : "";
      const j = n < 0 ? "fait" : n === 0 ? "AUJ." : `J−${n}`;
      return `<a class="exam ${cls}" style="--c:${couleur(e.slug)}" href="#/matiere/${e.slug}">
        <div class="nom">${esc(m ? m.court : e.matiere)}</div>
        <div class="j">${j}</div>
        <div class="quand">${esc(D.moyenne(e.date))} · ${esc((e.heure || "").replace(/-.*/, ""))}</div><div class="quand">coef ${e.coef ?? "?"} · ${esc(e.duree.replace(/\s*\(.*$/, ""))}</div></a>`;
    }).join("")}</div>`;
  }

  // ---------- Éléments dus (répétition espacée, erreurs, cartes) ----------
  // Cartes du jour : ≈ 25 s par carte déjà vue, ≈ 90 s par carte nouvelle (écrite, 2 réussites).

  // Nouvelles cartes : un plafond par jour (réglable), pour ne pas tout apprendre d'un coup.
  const NOUVELLES_DEFAUT = 6;
  function nouvellesParJour() {
    const v = parseInt(localStorage.getItem("nouvellesParJour"), 10);
    return v >= 0 ? v : NOUVELLES_DEFAUT;
  }
  function introduitesLe(S, d) {
    const j = D.iso(d);
    let n = 0;
    for (const k in S.cartesEtat) if (S.cartesEtat[k] && S.cartesEtat[k].premiere === j) n++;
    return n;
  }
  // Nouvelles cartes autorisées aujourd'hui : toutes les matières à égalité (une matière à tour de rôle,
  // quel que soit son nombre de paquets) ; dans une matière, les paquets à tour de rôle, dans l'ordre du fichier.
  // Échéance : chaque matière doit avoir vu toutes ses cartes MARGE_CARTES jours avant son examen
  // (au moins 3 révisions avant l'examen). Si le plafond du jour ne suffit pas, la matière reçoit
  // en plus le minimum nécessaire (testé par simulation le 13.12 : sans cela, les dernières cartes
  // d'Analyse arrivaient après l'examen).
  const MARGE_CARTES = 12, MAX_URGENCE = 15; // au plus 15 cartes imposées par matière et par jour
  function nouvellesDuJour(S, d, chemin) {
    const j = D.iso(d);
    const actifs = S.paquets.filter((p) => !examenPasse(S, p.slug, d));
    const paquets = chemin ? actifs.filter((p) => p.chemin === chemin) : actifs;
    const parMatiere = new Map();
    for (const p of actifs) {
      if (!parMatiere.has(p.slug)) parMatiere.set(p.slug, { slug: p.slug, files: [], i: 0, auj: 0, reste: 0 });
      const m = parMatiere.get(p.slug);
      for (const c of p.cartes) {
        const e = S.cartesEtat[c.id];
        if (e && e.premiere === j) m.auj++;
        else if (!e) m.reste++;
      }
      if (paquets.includes(p)) {
        const f = p.cartes.filter((c) => !S.cartesEtat[c.id]).map((c) => ({ c, p }));
        if (f.length) m.files.push(f);
      }
    }
    // Minimum imposé par l'échéance, matière par matière (calculé sur l'état du début de journée).
    for (const m of parMatiere.values()) {
      const ex = examenDe(S, m.slug);
      const avant = ex ? D.ecartJours(d, ex.date) : -1;
      if (avant < 1) { m.min = 0; continue; } // examen passé (ou aujourd'hui) : plus d'urgence
      const jours = Math.max(1, avant - MARGE_CARTES + 1);
      m.min = Math.min(MAX_URGENCE, Math.max(0, Math.ceil((m.reste + m.auj) / jours) - m.auj));
    }
    const introduites = [...parMatiere.values()].reduce((s, m) => s + m.auj, 0);
    const matieres = [...parMatiere.values()].filter((m) => m.files.length);
    const enAttente = matieres.reduce((s, m) => s + m.files.reduce((t, f) => t + f.length, 0), 0);
    const reste = (m) => m.files.some((f) => f.length);
    const prendre = (m) => { while (!m.files[m.i % m.files.length].length) m.i++; const x = m.files[m.i % m.files.length].shift(); m.i++; return x; };
    const liste = [];
    // 1) les minimums d'échéance, examen le plus proche d'abord
    const quand = (m) => { const e = examenDe(S, m.slug); return e ? e.date.getTime() : Infinity; };
    const parExamen = [...matieres].sort((x, y) => quand(x) - quand(y));
    for (const m of parExamen) for (let k = 0; k < m.min && reste(m); k++) liste.push(prendre(m));
    // 2) le reste du plafond du jour, une matière à tour de rôle
    const restant = Math.max(0, nouvellesParJour() - introduites - liste.length);
    const total = liste.length + restant;
    for (let k = 0; liste.length < total && matieres.some(reste); k++) {
      const m = matieres[k % matieres.length];
      if (reste(m)) liste.push(prendre(m));
    }
    return { liste, restant: total, enAttente };
  }
  function cartesDues(S, d) {
    let dues = 0;
    for (const p of S.paquets) if (!examenPasse(S, p.slug, d)) for (const c of p.cartes) {
      if (carteDue(S, p.slug, S.cartesEtat[c.id], d)) dues++;
    }
    const n = nouvellesDuJour(S, d);
    return { dues, nouvelles: n.liste.length, enAttente: n.enAttente };
  }


  // ---------- Liste de contrôle de la session ----------
  const ETAPES_SESSION = [
    ["Claude lit plan.md, progres.md, erreurs.md et ton journal", "Ouvre Claude Code dans le dossier et écris « session du jour »."],
    ["Les fiches à trous du bloc, rapidement", "Remplies la veille au soir : reprends seulement les trous ratés, et les révisions J+2 ou J+7 indiquées."],
    ["Les exercices du bloc, chapitre par chapitre", "Les obligatoires, puis la liste « Si tu as le temps ». Bloqué 8 min : un indice."],
    ["Le soir : flashcards, fiches du soir, exercice nouveau à froid", "Fiches des blocs de demain de mémoire, puis vérifiées ; révisions J+2 et J+7. Exercice seul, sans notes, chronométré."],
    ["Mise à jour des fichiers", "Claude met à jour progres.md et erreurs.md. Toi : coche les exercices travaillés."],
  ];
  function checklistSession(d) {
    const cle = "session-" + D.iso(d);
    const fait = JSON.parse(localStorage.getItem(cle) || "[]");
    return `<div class="carte" style="padding:4px 16px" data-checklist="${cle}">${ETAPES_SESSION.map(([t, s], i) => `
      <label class="check ${fait.includes(i) ? "fait" : ""}"><input type="checkbox" data-i="${i}" ${fait.includes(i) ? "checked" : ""}>
      <span class="lib">${i + 1}. ${esc(t)}<small>${esc(s)}</small></span></label>`).join("")}</div>`;
  }

  // ---------- Signaux d'alerte (sommeil, calibration, retards) ----------
  function signaux(S, d) {
    const out = [];
    const cal = calibration(S.journal.filter((s) => s.type === "exercice").slice(-20));
    if (cal.n >= 8 && cal.ecart > 15) out.push(["att", "Trop confiant.", `Sur tes ${cal.n} derniers exercices : confiance moyenne ${Math.round(cal.conf)} %, réussite seul ${Math.round(cal.reussite)} %. Signal d'alarme de CLAUDE.md : prends au sérieux les chapitres où tu « crois savoir ».`]);
    return out.map(([c, t, x]) => `<div class="alerte-boite ${c}"><strong>${esc(t)}</strong> ${esc(x)}</div>`).join("");
  }

  function calibration(exos) {
    const avec = exos.filter((e) => e.confiance !== undefined && e.confiance !== null && e.confiance !== "");
    if (!avec.length) return { n: 0, conf: 0, reussite: 0, ecart: 0 };
    const conf = avec.reduce((s, e) => s + +e.confiance, 0) / avec.length;
    const reussite = (100 * avec.filter(reussiSeul).length) / avec.length;
    return { n: avec.length, conf, reussite, ecart: conf - reussite };
  }
  function reussiSeul(e) { return e.resultat === "juste" && e.aide === "seul"; }

  // ---------- Blocs d'un jour ----------
  function blocsDuJour(S, j) {
    if (!j) return "";
    const H = S.plan.horaires;
    const heures = { "Bloc M": H.M && H.M.heure, "Bloc A": H.A && H.A.heure, "Bloc S": H.S && H.S.heure };
    return `<div class="blocs">${j.blocs.map((b) => {
      const slugs = D.matieresDans(b.texte);
      const c = slugs.length === 1 ? couleur(slugs[0]) : "var(--bord)";
      const t = brut(b.texte) || "—";
      return `<div class="bloc" style="--c:${c}">
        <div class="h">${esc(b.nom)}${heures[b.nom] ? " · " + esc(heures[b.nom]) : ""}</div>
        <div class="t">${MD.inline(b.texte || "—")}</div>
        <div class="d ligne">${slugs.map((s) => `<a href="#/matiere/${s}" style="text-decoration:none">${UI.puce(s)}</a>`).join(" ")}
        ${/rattrapage/i.test(t) ? '<span class="petit">Finir les exercices A en retard, toutes matières. Sinon, la matière entre parenthèses.</span>' : ""}
        ${/libre/i.test(t) ? '<span class="petit">Soirée libre : pas de travail.</span>' : ""}</div>
      </div>`;
    }).join("")}</div>` + detailDuJour(S, j);
  }
  // ---------- « Travaillé » (Gaspar, 20.12) : un rond par exercice, une coche par jour de travail sur le chapitre ----------
  // Saisie du journal : { type: "travail", date, matiere, chapitres: ["4"], exo: "analyse|serie-06|1" ou null (chapitre seul) }.
  // Repère les exercices dans le HTML d'un plan ou d'un exercices.md : lien vers une série (« série 6 ex. 1 », ou lien puis « ex. 1, 3 »), code d'un livret, cours.
  function exosCochables(S, html, slug0) {
    const faits = new Set(S.journal.filter((s) => s.type === "travail" && s.exo).map((s) => s.exo));
    let slug = slug0 || null, chap = [], doc = null; // doc : dernier PDF de série de la case
    const bouton = (exo, nom) => {
      const ok = faits.has(exo);
      return `<button type="button" class="coche${ok ? " fait" : ""}" data-exo="${esc(exo)}" data-chap="${esc(chap.join(","))}" aria-pressed="${ok}" aria-label="${esc(nom)} travaillé"></button>`;
    };
    const RE = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>|<strong>([^<]*)<\/strong>|<\/(?:td|li)>|<a [^>]*data-relatif="([^"]+)"[^>]*>([^<]*)<\/a>((?:<\/strong>)?,?\s*(?:ex\.|QCM)\s)?|\b(ex\. |QCM )?(\d+(?: à \d+| [a-h] (?:à|et) [a-h]\b)?)(?=([^<]*))/g;
    let liste = null; // en train de lire « ex. 1, 3, 4 » : type (ex. ou QCM)
    let fin = -1;
    return html.replace(RE, (m, titre, gras, url, nom, suite, mot, num, apres, pos) => {
      if (titre !== undefined) { const t = brut(titre).replace(/<[^>]*>/g, ""); chap = (t.match(/^\s*(\d+)(?:\s*et\s*(\d+))?/) || []).slice(1).filter(Boolean); doc = liste = null; return m; }
      if (gras !== undefined) { const c = gras.match(/ch\. (\d+)/i); if (c) chap = [c[1]]; else if (!slug0 && /^Mélange/.test(gras)) chap = ["tous"]; return m; }
      if (url !== undefined) {
        const mm = url.match(/^matieres\/([^/]+)\//); if (mm) slug = mm[1];
        doc = liste = null;
        if (!chap.length || !slug || !/\.pdf/i.test(url) || /corrig/i.test(url)) return m;
        const f = url.split("#")[0].split("/").pop().replace(/\.pdf$/i, "");
        const ex = nom.match(/^série \d+ (ex\. |QCM )(.+)$/);
        if (ex) return `<span class="exo">${bouton([slug, f, ex[1] === "QCM " ? "QCM " + ex[2] : ex[2]].join("|"), nom)}${m}</span>`;
        if (suite) { doc = f; liste = /QCM/.test(suite) ? "QCM " : ""; fin = pos + m.length; return m; }
        return `<span class="exo">${bouton(`${slug}|${/^([NRL]\d+|S[M\d]\.\d|cours .*|série \d+\.\d+)$/.test(nom) ? nom : f + " (ch. " + chap.join(", ") + ")"}`, nom)}${m}</span>`;
      }
      if (num !== undefined) {
        if (!doc) return m;
        if (mot) liste = mot === "QCM " ? "QCM " : "";
        else if (liste === null || !/^(, | et |)$/.test(html.slice(fin, pos))) { liste = null; return m; }
        fin = pos + m.length;
        return (mot || "") + `<span class="exo">${bouton([slug, doc, liste + num].join("|"), num)}${num}</span>`;
      }
      doc = liste = null; return m;
    });
  }
  // Jours où un chapitre a été travaillé (rond d'exercice, bouton +, ou exercice enregistré avec le chrono)
  function joursTravailles(S, slug, c) {
    return [...new Set(S.journal.filter((s) => s.matiere === slug && s.date && ((s.type === "travail" && (s.chapitres || []).includes(c.numero)) || (s.type === "exercice" && s.chapitre === c.nom))).map((s) => s.date))].sort();
  }
  function coches(S, slug, c) {
    const j = joursTravailles(S, slug, c), auj = D.iso(D.aujourdhui());
    const seul = S.journal.find((s) => s.type === "travail" && !s.exo && s.matiere === slug && s.date === auj && (s.chapitres || []).includes(c.numero));
    const vu = j.length > 6 ? `<span class="fait">✓</span> × ${j.length}` : j.map((x) => `<span class="fait" title="${esc(D.jm(D.depuisIso(x)))}">✓</span>`).join("");
    return `<span class="coches">${vu || '<span class="muet">—</span>'}</span>${seul ? `<button type="button" class="coche-plus" data-travail-moins="${esc(seul.id)}" aria-label="Retirer la coche d'aujourd'hui">−</button>` : j.includes(auj) ? "" : `<button type="button" class="coche-plus" data-travail-plus="${esc(slug)}|${esc(c.numero)}" aria-label="Chapitre ${esc(c.numero)} travaillé aujourd'hui">+</button>`}`;
  }

  // Contenu exact des blocs (chapitres, exercices avec liens), écrit dans plan.md par outils/16-blocs-phase2.py
  function detailDuJour(S, j) {
    if (!j) return "";
    const s = D.section(S.docs["plan.md"] || "", /^Détail des blocs/i);
    const m = brut(j.libelle).match(/\d\d\.\d\d/);
    if (!s || !m) return "";
    const parts = s.split(/\n(?=\*\*)/).filter((x) => /^\*\*\w{3} \d\d\.\d\d, /.test(x) && x.slice(0, 14).includes(m[0]));
    return parts.length ? `<div class="carte" style="margin:12px 0">${exosCochables(S, docHTML(S, parts.join("\n\n"), "plan.md", { sansToc: true }))}<p class="petit muet" style="margin:10px 0 0">Rond vert = exercice travaillé une fois (pas « validé »). Il ajoute aussi une coche au chapitre, dans la page de la matière.</p></div>` : "";
  }

  // ---------- AUJOURD'HUI ----------
  function aujourdhui(S) {
    const d = D.aujourdhui();
    const ph = phaseDe(S, d);
    const j = S.plan.jours.find((x) => D.memeJour(x.date, d));
    const demain = S.plan.jours.find((x) => D.ecartJours(d, x.date) === 1);
    let h = `<div class="entete"><div><div class="surtitre">${esc(ph.nom)}</div><h1>${esc(D.longue(d).replace(/^./, (c) => c.toUpperCase()))}</h1>
      ${ph.detail ? `<div class="sous">${esc(ph.detail)}</div>` : ""}</div>
      <div class="ligne"><a class="btn prim" href="#/outils/exercice">Chrono exercice</a></div></div>`;
    h += bandeauExamens(S, d);
    h += signaux(S, d);

    if (ph.cle === "pre") {
      h += preRevision(S, d);
    } else if (j) {
      if (j.examen) {
        const ex = examenDe(S, j.examen);
        h += `<div class="alerte-boite mal" style="margin-top:18px"><strong>Jour d'examen : ${esc(D.PAR_SLUG[j.examen].nom)}</strong> ${esc(ex ? ex.heure : "")}. Réveil 7 h 30, petit-déjeuner, arrivée en avance. 5 premières minutes : tout lire et choisir l'ordre. Budget de temps proportionnel aux points ; une question bloquée plus de 1,5 fois son budget est laissée de côté. 15 dernières minutes : relecture, unités, signes, réponses encadrées.</div>`;
      }
      if (j.conge) {
        h += `<h2 class="titre-zone">Aujourd'hui</h2><div class="carte"><h3>Congé.</h3><p style="margin:0">Repos complet, pas de révision. Ça fait partie du plan : la mémoire se consolide aussi au repos.</p></div>`;
      } else {
        h += `<h2 class="titre-zone">Le plan du jour <small>${esc(j.libelle)} · plan.md</small></h2>` + blocsDuJour(S, j);
        const tl = A.journee(S, d, { px: 0.85 });
        if (tl) h += `<details class="repli" open><summary>Heure par heure</summary>${tl}</details>`;
      }
    } else {
      h += `<div class="alerte-boite info" style="margin-top:16px">Aucune ligne de plan.md pour ce jour.</div>`;
    }
    // Veille d'examen
    const exDemain = S.plan.examens.find((e) => D.ecartJours(d, e.date) === 1);
    if (exDemain) {
      h += `<div class="alerte-boite att" style="margin-top:14px"><strong>Veille de l'examen de ${esc(D.PAR_SLUG[exDemain.slug].nom)}.</strong> Pas de nouveau chapitre, répétition légère. Prépare le matériel : ${esc(MATERIEL[exDemain.slug] || "")} Coucher à l'heure habituelle ; réveil 7 h 30.</div>`;
    }

    if (ph.cle !== "pre" && ph.cle !== "fin" && !(j && j.conge)) {
      h += `<h2 class="titre-zone">Déroulement de la session</h2>` + checklistSession(d);
    }
    if (demain && !demain.conge && ph.cle !== "pre") {
      h += `<h2 class="titre-zone">Demain <small>${esc(demain.libelle)}</small></h2>` + blocsDuJour(S, demain);
    }
    return h;
  }

  function preRevision(S, d) {
    let h = `<h2 class="titre-zone">Avant le 18.12 <small>d'après etapes.md</small></h2>`;
    h += `<div class="grille g2">
      <div class="carte"><h3>Ta routine de pré-révision</h3>
        <ul style="margin:0;padding-left:20px">
          <li>3 fois par semaine, 30 min : écris de mémoire un ancien chapitre sur une feuille blanche, puis vérifie avec sa fiche (dès qu'elle existe).</li>
          <li>Continue les séries en notant l'aide utilisée avec le <a href="#/outils/exercice">chrono exercice</a> : il l'enregistre pour Claude.</li>
          <li>Tester d'abord, relire ensuite, seulement ce qui n'est pas revenu.</li>
        </ul></div>
      <div class="carte"><h3>Dates clés</h3>
        <table><tbody>
        <tr><td>12-13.12</td><td>Week-end libre (dernier avant les révisions)</td></tr>
        <tr><td>14-17.12</td><td>2e envoi des zips Moodle, réglages finaux</td></tr>
        <tr><td><strong>Ven 18.12, soir</strong></td><td><strong>Lancement</strong> : « session du jour »</td></tr>
        <tr><td>19-20.12</td><td>Diagnostic, 6 tests à froid</td></tr>
        <tr><td>04.01</td><td>Premiers examens blancs</td></tr>
        <tr><td>11.01</td><td>Examen d'Analyse I</td></tr>
        </tbody></table></div></div>`;
    const prochaines = D.section(S.docs["etapes.md"] || "", /^Prochaines [ée]tapes/i);
    if (prochaines) h += `<h2 class="titre-zone">Prochaines étapes <small>etapes.md</small></h2><div class="carte doc">${rendre(prochaines.replace(/^##.*\n/, "")).html}</div>`;
    return h;
  }

  // ---------- PLANNING ----------
  const P_PREMIER = D.dateJM(14, 12, 2026), P_DERNIER = D.dateJM(18, 1, 2027);
  // Vue d'ensemble : un calendrier compact coloré par phase, puis les objectifs de chaque phase
  const COURT_EX = { analyse: "Analyse", "construction-meca": "Constr.", physique: "Physique", "algebre-lineaire": "Algèbre", "lois-echelle": "Lois", materiaux: "Matér." };
  const numPhase = (j) => (j && (j.phase.match(/Phase\s*(\d)/) || [])[1]) || "";
  function phases(S) {
    const d = D.aujourdhui();
    const parJour = new Map(S.plan.jours.map((j) => [D.iso(j.date), j]));
    const dimanche = D.dateJM(24, 1, 2027);
    let h = `<div class="entete"><div><div class="surtitre">Planning · plan.md</div><h1>Les phases</h1><div class="sous">Toute la période d'un coup d'œil. Touche un jour pour le détail.</div></div>
      <div class="ligne">${segmentPlanning("phases")}</div></div>`;
    h += `<div class="ph-cal">${["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((x) => `<div class="jsem">${x}</div>`).join("")}`;
    for (let x = P_PREMIER; x <= dimanche; x = D.ajouterJours(x, 1)) {
      const j = parJour.get(D.iso(x));
      const exam = S.plan.examens.find((e) => D.memeJour(e.date, x));
      const num = `${x.getDate()}${x.getDate() === 1 ? " " + D.MOIS_COURTS[x.getMonth()] : ""}`;
      if (!j && !exam) { h += `<div class="ph-j vide"><span>${num}</span></div>`; continue; }
      const conge = j && j.conge;
      const blanc = j && !exam && j.blocs.some((b) => /\bEB\b/.test(brut(b.texte)));
      const note = exam ? COURT_EX[exam.slug] || "Examen" : conge ? "Congé" : blanc ? "Blanc" : "";
      h += `<a class="ph-j p${numPhase(j)}${conge ? " conge" : ""}${exam ? " exam" : ""}${D.memeJour(x, d) ? " auj" : ""}${x < d ? " passe" : ""}"${exam ? ` style="--c:${couleur(exam.slug)}"` : ""} href="#/jour/${D.iso(x)}"><span>${num}</span><small>${esc(note)}</small></a>`;
    }
    h += `</div><div class="legende" style="margin-top:12px">${S.plan.phases.map((p) => `<span class="etiq"><i class="ph-pt p${p.num}"></i>${esc(p.num)} ${esc(p.nom)}</span>`).join("")}<span class="etiq">Case pleine : examen</span><span class="etiq">Blanc : examen blanc</span></div>`;
    h += `<div class="grille g2">`;
    for (const p of S.plan.phases) {
      const js = S.plan.jours.filter((j) => numPhase(j) === p.num);
      if (!js.length) continue;
      const a = js[0].date, b = js[js.length - 1].date, conges = js.filter((j) => j.conge).length;
      const etat = d > b ? `<span class="etiq">terminée</span>` : d >= a ? `<span class="etiq ok">en cours</span>` : `<span class="etiq">dans ${D.ecartJours(d, a)} j</span>`;
      h += `<div class="carte liseret ph-carte p${p.num}"><div class="ligne espace"><h3 style="margin:0">${esc(p.num)}. ${esc(p.nom)}</h3>${etat}</div>
        <div class="petit muet">${esc(D.jm(a))} → ${esc(D.jm(b))} · ${js.length} jours${conges ? `, dont ${conges} de congé` : ""}</div>
        <p class="ph-but">${MD.inline(p.objectif)}</p>
        <p class="petit"><strong>Ce que tu fais.</strong> ${MD.inline(p.fais)}.</p>
        <p class="petit"><strong>Réussie quand.</strong> ${MD.inline(p.reussie)}.</p></div>`;
    }
    h += `</div>`;
    const hb = (k) => esc((S.plan.horaires[k] || {}).heure || "");
    h += `<h2 class="titre-zone">Les trois blocs d'une journée</h2><div class="grille g3">
      <div class="carte"><h3>Bloc M = matin</h3><div class="petit muet">${hb("M")}</div><div class="petit">Une matière.</div></div>
      <div class="carte"><h3>Bloc A = après-midi</h3><div class="petit muet">${hb("A")}</div><div class="petit">Une deuxième matière. Rien à voir avec les exercices A (indispensables).</div></div>
      <div class="carte"><h3>Bloc S = soir</h3><div class="petit muet">${hb("S")}</div><div class="petit">Flashcards, fiches du soir (veille, J+2, J+7), exercice nouveau à froid.</div></div></div>`;
    return h;
  }
  function segmentPlanning(actif, s) {
    const l = (k, t, href) => `<a href="${href}" class="${actif === k ? "on" : ""}">${t}</a>`;
    return `<div class="segment">${l("phases", "Phases", "#/planning?vue=phases")}${l("semaine", "Semaine", "#/planning?vue=semaine" + (s ? "&s=" + s : ""))}${l("mois", "Mois", "#/planning?vue=mois")}</div>`;
  }

  function planning(S, params = {}) {
    if (params.vue === "phases") return phases(S);
    const d = D.aujourdhui();
    // Téléphone : la journée heure par heure est plus lisible que 7 colonnes.
    if (!params.vue && window.innerWidth < 680) {
      const j = d < D.dateJM(18, 12, 2026) ? D.dateJM(18, 12, 2026) : d > D.dateJM(22, 1, 2027) ? D.dateJM(22, 1, 2027) : d;
      return jour(S, D.iso(j));
    }
    const vue = params.vue === "mois" ? "mois" : "semaine";
    let lundi = params.s && D.depuisIso(params.s) ? A.lundiDe(D.depuisIso(params.s)) : A.lundiDe(d);
    if (lundi < P_PREMIER) lundi = P_PREMIER;
    if (lundi > P_DERNIER) lundi = P_DERNIER;
    const dim = D.ajouterJours(lundi, 6);
    const lienS = (x) => `#/planning?vue=semaine&s=${D.iso(x)}`;
    const titre = vue === "semaine"
      ? `${lundi.getDate()}${lundi.getMonth() !== dim.getMonth() ? " " + D.MOIS_COURTS[lundi.getMonth()] : ""} – ${dim.getDate()} ${D.MOIS_COURTS[dim.getMonth()]} ${dim.getFullYear()}`
      : "18 décembre → 22 janvier";
    let h = `<div class="entete"><div><div class="surtitre">Planning · plan.md</div><h1>${esc(titre)}</h1><div class="sous">${vue === "semaine" ? "Heure par heure, d'après la journée type et les blocs de plan.md. Clique sur un jour pour le détail." : "Clique sur un jour pour le détail. Le plan est recalculé après le diagnostic du 19-20.12."}</div></div>
      <div class="ligne">
        ${segmentPlanning(vue, D.iso(lundi))}
        ${vue === "semaine" ? `<div class="segment fleches"><a href="${lienS(D.ajouterJours(lundi, -7))}" title="Semaine précédente" class="${lundi <= P_PREMIER ? "off" : ""}">‹</a><a href="#/planning?vue=semaine">Aujourd'hui</a><a href="${lienS(D.ajouterJours(lundi, 7))}" title="Semaine suivante" class="${lundi >= P_DERNIER ? "off" : ""}">›</a></div>` : ""}
      </div></div>`;
    if (vue === "semaine") {
      h += A.semaine(S, lundi);
      h += `<div class="legende" style="margin-top:14px">${D.MATIERES.map((m) => UI.puce(m.slug, m.nom)).join("")}<span class="etiq">Repas · sport</span><span class="etiq">Libre</span></div>`;
      return h;
    }
    lundi = P_PREMIER;
    const dimanche = D.dateJM(24, 1, 2027);
    const parJour = new Map(S.plan.jours.map((j) => [D.iso(j.date), j]));
    h += `<div class="legende">${D.MATIERES.map((m) => UI.puce(m.slug, m.nom)).join("")}</div>`;
    h += `<div class="cal">${["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((x) => `<div class="jsem">${x}</div>`).join("")}`;
    for (let x = lundi; x <= dimanche; x = D.ajouterJours(x, 1)) {
      const j = parJour.get(D.iso(x));
      const exam = S.plan.examens.find((e) => D.memeJour(e.date, x));
      const cls = ["case"];
      if (!j && !exam) cls.push("vide");
      if (j && j.conge) cls.push("conge");
      if (exam) cls.push("examen");
      if (D.memeJour(x, d)) cls.push("auj");
      if (x < d) cls.push("passe");
      let contenu = "";
      if (exam) contenu += `<div class="mini ex" style="--c:${couleur(exam.slug)};background:${couleur(exam.slug)}">EXAMEN ${esc(D.PAR_SLUG[exam.slug].court)}</div>`;
      if (j && j.conge) contenu += `<div class="tag">Congé</div>`;
      else if (j) for (const b of j.blocs) {
        const t = brut(b.texte);
        if (!t || /^EXAMEN/i.test(t.replace(/^\W+/, ""))) continue;
        const s = D.matieresDans(t);
        const c = s.length === 1 ? couleur(s[0]) : "var(--texte-3)";
        contenu += `<div class="mini" style="--c:${c}" title="${esc(b.nom + " : " + t)}">${esc(t)}</div>`;
      }
      const attr = j || exam ? ` onclick="location.hash='#/jour/${D.iso(x)}'"` : "";
      h += `<div class="${cls.join(" ")}" style="--c:${exam ? couleur(exam.slug) : "transparent"}"${attr}><div class="num"><span>${x.getDate()}${x.getDate() === 1 || D.memeJour(x, lundi) ? " " + D.MOIS_COURTS[x.getMonth()] : ""}</span>${j && j.phase ? `<span class="tag">${esc((j.phase.match(/Phase\s*\d/) || [""])[0].replace("Phase ", "P"))}</span>` : ""}</div>${contenu}</div>`;
    }
    h += `</div>`;
    // Blocs prévus par matière
    const compte = {};
    for (const j of S.plan.jours) for (const b of j.blocs) {
      if (/bloc s|soir/i.test(b.nom)) continue;
      for (const s of D.matieresDans(b.texte)) compte[s] = (compte[s] || 0) + 1;
    }
    h += `<h2 class="titre-zone">Blocs de jour prévus par matière <small>blocs M et A, matin et après-midi (tests, construction, examens blancs, consolidation)</small></h2>`;
    h += `<div class="carte">${UI.barres(D.MATIERES.map((m) => ({ lib: m.court, v: compte[m.slug] || 0, couleur: m.couleur })), { hauteur: 150, titre: "blocs par matière" })}</div>`;
    h += `<h2 class="titre-zone">Le plan complet <small>plan.md</small></h2>` + docHTML(S, S.docs["plan.md"], "plan.md", { sansToc: true });
    return h;
  }

  function jour(S, isoDate) {
    const d = D.depuisIso(isoDate);
    if (!d) return UI.vide("Date invalide.");
    const j = S.plan.jours.find((x) => D.memeJour(x.date, d));
    const ex = S.plan.examens.find((e) => D.memeJour(e.date, d));
    let h = `<div class="entete"><div><div class="surtitre"><a href="#/planning?vue=${window.innerWidth < 680 ? "mois" : "semaine"}">← ${window.innerWidth < 680 ? "Mois" : "Planning"}</a> · ${esc(j ? j.phase : "")}</div><h1>${esc(D.longue(d).replace(/^./, (c) => c.toUpperCase()))}</h1>
      <div class="sous">${UI.jRestants(D.ecartJours(D.aujourdhui(), d))}</div></div>
      <div class="ligne"><a class="btn" href="#/planning?vue=phases">Phases</a><a class="btn" href="#/jour/${D.iso(D.ajouterJours(d, -1))}">← Veille</a><a class="btn" href="#/jour/${D.iso(D.ajouterJours(d, 1))}">Lendemain →</a></div></div>`;
    if (ex) h += `<div class="alerte-boite mal"><strong>EXAMEN : ${esc(D.PAR_SLUG[ex.slug].nom)}</strong> ${esc(ex.heure)} · ${esc(ex.duree)} · coef ${ex.coef}</div>`;
    const tl = A.journee(S, d);
    if (j && j.conge) h += `<div class="carte"><h3>Congé.</h3>Repos complet.</div>`;
    else if (tl) h += detailDuJour(S, j) + tl;
    else if (!ex) h += UI.vide("Pas de ligne dans plan.md pour ce jour.");
    const exVeille = S.plan.examens.find((e) => D.ecartJours(d, e.date) === 1);
    if (exVeille) h += `<div class="alerte-boite att"><strong>Veille d'examen (${esc(D.PAR_SLUG[exVeille.slug].nom)}).</strong> ${esc(MATERIEL[exVeille.slug])}</div>`;
    return h;
  }

  // ---------- Documents Markdown (avec table des matières et liens) ----------
  function masquerReserve(texte) {
    // Sections « pour Claude seulement » (anciens examens) masquées avant la phase 3.
    if (D.aujourdhui() >= DEBUT_PHASE3) return texte;
    const lignes = String(texte).split("\n");
    const out = [];
    let saut = 0;
    for (const l of lignes) {
      const m = l.match(/^(#{1,6})\s+(.*)$/);
      if (saut && m && m[1].length <= saut) saut = 0;
      if (saut) continue;
      if (m && /pour Claude seulement/i.test(m[2])) {
        saut = m[1].length;
        out.push(l, "", "> 🔒 Section réservée à Claude (anciens examens). Elle s'affiche à partir du 04.01, au début de la phase 3 : un examen déjà vu ne mesure plus rien.", "");
        continue;
      }
      out.push(l);
    }
    return out.join("\n");
  }

  function docHTML(S, texte, chemin, opts = {}) {
    if (texte === null || texte === undefined) return UI.vide("Fichier introuvable : " + chemin);
    const r = rendre(opts.masquer ? masquerReserve(texte) : texte);
    const toc = r.titres.filter((t) => t.niveau >= 2 && t.niveau <= 3);
    const corps = `<div class="doc" data-chemin="${esc(chemin)}">${r.html}</div>`;
    if (opts.sansToc || toc.length < 4) return corps;
    return `<div class="doc-mise">${corps}<nav class="toc"><div class="t">Sur cette page</div>${toc.map((t) => `<a class="n${t.niveau}" href="javascript:void(0)" data-ancre="${esc(t.id)}">${esc(t.texte)}</a>`).join("")}</nav></div>`;
  }

  function doc(S, chemin) {
    const texte = S.docs[chemin];
    const lien = chemin.split("/").slice(0, -1).join("/");
    return `<div class="entete"><div><div class="surtitre">${esc(lien || "racine du projet")}</div><h1>${esc(chemin.split("/").pop())}</h1></div></div>` + docHTML(S, texte, chemin, { masquer: true });
  }

  function documents(S) {
    const groupes = {};
    for (const f of S.fichiers) {
      const p = f.chemin.split("/");
      const g = p[0] === "matieres" ? (D.PAR_SLUG[p[1]] ? D.PAR_SLUG[p[1]].nom : p[1]) : p.length === 1 ? "Racine du projet" : p[0];
      (groupes[g] = groupes[g] || []).push(f);
    }
    let h = `<div class="entete"><div><div class="surtitre">Tous les fichiers .md</div><h1>Documents</h1><div class="sous">Les fichiers du projet, lus en direct. Claude les met à jour ; la plateforme se rafraîchit seule.</div></div></div><div class="grille g2">`;
    for (const [g, fs] of Object.entries(groupes)) {
      h += `<div class="carte"><h3>${esc(g)}</h3>${fs.map((f) => `<div class="ligne espace petit" style="padding:3px 0"><a href="#/doc/${esc(f.chemin)}">${esc(f.chemin.replace(/^matieres\/[^/]+\//, ""))}</a><span class="muet">${new Date(f.modifie * 1000).toLocaleDateString("fr-CH")}</span></div>`).join("")}</div>`;
    }
    return h + `</div>`;
  }

  // ---------- MATIÈRE ----------
  function fichesDe(S, slug) {
    return S.fichiers.filter((f) => f.chemin.startsWith(`matieres/${slug}/fiches/`)).map((f) => {
      const t = S.docs[f.chemin] || "";
      const titre = (t.match(/^#\s+(.*)$/m) || [null, f.chemin.split("/").pop().replace(/\.md$/, "")])[1];
      const num = (f.chemin.split("/").pop().match(/\d+/) || [null])[0];
      return { chemin: f.chemin, titre: brut(titre), numero: num !== null ? String(+num) : null };
    });
  }
  function paquetsDe(S, slug) { return S.paquets.filter((p) => p.slug === slug); }

  function matiere(S, slug, onglet) {
    const m = D.PAR_SLUG[slug];
    if (!m) return UI.vide("Matière inconnue.");
    const d = D.aujourdhui();
    const ex = examenDe(S, slug);
    const vue = S.progres.vue[slug] || {};
    const chap = S.progres.chapitres[slug] || [];
    const fiches = fichesDe(S, slug);
    const paquets = paquetsDe(S, slug);
    const exos = S.journal.filter((s) => s.type === "exercice" && s.matiere === slug);
    const ebs = S.journal.filter((s) => s.type === "examen-blanc" && s.matiere === slug);
    const aExercices = S.docs[`matieres/${slug}/exercices.md`];
    const aDiag = S.docs[`matieres/${slug}/diagnostic.md`];
    onglet = onglet || "chapitres";
    const n = ex ? D.ecartJours(d, ex.date) : null;

    let h = `<div class="entete" style="--c:${m.couleur}"><div><div class="surtitre" style="color:${m.couleur}">${esc(m.code)}${ex ? " · coefficient " + ex.coef : ""}</div><h1>${esc(m.nom)}</h1>
      <div class="sous">${ex ? `Examen ${esc(D.longue(ex.date))}, ${esc(ex.heure)} · ${esc(ex.duree)} · <strong>${n > 0 ? "J−" + n : n === 0 ? "aujourd'hui" : "passé"}</strong>` : ""}</div></div>
      <div class="ligne"><a class="btn prim" href="#/outils/exercice?m=${slug}">Chrono exercice</a><a class="btn" href="#/outils/examen?m=${slug}">Examen blanc</a></div></div>`;

    // Résumé chiffré
    const moyNiv = chap.length ? chap.reduce((s, c) => s + (c.niveau || 0), 0) / chap.length : 0;
    const seuls = exos.filter(reussiSeul).length;
    const dus = chap.filter((c) => c.prochaine && D.ecartJours(c.prochaine, d) >= 0).length;
    h += `<div class="grille g3" style="--c:${m.couleur}">
      <div class="carte"><div class="surtitre">Note estimée</div><div class="grosse-note">${esc(vue.estimee || "—")}</div><div class="petit muet" style="margin-top:6px">Diagnostic : ${esc(vue.diagnostic || "—")} · ${(vue.ebNoms || []).map((x, i) => `${esc(x)} : ${esc(vue.eb[i] || "—")}`).join(" · ")}</div><div class="petit" style="margin-top:4px">Prête : <strong>${esc(vue.prete || "Non")}</strong> <span class="muet">(critère : ≥ 5,5 sur deux anciens examens en conditions réelles)</span></div></div>
      <div class="carte"><div class="surtitre">Chapitres</div><div class="grosse-note">${moyNiv.toFixed(1)}<small class="petit muet"> / 4 de niveau moyen · ${chap.filter((c) => c.niveau === 4).length} / ${chap.length} prouvés</small></div>
        <div class="barre-prog" style="margin-top:10px">${[0, 1, 2, 3, 4].map((k) => { const c = chap.filter((x) => (x.niveau || 0) === k).length; return c ? `<span style="width:${(100 * c) / chap.length}%;background:color-mix(in srgb, ${m.couleur} ${15 + k * 21}%, var(--surface-2))" title="niveau ${k} : ${c}"></span>` : ""; }).join("")}</div>
        <div class="petit muet" style="margin-top:6px">${chap.length} chapitres · ${dus} à revoir aujourd'hui</div></div>
      <div class="carte"><div class="surtitre">Exercices enregistrés</div><div class="grosse-note">${exos.length}</div><div class="petit muet" style="margin-top:6px">${seuls} réussis seul · ${exos.filter((e) => e.aide === "solution").length} avec solution · ${ebs.length} examen(s) blanc(s)</div></div>
    </div>`;

    const tabs = [
      ["chapitres", "Chapitres", chap.length],
      ["fiches", "Fiches", fiches.length],
      ["exercices", "Exercices A/B/C", aExercices ? "" : 0],
      ["diagnostic", "Diagnostic", aDiag ? "" : 0],
      ["cartes", "Flashcards", paquets.reduce((s, p) => s + p.cartes.length, 0)],
      ["examen", "Examen et index", ""],
      ["journal", "Mes résultats", exos.length + ebs.length],
    ];
    h += `<div class="onglets" style="--c:${m.couleur}">${tabs.map(([k, t, c]) => `<a href="#/matiere/${slug}/${k}" class="${onglet === k ? "actif" : ""}">${t}${c !== "" ? `<span class="n">${c}</span>` : ""}</a>`).join("")}</div>`;

    if (onglet === "chapitres") {
      h += `<div class="table-wrap"><table><thead><tr><th>Chapitre</th><th>Travaillé</th><th>Niveau</th><th>Dernier test</th><th>Prochaine révision</th><th>Fiche</th><th>Exercices (seul / total)</th></tr></thead><tbody>`;
      for (const c of chap) {
        const sesFiches = fiches.filter((f) => f.numero !== null && f.numero === c.numero);
        const ex2 = exos.filter((e) => e.chapitre === c.nom);
        const du = c.prochaine && D.ecartJours(c.prochaine, d) >= 0;
        h += `<tr class="${du ? "du" : ""}"><td>${esc(c.nom)}</td><td style="white-space:nowrap">${coches(S, slug, c)}</td><td style="--c:${m.couleur};white-space:nowrap">${UI.niveau(c.niveau, slug)}</td><td class="petit">${esc(c.dernier || "—")}</td>
          <td class="petit">${c.prochaine ? `${esc(D.jm(c.prochaine))} ${du ? '<span class="etiq att">due</span>' : `<span class="muet">${UI.jRestants(D.ecartJours(d, c.prochaine))}</span>`}` : '<span class="muet">—</span>'}</td>
          <td>${sesFiches.length ? sesFiches.map((f) => `<a href="#/fiche/${esc(f.chemin)}" title="${esc(f.titre)}">${sesFiches.length > 1 ? esc((f.titre.match(/^\d+[a-z]?/) || ["ouvrir"])[0]) : "ouvrir"}</a>`).join(" · ") : '<span class="muet">—</span>'}</td>
          <td class="tnum">${ex2.length ? `${ex2.filter(reussiSeul).length} / ${ex2.length}` : '<span class="muet">—</span>'}</td></tr>`;
      }
      h += `</tbody></table></div><p class="petit muet"><strong>Travaillé</strong> : une coche verte par jour où tu as travaillé le chapitre. Elle vient toute seule quand tu coches un exercice ; touche + si tu as fait autre chose (la fiche, par exemple). Elle ne dit pas que le chapitre est maîtrisé : ça, c'est le niveau.</p><p class="petit muet">Niveaux : ${UI.NIVEAUX.map(esc).join(" · ")}. Source : progres.md (mis à jour par Claude d'après tes résultats mesurés, jamais d'après une impression).</p>`;
    } else if (onglet === "fiches") {
      h += fiches.length
        ? `<div class="alerte-boite info"><strong>Une fiche se vérifie, elle ne se lit pas en premier.</strong> Ouvre-la : elle commence masquée, le temps de ton écriture de mémoire.</div>${listeFiches(fiches)}`
        : UI.vide("Pas encore de fiche pour cette matière.", "Claude prépare une fiche par chapitre avant le 18.12 (dossier <code>matieres/" + slug + "/fiches/</code>). Elle apparaîtra ici automatiquement.");
    } else if (onglet === "exercices") {
      h += aExercices ? exosCochables(S, docHTML(S, aExercices, `matieres/${slug}/exercices.md`), slug) : UI.vide("Classement A/B/C pas encore fait.", "Claude le prépare avant le 18.12 (<code>matieres/" + slug + "/exercices.md</code>). A = indispensables (types d'examen), B = importants, C = bonus. Au point d'étape de mi-bloc, on abandonne les C, puis les B ; tous les A sont faits.");
    } else if (onglet === "diagnostic") {
      h += aDiag ? docHTML(S, aDiag, `matieres/${slug}/diagnostic.md`) : UI.vide("Test de diagnostic pas encore préparé.", "Il sera prêt avant le 19.12 (<code>matieres/" + slug + "/diagnostic.md</code>) : des exercices des séries, à froid, sans aide.");
    } else if (onglet === "cartes") {
      h += paquets.length ? listePaquets(S, paquets) : UI.vide("Pas encore de flashcards.", "Fichier au format <code>Q: …</code> / <code>R: …</code> dans <code>matieres/" + slug + "/cartes/</code>.");
    } else if (onglet === "examen") {
      h += docHTML(S, S.docs[`matieres/${slug}/index.md`], `matieres/${slug}/index.md`, { masquer: true });
    } else if (onglet === "journal") {
      h += tableJournal(S, S.journal.filter((s) => s.matiere === slug));
    }
    return h;
  }

  // ---------- FICHE (récupération d'abord) ----------
  function fiche(S, chemin, revele) {
    const t = S.docs[chemin];
    if (t === undefined || t === null) return UI.vide("Fiche introuvable : " + chemin);
    const slug = chemin.split("/")[1];
    const m = D.PAR_SLUG[slug];
    const titre = brut((t.match(/^#\s+(.*)$/m) || [null, chemin])[1]);
    const trous = window.FEUILLE.aTrous(t);
    const feuille = window.FEUILLE.html(t, chemin, m ? m.nom : slug, !revele);
    const outils = `<button class="btn" data-action="feuille-comparer">Comparer côte à côte</button><button class="btn" data-action="feuille-zoom">Agrandir</button><button class="btn" data-action="feuille-imprimer">Imprimer / PDF</button>`;
    let h = `<div class="entete hors-feuille"><div><div class="surtitre"><a href="#/fiches/m/${slug}">← Fiches · ${esc(m ? m.nom : slug)}</a></div><h1>${esc(titre)}</h1></div></div>`;
    if (!revele) {
      h += `<div class="voile hors-feuille">
        <div class="consigne">Étape 1 · Écriture de mémoire (10 min), sans rien regarder</div>
        <p class="muet" style="margin-top:4px">${trous ? "Écris le contenu de chaque trou directement ici au stylet, ou sur une feuille, section par section. Pour les grands trous : l'idée complète, pas les mots exacts. ♥ = par cœur." : `Voici ta fiche, vidée : remplis chaque cadre, <strong>à la même place</strong> sur ta feuille. Définitions, théorèmes <strong>avec leurs hypothèses exactes</strong>, méthodes, pièges.`}</p>
        <div class="ligne" style="margin-top:12px">
          <button class="btn" data-action="minuteur" data-min="10">Lancer 10 min</button>
          <span id="minuteurFiche" class="chrono-moyen tnum"></span>${feuille ? outils : ""}
          <span style="flex:1"></span>
          <a class="btn prim" href="#/fiche/${esc(chemin)}?voir=1">J'ai fini d'écrire : afficher la fiche</a>
        </div>
      </div>`;
      if (feuille) h += `<div class="f-zone">${feuille}</div>`;
      h += `<p class="petit muet hors-feuille">Chapitre presque entièrement oublié ? Exception prévue : 15 à 20 min de lecture de la fiche, puis directement les exercices. <a href="#/fiche/${esc(chemin)}?voir=1">Afficher quand même</a>.</p>`;
    } else {
      h += `<div class="alerte-boite info hors-feuille"><strong>Étape 2 · Vérification (10 min).</strong> Compare avec ta feuille, ${trous ? "trou par trou (réponses en bleu)" : "cadre par cadre"}. Note précisément ce qui manque ou est faux : c'est la liste de ta relecture ciblée (20 min maximum, seulement ces passages), puis les exercices.</div>`;
      h += feuille ? `<div class="ligne hors-feuille"><a class="btn" href="#/fiche/${esc(chemin)}">Cacher le contenu</a>${outils}${trous ? "" : `<a class="btn" href="#/doc/${esc(chemin)}">Version texte</a>`}</div><div class="f-zone">${feuille}</div>` : docHTML(S, t, chemin);
    }
    return h;
  }

  // ---------- PROGRÈS ----------
  function progres(S) {
    const d = D.aujourdhui();
    const exos = S.journal.filter((s) => s.type === "exercice");
    let h = `<div class="entete"><div><div class="surtitre">progres.md + journal</div><h1>Progrès</h1><div class="sous">Seule la performance mesurée compte : exercices sans notes, chronométrés, corrigés selon un barème strict.</div></div></div>`;
    // Moyenne pondérée
    let sc = 0, sn = 0, manque = [];
    for (const m of D.MATIERES) {
      const v = S.progres.vue[m.slug] || {};
      const ex = examenDe(S, m.slug);
      if (v.noteEstimee !== null && v.noteEstimee !== undefined && ex) { sc += ex.coef; sn += ex.coef * v.noteEstimee; } else manque.push(m.court);
    }
    h += `<div class="grille g3">
      <div class="carte"><div class="surtitre">Moyenne pondérée estimée</div><div class="grosse-note">${sc ? (sn / sc).toFixed(2) : "—"}</div><div class="petit muet" style="margin-top:6px">${sc ? `sur ${sc} coefficients sur 29` : "aucune note mesurée"}${manque.length && sc ? ` · sans ${esc(manque.join(", "))}` : ""}</div></div>
      <div class="carte"><div class="surtitre">Exercices enregistrés</div><div class="grosse-note">${exos.length}</div><div class="petit muet" style="margin-top:6px">${exos.filter(reussiSeul).length} réussis seul (${exos.length ? Math.round((100 * exos.filter(reussiSeul).length) / exos.length) : 0} %)</div></div>
      ${(() => { const c = calibration(exos.slice(-30)); return `<div class="carte"><div class="surtitre">Calibration (30 derniers)</div><div class="grosse-note">${c.n ? (c.ecart > 0 ? "+" : "") + Math.round(c.ecart) + " pts" : "—"}</div><div class="petit muet" style="margin-top:6px">${c.n ? `confiance ${Math.round(c.conf)} % · réussite seul ${Math.round(c.reussite)} %. ${c.ecart > 15 ? "<strong style='color:var(--att)'>Trop confiant.</strong>" : c.ecart < -15 ? "Sous-confiant." : "Bien calibré."}` : "Indique ta confiance avant chaque exercice."}</div></div>`; })()}
    </div>`;
    // Tableau des matières
    h += `<h2 class="titre-zone">Par matière <small>chapitres prouvés (niveau 4 : exercice nouveau, seul, à froid, à J+3) : ${D.MATIERES.reduce((s, m) => s + (S.progres.chapitres[m.slug] || []).filter((c) => c.niveau === 4).length, 0)} / ${D.MATIERES.reduce((s, m) => s + (S.progres.chapitres[m.slug] || []).length, 0)} · objectif : ≥ 5,5 sur deux examens blancs différents avant chaque examen</small></h2><div class="table-wrap"><table><thead><tr><th>Matière</th><th>Examen</th><th>Diagnostic</th><th>Examens blancs</th><th>Note estimée</th><th>Prête ?</th><th>Niveau moyen</th><th>Exercices (seul / total)</th></tr></thead><tbody>`;
    for (const m of D.MATIERES) {
      const v = S.progres.vue[m.slug] || {};
      const ex = examenDe(S, m.slug);
      const ch = S.progres.chapitres[m.slug] || [];
      const e2 = exos.filter((e) => e.matiere === m.slug);
      const moy = ch.length ? ch.reduce((s, c) => s + (c.niveau || 0), 0) / ch.length : 0;
      h += `<tr class="clic" onclick="location.hash='#/matiere/${m.slug}'"><td>${UI.puce(m.slug, m.nom)}</td><td class="petit">${ex ? esc(D.jm(ex.date)) + " · J−" + Math.max(0, D.ecartJours(d, ex.date)) : ""}</td><td>${esc(v.diagnostic || "—")}</td><td class="petit">${(v.eb || []).map((x) => esc(x || "—")).join(" · ")}</td><td><strong>${esc(v.estimee || "—")}</strong></td><td>${/oui/i.test(v.prete || "") ? '<span class="etiq ok">Oui</span>' : '<span class="etiq">Non</span>'}</td>
        <td style="min-width:120px"><div class="barre-prog"><span style="width:${(moy / 4) * 100}%;background:${m.couleur}"></span></div><span class="petit muet">${moy.toFixed(1)} / 4</span></td><td class="tnum">${e2.filter(reussiSeul).length} / ${e2.length}</td></tr>`;
    }
    h += `</tbody></table></div>`;
    // Niveau d'aide par matière
    h += `<h2 class="titre-zone">Niveau d'aide des exercices <small>seul compte comme réussi ; le reste revient dans la répétition espacée</small></h2><div class="carte">`;
    const coulAide = { seul: "var(--ok)", "indice 1": "color-mix(in srgb, var(--att) 55%, var(--surface-2))", "indice 2": "var(--att)", "indice 3": "color-mix(in srgb, var(--att) 60%, var(--mal))", solution: "var(--mal)" };
    for (const m of D.MATIERES) {
      const e2 = exos.filter((e) => e.matiere === m.slug);
      h += `<div class="ligne" style="margin:6px 0"><div style="width:150px">${UI.puce(m.slug)}</div><div class="barre-prog" style="flex:1;height:14px">${D.AIDES.map((a) => { const c = e2.filter((e) => e.aide === a).length; return c ? `<span style="width:${(100 * c) / e2.length}%;background:${coulAide[a]}" title="${a} : ${c}"></span>` : ""; }).join("")}</div><div class="petit tnum muet" style="width:60px;text-align:right">${e2.length}</div></div>`;
    }
    h += `<div class="legende petit" style="margin-bottom:0">${D.AIDES.map((a) => `<span class="ligne" style="gap:5px"><span style="width:10px;height:10px;border-radius:2px;background:${coulAide[a]}"></span>${a}</span>`).join("")}</div></div>`;
    // Activité sur 21 jours
    const jours = [];
    for (let k = 20; k >= 0; k--) {
      const x = D.ajouterJours(d, -k);
      const lst = exos.filter((e) => e.date === D.iso(x));
      jours.push({ lib: String(x.getDate()), v: lst.length, titre: `${D.jm(x)} : ${lst.length} exercice(s), ${lst.filter(reussiSeul).length} seul`, couleur: "var(--texte-2)" });
    }
    h += `<h2 class="titre-zone">Exercices par jour <small>21 derniers jours</small></h2><div class="carte">${UI.barres(jours, { hauteur: 150, titre: "exercices par jour" })}</div>`;
    // Calibration par tranche
    const tranches = [[0, 20], [20, 40], [40, 60], [60, 80], [80, 101]];
    h += `<h2 class="titre-zone">Calibration <small>pour chaque tranche de confiance annoncée : part réussie seul</small></h2><div class="carte"><div class="table-wrap" style="margin:0"><table><thead><tr><th>Confiance annoncée</th><th>Exercices</th><th>Réussis seul</th><th>Écart</th></tr></thead><tbody>${tranches.map(([a, b]) => {
      const l = exos.filter((e) => e.confiance !== undefined && e.confiance !== "" && +e.confiance >= a && +e.confiance < b);
      const r = l.length ? (100 * l.filter(reussiSeul).length) / l.length : null;
      const mil = (a + Math.min(b, 100)) / 2;
      return `<tr><td>${a}-${Math.min(b, 100)} %</td><td class="tnum">${l.length}</td><td class="tnum">${r === null ? "—" : Math.round(r) + " %"}</td><td>${r === null ? "" : r < mil - 20 ? '<span class="etiq att">trop confiant</span>' : r > mil + 20 ? '<span class="etiq">sous-confiant</span>' : '<span class="etiq ok">ok</span>'}</td></tr>`;
    }).join("")}</tbody></table></div></div>`;
    // Examens blancs
    const ebs = S.journal.filter((s) => s.type === "examen-blanc");
    if (ebs.length) {
      h += `<h2 class="titre-zone">Examens blancs enregistrés</h2><div class="table-wrap"><table><thead><tr><th>Date</th><th>Matière</th><th>Épreuve</th><th>Points</th><th>Note approx.</th><th>Gestion du temps</th></tr></thead><tbody>${ebs.map((e) => `<tr><td>${esc(e.date || "")}</td><td>${UI.puce(e.matiere)}</td><td>${esc(e.epreuve || "")}</td><td class="tnum">${e.total_obtenu ?? "?"} / ${e.total_max ?? "?"} (${e.pct !== undefined ? Math.round(e.pct * 100) : "?"} %)</td><td><strong>${e.note_approx ?? "—"}</strong></td><td class="petit">${esc(e.analyse_temps || "")}</td></tr>`).join("")}</tbody></table></div>`;
    }
    h += `<h2 class="titre-zone">progres.md <small>source de vérité, tenue par Claude</small></h2>` + docHTML(S, S.docs["progres.md"], "progres.md", { sansToc: true });
    return h;
  }

  // ---------- ERREURS ----------
  function erreurs(S) {
    const d = D.aujourdhui();
    const ouvertes = S.erreurs.filter((e) => e.ouverte);
    let h = `<div class="entete"><div><div class="surtitre">erreurs.md</div><h1>Carnet d'erreurs</h1><div class="sous">Une erreur n'est close qu'après <strong>deux réussites espacées</strong> (deux jours différents) sur un exercice du même type, seul et sans notes. Rien à refaire à part : les bons exercices sont déjà dans tes blocs, marqués « erreur n° … ».</div></div></div>`;
    h += `<div class="grille g3"><div class="carte"><div class="surtitre">Ouvertes</div><div class="grosse-note">${ouvertes.length}</div></div>
      <div class="carte"><div class="surtitre">Ouvertes, déjà 1 réussite sur 2</div><div class="grosse-note">${ouvertes.filter((e) => +e.reussites >= 1).length}</div></div>
      <div class="carte"><div class="surtitre">Closes</div><div class="grosse-note">${S.erreurs.length - ouvertes.length}</div></div></div>`;
    if (!S.erreurs.length) {
      h += `<div style="margin-top:16px">${UI.vide("Le carnet est vide pour l'instant.", "Claude y note chaque erreur avec sa cause pendant les corrections. Causes : concept · calcul · lecture · méthode · rédaction · temps.")}</div>`;
      return h;
    }
    const causes = {};
    for (const e of S.erreurs) for (const c of (e.cause || "?").split(/[,;/]/)) { const k = c.trim().toLowerCase() || "?"; causes[k] = (causes[k] || 0) + 1; }
    h += `<h2 class="titre-zone">Causes les plus fréquentes</h2><div class="carte">${UI.barres(Object.entries(causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ lib: k, v })), { hauteur: 140, titre: "causes" })}</div>`;
    const tri = S.erreurs.slice().sort((a, b) => (b.ouverte - a.ouverte) || (a.num - b.num));
    h += `<h2 class="titre-zone">Toutes les erreurs</h2><div class="table-wrap"><table><thead><tr><th>#</th><th>Matière</th><th>Chapitre</th><th>Erreur</th><th>Cause</th><th>Se règle avec</th><th>Réussites</th><th>Statut</th></tr></thead><tbody>${tri.map((e) => {
      return `<tr><td>${esc(e.num)}</td><td>${UI.puce(e.slug, e.matiere)}</td><td class="petit">${esc(e.chapitre)}</td><td>${MD.inline(e.erreur)}<div class="petit muet">${MD.inline(e.source)}</div></td><td><span class="etiq">${esc(e.cause)}</span></td><td class="petit">${e.avec ? MD.inline(e.avec) : e.retest ? esc(D.jm(e.retest)) : "—"}</td><td>${esc(e.reussites)}</td><td>${e.ouverte ? '<span class="etiq mal">ouverte</span>' : '<span class="etiq ok">close</span>'}</td></tr>`;
    }).join("")}</tbody></table></div>`;
    return h;
  }

  // ---------- FLASHCARDS ----------
  const nb = (n) => `${n} carte${n > 1 ? "s" : ""}`;
  const groupeCarte = (S, c) => { const e = S.cartesEtat[c.id]; return !e ? "nouv" : e.boite >= 4 ? "su" : "cours"; };
  function nomDossier(slug) { return D.PAR_SLUG[slug] ? D.PAR_SLUG[slug].nom : "Toutes les matières"; }
  function listePaquets(S, paquets) {
    return `<div class="grille g2">${paquets.map((p) => `<a class="carte cliquable paquet" href="#/cartes/p/${esc(p.chemin)}"><h3>${esc(p.titre.replace(/^[^·]*·\s*/, ""))}</h3><div class="petit muet">${nb(p.cartes.length)}</div></a>`).join("")}</div>`;
  }
  // Un dossier par matière ; s'il ne contient qu'un paquet, il l'ouvre directement.
  function cartes(S) {
    let h = `<div class="entete"><div><h1>Flashcards</h1></div></div>`;
    const dures = [];
    for (const p of S.paquets) for (const c of p.cartes) { const e = S.cartesEtat[c.id]; if (e && (e.ratees || 0) >= ECHECS_ALERTE && e.boite < 3) dures.push([p, c]); }
    if (dures.length) h += `<div class="alerte-boite"><strong>${nb(dures.length)} ratée(s) ${ECHECS_ALERTE} jours ou plus.</strong> Demande à Claude de les réécrire ou de les couper en deux :<ul>${dures.map(([p, c]) => `<li class="doc">${UI.puce(p.slug)} ${MD.rendre(c.q).html}</li>`).join("")}</ul></div>`;
    if (!S.paquets.length) return h + UI.vide("Aucune flashcard pour l'instant.");
    const slugs = D.MATIERES.map((m) => m.slug).concat([...new Set(S.paquets.map((p) => p.slug))].filter((s) => !D.PAR_SLUG[s]));
    return h + `<div class="dossiers">${slugs.map((slug) => {
      const ps = paquetsDe(S, slug);
      if (!ps.length) return "";
      const lst = ps.flatMap((p) => p.cartes);
      return `<a class="dossier" style="--c:${couleur(slug)}" href="${ps.length > 1 ? "#/cartes/m/" + esc(slug || "autres") : "#/cartes/p/" + esc(ps[0].chemin)}"><div class="dossier-corps"><h3>${esc(nomDossier(slug))}</h3><div class="petit muet">${nb(lst.length)}${ps.length > 1 ? ` · ${ps.length} paquets` : ""}</div></div></a>`;
    }).join("")}</div>`;
  }
  function dossierCartes(S, slug) {
    const ps = D.PAR_SLUG[slug] ? paquetsDe(S, slug) : S.paquets.filter((p) => !D.PAR_SLUG[p.slug]);
    return `<div class="entete"><div><div class="surtitre"><a href="#/cartes">← Flashcards</a></div><h1>${esc(nomDossier(slug))}</h1></div></div>` + (ps.length ? listePaquets(S, ps) : UI.vide("Aucune flashcard dans cette matière."));
  }
  // ---------- FICHES : mêmes dossiers que les flashcards (20.12) ----------
  function listeFiches(l) {
    return `<div class="grille g2">${l.map((f) => `<a class="carte cliquable paquet" href="#/fiche/${esc(f.chemin)}"><h3 style="margin:0">${esc(f.titre)}</h3></a>`).join("")}</div>`;
  }
  function fiches(S) {
    const l = D.MATIERES.map((m) => [m, fichesDe(S, m.slug).length]).filter(([, n]) => n);
    return `<div class="entete"><div><h1>Fiches</h1></div></div>` + (l.length ? `<div class="dossiers">${l.map(([m, n]) => `<a class="dossier" style="--c:${m.couleur}" href="#/fiches/m/${esc(m.slug)}"><div class="dossier-corps"><h3>${esc(m.nom)}</h3><div class="petit muet">${n} fiche${n > 1 ? "s" : ""}</div></div></a>`).join("")}</div>` : UI.vide("Aucune fiche pour l'instant."));
  }
  function dossierFiches(S, slug) {
    const l = fichesDe(S, slug);
    return `<div class="entete"><div><div class="surtitre"><a href="#/fiches">← Fiches</a></div><h1>${esc(nomDossier(slug))}</h1></div></div>` + (l.length ? listeFiches(l) : UI.vide("Aucune fiche dans cette matière."));
  }
  // Sous la carte : toutes les cartes du paquet, question à gauche, réponse à droite.
  function listeCartes(S, p) {
    let h = `<h2 class="titre-zone">Cartes de ce paquet (${p.cartes.length})</h2>`;
    for (const [g, titre] of [["cours", "En cours"], ["nouv", "Pas encore vues"], ["su", "Maîtrisées"]]) {
      const l = p.cartes.filter((c) => groupeCarte(S, c) === g);
      if (l.length) h += `<h3 class="fc-groupe">${titre} (${l.length})</h3>` + l.map((c) => `<div class="fc-ligne"><div class="doc">${MD.rendre(c.q).html}</div><div class="doc">${MD.rendre(c.r).html}${c.n ? `<div class="n-carte">${MD.rendre(c.n).html}</div>` : ""}</div></div>`).join("");
    }
    return h;
  }

  // ---------- MÉTHODE ----------
  function methode(S) {
    let h = `<div class="entete"><div><div class="surtitre">CLAUDE.md</div><h1>La méthode</h1><div class="sous">Les règles du système, en entier. Les six à garder en tête :</div></div></div>`;
    const regles = [
      ["Tester avant de relire", "Chaque session commence par un test de mémoire. Relire passivement n'est jamais la méthode principale."],
      ["La règle des indices", "8 min seul (en écrivant quelque chose), puis indice 1 ; +5 min → indice 2 ; +5 → indice 3 ; +5 → solution, que tu refais seul tout de suite."],
      ["Seul veut dire seul", "Un exercice où tu as regardé la correction, même brièvement, n'est pas « seul »."],
      ["A, puis B, puis C", "Point d'étape à mi-bloc : en retard → on abandonne les C, puis les B. Tous les A sont faits."],
      ["Confiance avant chaque exercice", "0 à 100 %. Un écart régulier (trop confiant) est un signal d'alarme."],
      ["Sommeil et sport", "8 h de sommeil, sport tous les jours, fin du travail à 21 h. Au-delà de 8-9 h de travail concentré, on ne gagne rien."],
    ];
    h += `<div class="grille g3">${regles.map(([t, x], i) => `<div class="carte"><div class="surtitre">${i + 1}</div><h3>${esc(t)}</h3><div class="petit" style="color:var(--texte-2)">${esc(x)}</div></div>`).join("")}</div>`;
    h += `<h2 class="titre-zone">Le texte complet</h2>` + docHTML(S, S.docs["CLAUDE.md"], "CLAUDE.md");
    return h;
  }

  // ---------- PROMPT POUR UN AUTRE LLM (prompt-llm.md) ----------
  function prompt(S) {
    const texte = S.docs["prompt-llm.md"];
    const h = `<div class="entete"><div><div class="surtitre">Si Claude n'est pas disponible</div><h1>Prompt pour un autre LLM</h1></div></div>`;
    if (!texte) return h + UI.vide("Le prompt n'est pas encore sur cet appareil.", "Synchronise l'application, puis reviens ici.");
    return h + `<p><button type="button" class="btn prim grand" data-action="copier-prompt">Copier le prompt</button></p><div class="page-prompt">` + docHTML(S, texte.replace(/^#\s.*\n/, ""), "prompt-llm.md", { masquer: true }) + `</div>`;
  }

  // ---------- JOURNAL ----------
  function tableJournal(S, lst) {
    lst = lst.filter((s) => s.type !== "travail"); // ronds et coches : visibles dans les pages de matière
    if (!lst.length) return UI.vide("Aucune saisie pour l'instant.", "Les chronos et la fin de journée écrivent ici (fichier journal/saisies.jsonl), et Claude le lit au début de chaque session.");
    const lib = { exercice: "Exercice", "examen-blanc": "Examen blanc", journee: "Fin de journée", "carte-session": "Flashcards", bloc: "Bloc", note: "Note" };
    const resume = (s) => {
      if (s.type === "exercice") return `${esc(s.chapitre || "")} · ${esc(s.source || "")} <span class="etiq">${esc(s.categorie || "")}</span> · confiance ${esc(s.confiance ?? "?")} % · <strong>${esc(s.aide || "")}</strong> · ${s.resultat === "juste" ? '<span class="etiq ok">juste</span>' : s.resultat === "partiel" ? '<span class="etiq att">partiel</span>' : '<span class="etiq mal">faux</span>'} · ${esc(s.duree_min ?? "?")} min${s.a_refaire ? ` · à refaire le ${esc(s.a_refaire)}` : ""}`;
      if (s.type === "examen-blanc") return `${esc(s.epreuve || "")} · ${esc(s.total_obtenu ?? "?")} / ${esc(s.total_max ?? "?")} · note approx. ${esc(s.note_approx ?? "?")}`;
      if (s.type === "journee") return `${esc(s.heures ?? "?")} h de travail · sommeil ${esc(s.sommeil ?? "?")} h · sport : ${esc(s.sport || "?")} · énergie ${esc(s.energie ?? "?")}/5`;
      if (s.type === "carte-session") return `${esc(s.vues ?? 0)} cartes, ${esc(s.sues ?? 0)} sues`;
      if (s.type === "bloc") return `${UI.minutesTexte(+s.duree_min || 0)} de travail${s.pause_min ? ` · ${esc(s.pause_min)} min de pause` : ""}`;
      return "";
    };
    return `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Matière</th><th>Détail</th><th>Remarque</th><th></th></tr></thead><tbody>${lst.slice().reverse().map((s) => `<tr><td class="petit tnum" style="white-space:nowrap">${esc(s.date || "")}</td><td>${esc(lib[s.type] || s.type)}</td><td>${s.matiere ? UI.puce(s.matiere) : ""}</td><td class="petit">${resume(s)}</td><td class="petit">${esc(s.remarque || "")}</td><td><button class="btn discret petit" data-supprimer="${esc(s.id)}" title="Supprimer cette saisie">✕</button></td></tr>`).join("")}</tbody></table></div>`;
  }
  function journal(S) {
    return `<div class="entete"><div><div class="surtitre">journal/saisies.jsonl</div><h1>Journal</h1><div class="sous">Tout ce que tu enregistres sur la plateforme. Claude le lit au début de chaque session (« session du jour ») et reporte les résultats dans progres.md et erreurs.md. Une saisie fausse ? Supprime-la : les mesures doivent être vraies.</div></div></div>` + tableJournal(S, S.journal);
  }

  window.V = { aujourdhui, planning, jour, matiere, fiche, progres, erreurs, cartes, dossierCartes, fiches, dossierFiches, listeCartes, paquetsDe, nomDossier, methode, prompt, journal, documents, doc, docHTML, calibration, reussiSeul, cartesDues, nouvellesDuJour, examenPasse, carteDue, nouvellesParJour, examenDe, couleur, MATERIEL };
})();
