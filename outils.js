/* Outils : chronos (exercice, examen blanc, bloc), fin de journée, points négatifs.
   L'état des chronos est gardé dans le navigateur (localStorage) : fermer l'onglet ne
   l'arrête pas. Les résultats vont dans journal/saisies.jsonl (via le serveur). */
(function () {
  "use strict";
  const { esc } = window.MD;
  const D = window.D, UI = window.UI;

  const lire = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const ecrire = (k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));
  const actif = (st, now) => now - st.debut - (st.pauseTotal || 0) - (st.pauseDebut ? now - st.pauseDebut : 0);
  const MIN = 60000;

  // Seuils de la règle des indices (minutes sans avancer, pour chaque niveau d'aide atteint)
  const SEUILS = [8, 5, 5, 5];
  const CONSIGNES = [
    ["Cherche seul, mais écris quelque chose.", "Ce qui est demandé, les données, les outils du chapitre qui pourraient servir."],
    ["Avec l'indice 1, cherche encore.", "Une étape écrite qui mène quelque part = tu avances."],
    ["Avec l'indice 2, cherche encore.", "Tu connais l'outil : écris la première étape."],
    ["Avec l'indice 3, termine.", "La première étape est donnée : déroule la suite."],
    ["Ferme la solution et refais l'exercice entièrement seul, tout de suite.", "Il est noté « solution » et revient à J+2."],
  ];
  const DEMANDES = [
    "8 min sans avancer : demande l'indice 1 (une question qui oriente).",
    "5 min de plus : demande l'indice 2 (l'outil ou le théorème à utiliser).",
    "5 min de plus : demande l'indice 3 (la première étape rédigée).",
    "5 min de plus : demande la solution complète, expliquée.",
  ];

  function chapitresOptions(S, slug, choisi) {
    const ch = (S.progres.chapitres[slug] || []).map((c) => c.nom);
    return `<option value="">— chapitre —</option>` + ch.map((c) => `<option${c === choisi ? " selected" : ""}>${esc(c)}</option>`).join("") + `<option value="mélange"${choisi === "mélange" ? " selected" : ""}>Mélange (entrelacé)</option>`;
  }

  // ======================= CHRONO EXERCICE =======================
  function vueExercice(S, params) {
    const st = lire("chronoExercice");
    const titre = `<div class="entete"><div><div class="surtitre">Outil</div><h1>Chrono exercice</h1><div class="sous">La règle des indices de CLAUDE.md, minutée. Le niveau d'aide est enregistré pour Claude.</div></div></div>`;
    if (!st) {
      const der = lire("dernierExercice") || {};
      const slug = params.m || der.matiere || "analyse";
      return titre + `<div class="carte"><div class="form">
        <label class="champ">Matière ${UI.selectMatiere("exMatiere", slug)}</label>
        <label class="champ">Chapitre <select id="exChapitre">${chapitresOptions(S, slug, der.matiere === slug ? der.chapitre : "")}</select></label>
        <label class="champ">Source (série, exercice) <input id="exSource" placeholder="ex. Série 6, ex. 3" value=""></label>
        <label class="champ">Catégorie <select id="exCat"><option value="A">A · indispensable</option><option value="B">B · important</option><option value="C">C · bonus</option><option value="">—</option></select></label>
      </div>
      <div class="form" style="margin-top:12px">
        <div class="champ">Mode
          <div class="choix" id="exMode"><button data-v="indices" class="on">Phase 2 · avec la règle des indices</button><button data-v="examen">Conditions d'examen · sans aide</button></div></div>
        <label class="champ" id="exCibleL" hidden>Temps visé (min, ≈ proportionnel aux points) <input id="exCible" type="number" min="1" value="15"></label>
      </div>
      <div class="champ" style="margin-top:14px"><span>Ta confiance avant de commencer : probabilité de le réussir <strong>seul et juste</strong> · <strong id="exConfV">—</strong></span>
        <input id="exConf" type="range" min="0" max="100" step="5" value="50"></div>
      <div class="ligne" style="margin-top:16px"><button class="btn prim grand" id="exGo">Démarrer</button><span class="petit muet">La confiance est obligatoire : bouge le curseur (même pour laisser 50 %).</span></div></div>`;
    }
    const now = Date.now();
    if (st.fin) return titre + resultatExercice(st);
    const t = actif(st, now);
    const bloque = t - (st.dernierProgres || 0);
    let h = titre + `<div class="carte" style="--c:${V.couleur(st.matiere)}">
      <div class="ligne espace"><div>${UI.puce(st.matiere)} <strong>${esc(st.chapitre || "")}</strong> · ${esc(st.source || "sans source")} ${st.categorie ? `<span class="etiq">${esc(st.categorie)}</span>` : ""} · confiance ${st.confiance} %</div>
      ${st.pauseDebut ? '<span class="etiq att">en pause</span>' : ""}</div>
      <div class="ligne" style="gap:40px;margin-top:14px;align-items:flex-end">
        <div><div class="surtitre">Temps total</div><div class="chrono-grand" data-live="exTotal">${UI.duree(t)}</div></div>
        ${st.mode === "indices" ? `<div><div class="surtitre">Sans avancer</div><div class="chrono-moyen" data-live="exBloque">${UI.duree(bloque)}</div></div>` : `<div><div class="surtitre">Temps visé</div><div class="chrono-moyen">${st.cible} min</div></div>`}
      </div>`;
    if (st.mode === "indices") {
      const seuil = st.aide < 4 ? SEUILS[st.aide] * MIN : null;
      const depasse = seuil !== null && bloque >= seuil;
      h += `<div class="echelle">${["Seul", "Indice 1", "Indice 2", "Indice 3", "Solution"].map((n, i) => {
        const cls = i < st.aide ? "passe" : i === st.aide ? (depasse ? "urgent" : "actuel") : "";
        const d = i === 0 ? "0 à 8 min" : i === 4 ? "+5 min" : "+5 min";
        return `<div class="${cls}"><b>${n}</b>${d}</div>`;
      }).join("")}</div>`;
      h += `<div class="consigne">${esc(depasse ? DEMANDES[st.aide] : CONSIGNES[st.aide][0])}</div><div class="muet">${esc(depasse ? "Écris à Claude ce que tu as déjà trouvé, pour qu'il te donne l'indice juste." : CONSIGNES[st.aide][1])}</div>`;
      if (seuil !== null) h += `<div class="jauge ${depasse ? "mal" : bloque > seuil * 0.75 ? "att" : ""}" style="margin-top:12px"><span data-live="exJauge" style="width:${Math.min(100, (100 * bloque) / seuil)}%"></span></div>`;
      h += `<div class="ligne" style="margin-top:18px">
        <button class="btn vert" data-ex="avance">J'ai avancé : étape utile écrite</button>
        ${st.aide < 4 ? `<button class="btn ${depasse ? "rouge" : ""}" data-ex="aide">J'ai reçu ${st.aide < 3 ? "l'indice " + (st.aide + 1) : "la solution"}</button>` : ""}
        <button class="btn" data-ex="pause">${st.pauseDebut ? "Reprendre" : "Pause"}</button>
        <span style="flex:1"></span>
        <button class="btn prim" data-ex="fin">Terminé</button>
        <button class="btn discret" data-ex="annuler">Annuler</button></div>
        <p class="petit muet" style="margin-bottom:0">« Est-ce que je suis sur la bonne piste ? » : tu peux le demander à Claude à tout moment, il vérifie tes étapes sans donner la suite. Regarder la correction, même brièvement, = « solution ».</p>`;
    } else {
      const c = st.cible * MIN;
      h += `<div class="jauge ${t > 1.5 * c ? "mal" : t > c ? "att" : ""}" style="margin-top:16px"><span data-live="exJauge" style="width:${Math.min(100, (100 * t) / (1.5 * c))}%"></span></div>
        <div class="petit muet" style="margin-top:6px">La barre est pleine à 1,5 × le temps visé : à ce moment, laisse l'exercice de côté et reviens-y à la fin.</div>
        <div class="ligne" style="margin-top:18px"><button class="btn" data-ex="pause">${st.pauseDebut ? "Reprendre" : "Pause"}</button><span style="flex:1"></span><button class="btn prim" data-ex="fin">Terminé</button><button class="btn discret" data-ex="annuler">Annuler</button></div>`;
    }
    return h + `</div>`;
  }

  function resultatExercice(st) {
    const aide = D.AIDES[st.aide];
    return `<div class="carte" style="--c:${V.couleur(st.matiere)}">
      <div class="ligne espace"><div>${UI.puce(st.matiere)} <strong>${esc(st.chapitre || "")}</strong> · ${esc(st.source || "")}</div><div class="chiffre">${UI.minutesTexte(st.fin / MIN)}</div></div>
      <h3 style="margin-top:16px">Résultat (vérifié avec le corrigé ou par Claude, pas « je crois que c'est juste »)</h3>
      <div class="choix" id="resRes"><button data-v="juste">Juste</button><button data-v="partiel">Partiel</button><button data-v="faux">Faux</button></div>
      <div class="form" style="margin-top:14px">
        <label class="champ">Aide reçue (corrige si besoin, honnêtement)<select id="resAide">${D.AIDES.map((a, i) => `<option${i === st.aide ? " selected" : ""}>${a}</option>`).join("")}</select></label>
        <label class="champ">Points obtenus (facultatif)<input id="resPts" type="number" step="0.25" min="0"></label>
        <label class="champ">sur<input id="resMax" type="number" step="0.25" min="0"></label>
      </div>
      <label class="champ" style="margin-top:12px">Remarque (où tu as bloqué, erreur faite : utile au carnet d'erreurs)<textarea id="resRem"></textarea></label>
      ${st.aide === 4 ? `<div class="alerte-boite att"><strong>Solution vue.</strong> Refais-le entièrement seul maintenant ; il sera à refaire le ${esc(D.jm(D.ajouterJours(D.aujourdhui(), 2)))} (J+2).</div>` : aide !== "seul" ? `<div class="alerte-boite info">Avec ${esc(aide)}, l'exercice ne compte pas comme réussi : il revient dans la répétition espacée.</div>` : ""}
      <div class="ligne" style="margin-top:14px"><button class="btn prim grand" id="resOk">Enregistrer</button><button class="btn discret" data-ex="annuler">Ne pas enregistrer</button></div></div>`;
  }

  function brancherExercice(S, racine, rafraichir) {
    const sel = racine.querySelector("#exMatiere");
    if (sel) {
      sel.addEventListener("change", () => { racine.querySelector("#exChapitre").innerHTML = chapitresOptions(S, sel.value, ""); });
      const conf = racine.querySelector("#exConf"), confV = racine.querySelector("#exConfV");
      let touche = false;
      conf.addEventListener("input", () => { touche = true; confV.textContent = conf.value + " %"; });
      let mode = "indices";
      racine.querySelectorAll("#exMode button").forEach((b) => b.addEventListener("click", () => {
        mode = b.dataset.v;
        racine.querySelectorAll("#exMode button").forEach((x) => x.classList.toggle("on", x === b));
        racine.querySelector("#exCibleL").hidden = mode !== "examen";
      }));
      racine.querySelector("#exGo").addEventListener("click", () => {
        if (!touche) { UI.toast("Indique d'abord ta confiance (curseur)."); conf.focus(); return; }
        const st = {
          matiere: sel.value, chapitre: racine.querySelector("#exChapitre").value, source: racine.querySelector("#exSource").value.trim(),
          categorie: racine.querySelector("#exCat").value, confiance: +conf.value, mode, cible: +racine.querySelector("#exCible").value || 15,
          debut: Date.now(), pauseTotal: 0, pauseDebut: null, aide: 0, dernierProgres: 0, progres: 0, alertes: {},
          date: D.iso(D.aujourdhui()),
        };
        ecrire("chronoExercice", st);
        ecrire("dernierExercice", { matiere: st.matiere, chapitre: st.chapitre });
        UI.demanderNotifications();
        rafraichir();
      });
      return;
    }
    racine.querySelectorAll("[data-ex]").forEach((b) => b.addEventListener("click", () => {
      const st = lire("chronoExercice");
      if (!st) return;
      const now = Date.now();
      const a = b.dataset.ex;
      if (a === "avance") { st.dernierProgres = actif(st, now); st.progres++; UI.toast("Bien : le compteur « sans avancer » repart de zéro."); }
      if (a === "aide" && st.aide < 4) { st.aide++; st.dernierProgres = actif(st, now); }
      if (a === "pause") { if (st.pauseDebut) { st.pauseTotal += now - st.pauseDebut; st.pauseDebut = null; } else st.pauseDebut = now; }
      if (a === "fin") { st.fin = actif(st, now); if (st.pauseDebut) { st.pauseTotal += now - st.pauseDebut; st.pauseDebut = null; } }
      if (a === "annuler") { if (!confirm("Arrêter ce chrono sans rien enregistrer ?")) return; ecrire("chronoExercice", null); rafraichir(); return; }
      ecrire("chronoExercice", st);
      rafraichir();
    }));
    let res = null;
    racine.querySelectorAll("#resRes button").forEach((b) => b.addEventListener("click", () => {
      res = b.dataset.v;
      racine.querySelectorAll("#resRes button").forEach((x) => x.classList.toggle("on", x === b));
    }));
    const ok = racine.querySelector("#resOk");
    if (ok) ok.addEventListener("click", async () => {
      const st = lire("chronoExercice");
      if (!res) { UI.toast("Choisis Juste, Partiel ou Faux."); return; }
      const aide = racine.querySelector("#resAide").value;
      const pts = racine.querySelector("#resPts").value, max = racine.querySelector("#resMax").value;
      const saisie = {
        type: "exercice", date: st.date, matiere: st.matiere, chapitre: st.chapitre, source: st.source, categorie: st.categorie,
        mode: st.mode, confiance: st.confiance, aide, resultat: res, duree_min: Math.round(st.fin / MIN),
        points: pts === "" ? null : +pts, points_max: max === "" ? null : +max,
        a_refaire: aide === "solution" ? D.iso(D.ajouterJours(D.depuisIso(st.date), 2)) : null,
        remarque: racine.querySelector("#resRem").value.trim(),
      };
      try {
        await D.API.ajouter(saisie);
        ecrire("chronoExercice", null);
        UI.toast("Enregistré dans le journal.");
        await window.APP.recharger();
      } catch (e) { UI.toast("Erreur : " + e.message + ". Le serveur tourne-t-il ?"); }
    });
  }

  function alertesExercice(st, now) {
    if (!st || st.fin || st.pauseDebut) return;
    const t = actif(st, now);
    st.alertes = st.alertes || {};
    if (st.mode === "indices" && st.aide < 4) {
      const bloque = t - st.dernierProgres;
      const cle = `a${st.aide}-p${st.progres}`;
      if (bloque >= SEUILS[st.aide] * MIN && !st.alertes[cle]) {
        st.alertes[cle] = 1;
        ecrire("chronoExercice", st);
        UI.notifier("Règle des indices", DEMANDES[st.aide]);
      }
    } else if (st.mode === "examen") {
      for (const [f, msg] of [[1, "Temps visé atteint."], [1.5, "1,5 × le temps visé : laisse l'exercice de côté, reviens-y à la fin."]]) {
        if (t >= f * st.cible * MIN && !st.alertes["x" + f]) { st.alertes["x" + f] = 1; ecrire("chronoExercice", st); UI.notifier("Chrono exercice", msg); }
      }
    }
  }

  // ======================= EXAMEN BLANC =======================
  const PRESETS = {
    "lois-echelle": [["A · QCM", 20], ["B · Ordres de grandeur", 10], ["C · Tracé log-log", 10], ["D · Groupements sans dimension", 14], ["E · Vaschy-Buckingham", 16], ["F · Maquette", 8], ["G · Courbe maîtresse", 14], ["H · Taille entre deux régimes", 8]],
    analyse: [["Partie 1 · QCM", ""], ["Partie 2 · Vrai/Faux", ""], ["Partie 3 · Questions ouvertes", ""]],
    "algebre-lineaire": [["QCM", ""], ["Vrai/Faux", ""], ["Questions ouvertes", ""]],
    materiaux: [["Q1 · 12 vrai/faux", ""], ["Q2", ""], ["Q3", ""], ["Q4", ""], ["Q5", ""], ["Q6", ""], ["Q7", ""], ["Q8", ""], ["Q9", ""], ["Q10", ""]],
    physique: [["Problème 1", ""], ["Problème 2", ""], ["QCM", ""]],
    "construction-meca": [["QCM", ""]],
  };

  function budgets(st) {
    const total = st.parties.reduce((s, p) => s + (+p.pts || 0), 0);
    const travail = Math.max(st.duree - 20, st.duree * 0.6);
    return st.parties.map((p) => (total ? (travail * (+p.pts || 0)) / total : travail / st.parties.length));
  }

  function vueExamen(S, params) {
    const st = lire("chronoExamen");
    const titre = `<div class="entete"><div><div class="surtitre">Outil · phase 3</div><h1>Examen blanc</h1><div class="sous">Durée exacte, sans notes, seulement les documents autorisés. 5 min de lecture, budget proportionnel aux points, 15 min de relecture.</div></div></div>`;
    if (!st) {
      const slug = params.m || "analyse";
      const ex = V.examenDe(S, slug);
      return titre + `<div class="carte"><div class="form">
        <label class="champ">Matière ${UI.selectMatiere("ebMatiere", slug)}</label>
        <label class="champ">Épreuve <input id="ebNom" placeholder="ex. EB n°1 (examen 2020)"></label>
        <label class="champ">Durée (min) <input id="ebDuree" type="number" min="10" value="${ex && ex.dureeMin ? ex.dureeMin : 180}"></label>
      </div>
      <h3 style="margin-top:16px">Parties et points <span class="petit muet">(à compléter pendant les 5 min de lecture si tu ne les connais pas encore)</span></h3>
      <div id="ebParties"></div>
      <div class="ligne" style="margin-top:8px"><button class="btn discret" id="ebPlus">+ Ajouter une partie</button></div>
      <div class="alerte-boite info" style="margin-top:14px"><strong>Rappels.</strong> Analyse : EB en 3 h strictes, la marge du jour J sert de sécurité. Physique, Algèbre, Matériaux, Lois d'échelle, Construction : la durée du tableau des examens (plan.md). Documents : seulement ceux autorisés (voir l'onglet « Examen et index » de la matière).</div>
      <div class="ligne" style="margin-top:14px"><button class="btn rouge grand" id="ebGo">Commencer l'examen</button></div></div>`;
    }
    const now = Date.now();
    const t = now - st.debut;
    const reste = st.duree * MIN - t;
    const b = budgets(st);
    if (st.fin) return titre + correctionExamen(st, b);
    const phase = t < 5 * MIN ? ["Lecture (5 min)", "Lis tout l'énoncé. Repère les exercices faciles et ceux qui rapportent le plus. Choisis l'ordre. Complète les points ci-dessous."] : reste <= 15 * MIN ? ["Relecture (15 dernières min)", "Relis, vérifie les unités et les signes, encadre les réponses. Pas de nouvel exercice."] : ["Travail", "Temps par exercice proportionnel à ses points. Bloqué plus de 1,5 × le budget : laisse de côté, reviens-y à la fin. Écris les étapes même sans finir : les points partiels comptent."];
    let h = titre + `<div class="carte" style="--c:${V.couleur(st.matiere)}">
      <div class="ligne espace">${UI.puce(st.matiere)} <strong>${esc(st.nom || "")}</strong><span class="etiq ${reste <= 15 * MIN ? "mal" : ""}">${esc(phase[0])}</span></div>
      <div class="ligne" style="gap:40px;margin-top:12px;align-items:flex-end"><div><div class="surtitre">Temps restant</div><div class="chrono-grand" data-live="ebReste">${UI.duree(Math.max(0, reste))}</div></div><div><div class="surtitre">Écoulé</div><div class="chrono-moyen" data-live="ebEcoule">${UI.duree(t)}</div></div></div>
      <div class="jauge" style="margin-top:12px"><span data-live="ebJauge" style="width:${Math.min(100, (100 * t) / (st.duree * MIN))}%"></span></div>
      <p class="muet" style="margin-bottom:0">${esc(phase[1])}</p></div>`;
    h += `<h2 class="titre-zone">Parties <small>clique sur celle où tu travailles : le temps passé s'y ajoute</small></h2><div class="carte" style="padding:6px 16px">`;
    st.parties.forEach((p, i) => {
      const tp = (p.temps || 0) + (st.courant === i && st.depuis ? now - st.depuis : 0);
      const bu = b[i] * MIN;
      const r = bu ? tp / bu : 0;
      h += `<div class="check" style="cursor:default;align-items:center">
        <button class="btn ${st.courant === i ? "prim" : ""}" data-eb-partie="${i}" style="min-width:130px">${st.courant === i ? "En cours" : "Travailler ici"}</button>
        <div style="flex:1;min-width:0"><div class="ligne espace"><strong>${esc(p.nom)}</strong><span class="petit tnum"><span data-live="ebP${i}">${UI.duree(tp, false)}</span> / ${Math.round(b[i])} min</span></div>
          <div class="jauge ${r > 1.5 ? "mal" : r > 1 ? "att" : ""}" style="margin-top:5px"><span data-live="ebPJ${i}" style="width:${Math.min(100, (100 * r) / 1.5)}%"></span></div></div>
        <label class="champ" style="width:90px">points<input type="number" min="0" step="0.5" value="${esc(p.pts)}" data-eb-pts="${i}"></label></div>`;
    });
    h += `</div><div class="ligne" style="margin-top:14px"><button class="btn" data-eb="stop">Pause d'exercice (aucune partie)</button><span style="flex:1"></span><button class="btn prim" data-eb="fin">Rendre la copie</button><button class="btn discret" data-eb="annuler">Annuler l'examen</button></div>`;
    return h;
  }

  function correctionExamen(st, b) {
    return `<div class="carte" style="--c:${V.couleur(st.matiere)}"><div class="ligne espace">${UI.puce(st.matiere)} <strong>${esc(st.nom || "")}</strong><span class="petit muet">${Math.round(st.fin / MIN)} min utilisées sur ${st.duree}</span></div>
      <h3 style="margin-top:14px">Points obtenus <span class="petit muet">après la correction stricte (barème officiel si disponible). Tu peux laisser vide et enregistrer maintenant : Claude complètera après la correction.</span></h3>
      <div class="table-wrap"><table><thead><tr><th>Partie</th><th>Temps</th><th>Budget</th><th>Points obtenus</th><th>sur</th></tr></thead><tbody>${st.parties.map((p, i) => `<tr><td>${esc(p.nom)}</td><td class="tnum">${Math.round((p.temps || 0) / MIN)} min</td><td class="tnum">${Math.round(b[i])} min</td><td><input type="number" step="0.25" min="0" data-eb-obt="${i}" style="width:90px"></td><td class="tnum">${esc(p.pts || "?")}</td></tr>`).join("")}</tbody></table></div>
      <label class="champ">Gestion du temps : où as-tu perdu du temps ?<textarea id="ebRem"></textarea></label>
      <div class="ligne" style="margin-top:12px"><button class="btn prim grand" id="ebOk">Enregistrer</button><button class="btn discret" data-eb="annuler">Ne pas enregistrer</button></div></div>`;
  }

  function lignesParties(parties) {
    return parties.map((p, i) => `<div class="ligne" style="margin:6px 0"><input class="champ" style="flex:1;padding:7px 9px;border:1px solid var(--bord);border-radius:7px;background:var(--surface)" data-pn="${i}" value="${esc(p[0])}"><input type="number" min="0" step="0.5" style="width:100px;padding:7px 9px;border:1px solid var(--bord);border-radius:7px;background:var(--surface)" data-pp="${i}" value="${esc(p[1])}" placeholder="points"><button class="btn discret" data-pm="${i}">✕</button></div>`).join("");
  }

  function brancherExamen(S, racine, rafraichir) {
    const sel = racine.querySelector("#ebMatiere");
    if (sel) {
      let parties = (PRESETS[sel.value] || [["Exercice 1", ""]]).map((x) => x.slice());
      const zone = racine.querySelector("#ebParties");
      const lireParties = () => { parties = parties.map((p, i) => [racine.querySelector(`[data-pn="${i}"]`).value, racine.querySelector(`[data-pp="${i}"]`).value]); };
      const dessiner = () => {
        zone.innerHTML = lignesParties(parties);
        zone.querySelectorAll("[data-pm]").forEach((b) => b.addEventListener("click", () => { lireParties(); parties.splice(+b.dataset.pm, 1); dessiner(); }));
      };
      dessiner();
      sel.addEventListener("change", () => {
        parties = (PRESETS[sel.value] || [["Exercice 1", ""]]).map((x) => x.slice());
        const ex = V.examenDe(S, sel.value);
        if (ex && ex.dureeMin) racine.querySelector("#ebDuree").value = ex.dureeMin;
        dessiner();
      });
      racine.querySelector("#ebPlus").addEventListener("click", () => { lireParties(); parties.push([`Exercice ${parties.length + 1}`, ""]); dessiner(); });
      racine.querySelector("#ebGo").addEventListener("click", () => {
        lireParties();
        const duree = +racine.querySelector("#ebDuree").value;
        if (!duree) { UI.toast("Indique la durée."); return; }
        if (!parties.length) { UI.toast("Ajoute au moins une partie."); return; }
        ecrire("chronoExamen", { matiere: sel.value, nom: racine.querySelector("#ebNom").value.trim(), duree, parties: parties.map(([nom, pts]) => ({ nom, pts, temps: 0 })), debut: Date.now(), courant: null, depuis: null, alertes: {}, date: D.iso(D.aujourdhui()) });
        UI.demanderNotifications();
        rafraichir();
      });
      return;
    }
    const maj = (f) => { const st = lire("chronoExamen"); if (!st) return; f(st); ecrire("chronoExamen", st); };
    const arreterPartie = (st, now) => { if (st.courant !== null && st.depuis) st.parties[st.courant].temps += now - st.depuis; st.courant = null; st.depuis = null; };
    racine.querySelectorAll("[data-eb-partie]").forEach((b) => b.addEventListener("click", () => {
      maj((st) => { const now = Date.now(); const i = +b.dataset.ebPartie; const etait = st.courant; arreterPartie(st, now); if (etait !== i) { st.courant = i; st.depuis = now; } });
      rafraichir();
    }));
    racine.querySelectorAll("[data-eb-pts]").forEach((inp) => inp.addEventListener("change", () => { maj((st) => { st.parties[+inp.dataset.ebPts].pts = inp.value; }); rafraichir(); }));
    racine.querySelectorAll("[data-eb]").forEach((b) => b.addEventListener("click", () => {
      const a = b.dataset.eb;
      if (a === "annuler") { if (!confirm("Annuler l'examen blanc sans rien enregistrer ?")) return; ecrire("chronoExamen", null); rafraichir(); return; }
      if (a === "stop") maj((st) => arreterPartie(st, Date.now()));
      if (a === "fin") { if (!confirm("Rendre la copie maintenant ?")) return; maj((st) => { const now = Date.now(); arreterPartie(st, now); st.fin = Math.min(now - st.debut, st.duree * MIN); }); }
      rafraichir();
    }));
    const ok = racine.querySelector("#ebOk");
    if (ok) ok.addEventListener("click", async () => {
      const st = lire("chronoExamen");
      const b = budgets(st);
      const parties = st.parties.map((p, i) => {
        const v = racine.querySelector(`[data-eb-obt="${i}"]`).value;
        return { nom: p.nom, points_max: p.pts === "" ? null : +p.pts, obtenu: v === "" ? null : +v, temps_min: Math.round((p.temps || 0) / MIN), budget_min: Math.round(b[i]) };
      });
      const complet = parties.every((p) => p.obtenu !== null && p.points_max !== null);
      const tmax = parties.reduce((s, p) => s + (p.points_max || 0), 0);
      const tobt = parties.reduce((s, p) => s + (p.obtenu || 0), 0);
      const depass = parties.filter((p) => p.budget_min && p.temps_min > 1.2 * p.budget_min).map((p) => `${p.nom} : ${p.temps_min} min pour ${p.budget_min} prévues`);
      const saisie = {
        type: "examen-blanc", date: st.date, matiere: st.matiere, epreuve: st.nom, duree_min: st.duree, temps_utilise_min: Math.round(st.fin / MIN), parties,
        total_max: tmax || null, total_obtenu: complet ? tobt : null, pct: complet && tmax ? tobt / tmax : undefined,
        note_approx: complet && tmax ? D.noteApprox(tobt / tmax) : null,
        analyse_temps: depass.length ? "Dépassements : " + depass.join(" ; ") : "Budgets respectés (à 20 % près)",
        remarque: racine.querySelector("#ebRem").value.trim(),
      };
      try {
        await D.API.ajouter(saisie);
        ecrire("chronoExamen", null);
        UI.toast("Examen blanc enregistré. Envoie la copie à Claude pour la correction.");
        await window.APP.recharger();
      } catch (e) { UI.toast("Erreur : " + e.message); }
    });
  }

  function alertesExamen(st, now) {
    if (!st || st.fin) return;
    const t = now - st.debut, D_ = st.duree * MIN;
    st.alertes = st.alertes || {};
    const fire = (k, titre, msg) => { if (!st.alertes[k]) { st.alertes[k] = 1; ecrire("chronoExamen", st); UI.notifier(titre, msg); } };
    if (t >= 5 * MIN) fire("lecture", "Examen blanc", "Fin des 5 min de lecture : commence par l'exercice choisi.");
    if (D_ - t <= 15 * MIN) fire("relecture", "Examen blanc", "15 dernières minutes : relecture, unités, signes, réponses encadrées.");
    if (t >= D_) {
      fire("fin", "Examen blanc", "Temps écoulé. Pose le stylo.");
      const now2 = Date.now();
      if (st.courant !== null && st.depuis) st.parties[st.courant].temps += Math.min(now2, st.debut + D_) - st.depuis;
      st.courant = null; st.depuis = null; st.fin = D_;
      ecrire("chronoExamen", st);
      return "fini";
    }
    if (st.courant !== null && st.depuis) {
      const b = budgets(st)[st.courant] * MIN;
      const tp = st.parties[st.courant].temps + (now - st.depuis);
      if (b && tp >= 1.5 * b) fire("p" + st.courant, "Examen blanc", `${st.parties[st.courant].nom} : 1,5 × son budget. Laisse de côté, reviens-y à la fin.`);
    }
  }

  // ======================= BLOC 50/10 =======================
  function vueBloc(S, params) {
    const st = lire("chronoBloc");
    const titre = `<div class="entete"><div><div class="surtitre">Outil</div><h1>Chrono de bloc</h1><div class="sous">50 min de travail, 10 min de pause. Point d'étape à mi-bloc. Objectif en nombre d'exercices, pas en durée.</div></div></div>`;
    if (!st) {
      const j = S.plan.jours.find((x) => D.memeJour(x.date, D.aujourdhui()));
      const heure = new Date().getHours();
      const lettre = heure < 13 ? "M" : heure < 19 ? "A" : "S";
      const bj = j && j.blocs.find((b) => b.nom.endsWith(" " + lettre));
      const slug = (bj && D.matiereDe(bj.texte)) || "analyse";
      return titre + `<div class="carte"><div class="form">
        <label class="champ">Bloc <select id="blBloc"><option value="M"${lettre === "M" ? " selected" : ""}>Bloc M (08h30-12h30)</option><option value="A"${lettre === "A" ? " selected" : ""}>Bloc A (13h30-17h30)</option><option value="S"${lettre === "S" ? " selected" : ""}>Bloc S (19h30-21h00)</option></select></label>
        <label class="champ">Matière ${UI.selectMatiere("blMatiere", slug)}</label>
        <label class="champ">Durée totale (min) <input id="blDuree" type="number" value="${lettre === "S" ? 90 : 240}"></label>
        <label class="champ">Travail / pause (min) <div class="ligne" style="flex-wrap:nowrap"><input id="blTravail" type="number" value="50" style="width:50%"><input id="blPause" type="number" value="10" style="width:50%"></div></label>
      </div>
      <h3 style="margin-top:16px">Objectif d'exercices du bloc</h3>
      <div class="form"><label class="champ">A · indispensables<input id="blA" type="number" min="0" value="6"></label><label class="champ">B · importants<input id="blB" type="number" min="0" value="3"></label><label class="champ">C · bonus<input id="blC" type="number" min="0" value="2"></label></div>
      ${bj ? `<p class="petit muet">Plan du jour pour ce bloc : ${MD.inline(bj.texte)}</p>` : ""}
      <div class="ligne" style="margin-top:14px"><button class="btn prim grand" id="blGo">Démarrer le bloc</button></div></div>`;
    }
    const now = Date.now();
    const t = now - st.debut;
    const cycle = (st.travail + st.pause) * MIN;
    const dansCycle = t % cycle;
    const enTravail = dansCycle < st.travail * MIN;
    const resteSeg = enTravail ? st.travail * MIN - dansCycle : cycle - dansCycle;
    const fini = t >= st.duree * MIN;
    const mi = t >= (st.duree * MIN) / 2;
    const compteur = (k) => `<div class="carte" style="text-align:center"><div class="surtitre">${k} · ${k === "A" ? "indispensables" : k === "B" ? "importants" : "bonus"}</div><div class="chiffre">${st.faits[k]} / ${st.objectif[k]}</div><div class="ligne" style="justify-content:center;margin-top:6px"><button class="btn" data-bl="-${k}">−</button><button class="btn prim" data-bl="+${k}">+1 fait</button></div></div>`;
    let h = titre + `<div class="carte" style="--c:${V.couleur(st.matiere)}"><div class="ligne espace"><div>${UI.puce(st.matiere)} <strong>Bloc ${esc(st.bloc)}</strong></div><span class="etiq ${enTravail ? "ok" : "att"}">${fini ? "bloc terminé" : enTravail ? "travail" : "pause"}</span></div>
      <div class="ligne" style="gap:40px;margin-top:12px;align-items:flex-end"><div><div class="surtitre">${enTravail ? "Fin du segment de travail dans" : "Reprise dans"}</div><div class="chrono-grand" data-live="blSeg">${UI.duree(fini ? 0 : resteSeg)}</div></div>
      <div><div class="surtitre">Bloc</div><div class="chrono-moyen" data-live="blTotal">${UI.duree(Math.min(t, st.duree * MIN), false)} / ${UI.minutesTexte(st.duree)}</div></div></div>
      <div class="jauge" style="margin-top:12px"><span data-live="blJauge" style="width:${Math.min(100, (100 * t) / (st.duree * MIN))}%"></span></div>
      ${!enTravail && !fini ? '<p class="consigne">Pause : lève-toi, bouge, pas d\'écran.</p>' : ""}</div>`;
    if (mi) {
      const attenduA = Math.ceil(st.objectif.A / 2);
      const retard = st.faits.A < attenduA;
      h += `<div class="alerte-boite ${retard ? "att" : "ok"}"><strong>Point d'étape de mi-bloc.</strong> ${retard ? `${st.faits.A} exercice(s) A faits sur ${st.objectif.A} : tu es en retard. Abandonne les C, puis les B si besoin. Tous les A sont faits ; les B non faits vont au bloc S ou à la répétition espacée. La lenteur du début est normale : la vitesse se travaille en phase 3.` : "Dans les temps pour les A. Continue."}</div>`;
    }
    h += `<div class="grille g3" style="margin-top:12px">${compteur("A")}${compteur("B")}${compteur("C")}</div>
      <div class="ligne" style="margin-top:14px"><span style="flex:1"></span><button class="btn prim" data-bl="fin">Terminer et enregistrer</button><button class="btn discret" data-bl="annuler">Annuler</button></div>`;
    return h;
  }

  function brancherBloc(S, racine, rafraichir) {
    const go = racine.querySelector("#blGo");
    if (go) {
      go.addEventListener("click", () => {
        const v = (id) => +racine.querySelector(id).value || 0;
        ecrire("chronoBloc", { bloc: racine.querySelector("#blBloc").value, matiere: racine.querySelector("#blMatiere").value, duree: v("#blDuree") || 240, travail: v("#blTravail") || 50, pause: v("#blPause") || 10, objectif: { A: v("#blA"), B: v("#blB"), C: v("#blC") }, faits: { A: 0, B: 0, C: 0 }, debut: Date.now(), alertes: {}, date: D.iso(D.aujourdhui()) });
        UI.demanderNotifications();
        rafraichir();
      });
      return;
    }
    racine.querySelectorAll("[data-bl]").forEach((b) => b.addEventListener("click", async () => {
      const st = lire("chronoBloc");
      if (!st) return;
      const a = b.dataset.bl;
      if (a === "annuler") { if (!confirm("Annuler ce bloc sans l'enregistrer ?")) return; ecrire("chronoBloc", null); rafraichir(); return; }
      if (a === "fin") {
        try {
          await D.API.ajouter({ type: "bloc", date: st.date, matiere: st.matiere, bloc: st.bloc, duree_min: Math.round(Math.min(Date.now() - st.debut, st.duree * MIN) / MIN), objectif_A: st.objectif.A, objectif_B: st.objectif.B, objectif_C: st.objectif.C, faits_A: st.faits.A, faits_B: st.faits.B, faits_C: st.faits.C });
          ecrire("chronoBloc", null);
          UI.toast("Bloc enregistré.");
          await window.APP.recharger();
        } catch (e) { UI.toast("Erreur : " + e.message); }
        return;
      }
      const k = a.slice(1);
      st.faits[k] = Math.max(0, st.faits[k] + (a[0] === "+" ? 1 : -1));
      ecrire("chronoBloc", st);
      rafraichir();
    }));
  }

  function alertesBloc(st, now) {
    if (!st) return;
    const t = now - st.debut;
    const cycle = (st.travail + st.pause) * MIN;
    const n = Math.floor(t / cycle);
    const dans = t % cycle;
    st.alertes = st.alertes || {};
    const fire = (k, msg) => { if (!st.alertes[k]) { st.alertes[k] = 1; ecrire("chronoBloc", st); UI.notifier("Chrono de bloc", msg); } };
    if (t >= st.duree * MIN) { fire("fin", "Bloc terminé. Enregistre-le."); return; }
    if (dans >= st.travail * MIN) fire("p" + n, `Pause de ${st.pause} min : lève-toi, pas d'écran.`);
    if (n > 0 && dans < st.travail * MIN) fire("r" + n, "Reprise du travail.");
    if (t >= (st.duree * MIN) / 2) fire("mi", "Point d'étape de mi-bloc : où en sont les exercices A ?");
  }

  // ======================= FIN DE JOURNÉE =======================
  function vueJournee(S) {
    const d = D.aujourdhui();
    const derniers = S.journal.filter((s) => s.type === "journee").slice(-7).reverse();
    const deja = S.journal.find((s) => s.type === "journee" && s.date === D.iso(d));
    return `<div class="entete"><div><div class="surtitre">Outil</div><h1>Fin de journée</h1><div class="sous">30 secondes, chaque soir. Claude s'en sert pour le journal des sessions et pour repérer la surcharge.</div></div></div>
      ${deja ? `<div class="alerte-boite info">Déjà une saisie pour aujourd'hui (${esc(deja.heures)} h, sommeil ${esc(deja.sommeil)} h). Une nouvelle saisie s'ajoute ; supprime l'ancienne dans le Journal si besoin.</div>` : ""}
      <div class="carte"><div class="form">
        <label class="champ">Date<input id="fjDate" type="date" value="${D.iso(d)}"></label>
        <label class="champ">Heures de travail effectif<input id="fjHeures" type="number" step="0.25" min="0" max="16" placeholder="ex. 8.5"></label>
        <label class="champ">Sommeil la nuit dernière (h)<input id="fjSommeil" type="number" step="0.25" min="0" max="14" placeholder="ex. 8"></label>
        <label class="champ">Sport ou marche dehors<select id="fjSport"><option>oui</option><option>non</option></select></label>
        <label class="champ">Énergie et concentration (1-5)<select id="fjEnergie"><option>5</option><option>4</option><option selected>3</option><option>2</option><option>1</option></select></label>
      </div>
      <label class="champ" style="margin-top:12px">Test de sortie (résultat) et remarques<textarea id="fjRem" placeholder="ex. Test de sortie Analyse ch. 4 : 1/2 seul. Bloc A écourté."></textarea></label>
      <div class="ligne" style="margin-top:12px"><button class="btn prim grand" id="fjOk">Enregistrer</button></div></div>
      <h2 class="titre-zone">7 derniers jours</h2>${derniers.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Travail</th><th>Sommeil</th><th>Sport</th><th>Énergie</th><th>Remarque</th></tr></thead><tbody>${derniers.map((s) => `<tr><td>${esc(s.date)}</td><td class="tnum">${esc(s.heures)} h</td><td class="tnum">${+s.sommeil < 7 ? `<span class="etiq att">${esc(s.sommeil)} h</span>` : esc(s.sommeil) + " h"}</td><td>${esc(s.sport)}</td><td>${esc(s.energie)}/5</td><td class="petit">${esc(s.remarque || "")}</td></tr>`).join("")}</tbody></table></div>` : UI.vide("Pas encore de saisie.")}`;
  }
  function brancherJournee(S, racine) {
    const ok = racine.querySelector("#fjOk");
    if (!ok) return;
    ok.addEventListener("click", async () => {
      const v = (id) => racine.querySelector(id).value;
      if (v("#fjHeures") === "" || v("#fjSommeil") === "") { UI.toast("Indique les heures de travail et de sommeil."); return; }
      try {
        await D.API.ajouter({ type: "journee", date: v("#fjDate"), heures: +v("#fjHeures"), sommeil: +v("#fjSommeil"), sport: v("#fjSport"), energie: +v("#fjEnergie"), remarque: v("#fjRem").trim() });
        UI.toast("Journée enregistrée. Bonne soirée : fin du travail à 21 h.");
        await window.APP.recharger();
      } catch (e) { UI.toast("Erreur : " + e.message); }
    });
  }

  // ======================= POINTS NÉGATIFS ET NOTES =======================
  function vueQcm() {
    const lignes = [4, 3, 2, 1].map((k) => {
      const ev = (3 - (k - 1)) / k; // +3 si juste, −1 si faux, au hasard parmi k options restantes
      return `<tr><td>${4 - k} option(s) éliminée(s) sur 4 · il en reste ${k}</td><td class="tnum">${ev >= 0 ? "+" : ""}${ev.toFixed(2)}</td><td>${ev > 0 ? '<span class="etiq ok">répondre</span>' : '<span class="etiq">s\'abstenir (gain nul en moyenne)</span>'}</td></tr>`;
    }).join("");
    return `<div class="entete"><div><div class="surtitre">Outil · Analyse et Algèbre</div><h1>Points négatifs et notes</h1><div class="sous">QCM +3 / 0 / −1 et vrai/faux +1 / 0 / −1 : la décision de répondre ou de s'abstenir se calcule.</div></div></div>
      <div class="grille g2"><div class="carte"><h3>QCM (4 options, +3 / 0 / −1)</h3><div class="table-wrap"><table><thead><tr><th>Situation</th><th>Gain moyen en répondant au hasard</th><th>Décision</th></tr></thead><tbody>${lignes}</tbody></table></div>
        <p class="petit" style="margin:0">Règle : <strong>répondre dès qu'au moins une option est éliminée</strong> (gain moyen +0,33 ; +1 avec deux éliminées). S'abstenir si tu n'as aucune idée. Le calcul suppose 4 options : compte-les sur l'énoncé.</p></div>
      <div class="carte"><h3>Vrai/Faux (+1 / 0 / −1)</h3><p>Gain moyen = 2p − 1, où p est ta probabilité d'avoir raison. Réponds si p &gt; 50 % ; abstiens-toi sinon.</p>
        <p class="petit" style="margin:0">« TRUE » seulement si l'énoncé est <strong>toujours</strong> vrai. Un seul contre-exemple suffit pour « FALSE » : c'est pourquoi il faut un stock de contre-exemples prêt dans la tête.</p>
        <div class="champ" style="margin-top:12px"><span>Ta probabilité d'avoir raison : <strong id="vfP">60 %</strong> → gain moyen <strong id="vfE">+0,20</strong></span><input id="vfR" type="range" min="0" max="100" step="5" value="60"></div></div></div>
      <h2 class="titre-zone">Points → note sur 6 <small>approximatif : l'échelle réelle de chaque cours n'est pas encore connue</small></h2>
      <div class="carte"><div class="form"><label class="champ">Points obtenus<input id="ncO" type="number" step="0.25" value="0"></label><label class="champ">Points maximum<input id="ncM" type="number" step="0.25" value="100"></label><div class="champ">Résultat<div class="chiffre" id="ncR">—</div></div></div>
        <p class="petit muet" style="margin-bottom:0">Conversion linéaire 1 + 5 × (points / maximum), arrondie au quart de point. Elle sera remplacée par l'échelle officielle dès qu'elle sera connue (index.md de la matière).</p></div>`;
  }
  function brancherQcm(S, racine) {
    const r = racine.querySelector("#vfR");
    if (r) r.addEventListener("input", () => { const p = +r.value / 100; racine.querySelector("#vfP").textContent = r.value + " %"; const e = 2 * p - 1; racine.querySelector("#vfE").textContent = (e >= 0 ? "+" : "−") + Math.abs(e).toFixed(2).replace(".", ","); });
    const calc = () => {
      const o = +racine.querySelector("#ncO").value, m = +racine.querySelector("#ncM").value;
      const pct = m ? o / m : null;
      racine.querySelector("#ncR").textContent = pct === null ? "—" : `${Math.round(pct * 100)} % → ≈ ${String(D.noteApprox(pct)).replace(".", ",")}`;
    };
    ["#ncO", "#ncM"].forEach((id) => racine.querySelector(id) && racine.querySelector(id).addEventListener("input", calc));
    if (racine.querySelector("#ncO")) calc();
  }

  // ======================= Tic (chaque seconde) =======================
  function tic(now) {
    const ex = lire("chronoExercice"), eb = lire("chronoExamen"), bl = lire("chronoBloc");
    alertesExercice(ex, now);
    const r = alertesExamen(eb, now);
    alertesBloc(bl, now);
    return { ex: lire("chronoExercice"), eb: lire("chronoExamen"), bl: lire("chronoBloc"), examenFini: r === "fini" };
  }

  // Mise à jour légère des nombres affichés, sans redessiner la page.
  function majLive(racine, now) {
    const set = (k, v) => { const e = racine.querySelector(`[data-live="${k}"]`); if (e) e.textContent = v; };
    const setW = (k, v) => { const e = racine.querySelector(`[data-live="${k}"]`); if (e) e.style.width = v + "%"; };
    const ex = lire("chronoExercice");
    if (ex && !ex.fin) {
      const t = actif(ex, now);
      set("exTotal", UI.duree(t));
      const bq = t - (ex.dernierProgres || 0);
      set("exBloque", UI.duree(bq));
      if (ex.mode === "indices" && ex.aide < 4) setW("exJauge", Math.min(100, (100 * bq) / (SEUILS[ex.aide] * MIN)));
      if (ex.mode === "examen") setW("exJauge", Math.min(100, (100 * t) / (1.5 * ex.cible * MIN)));
    }
    const eb = lire("chronoExamen");
    if (eb && !eb.fin) {
      const t = now - eb.debut;
      set("ebReste", UI.duree(Math.max(0, eb.duree * MIN - t)));
      set("ebEcoule", UI.duree(t));
      setW("ebJauge", Math.min(100, (100 * t) / (eb.duree * MIN)));
      const b = budgets(eb);
      eb.parties.forEach((p, i) => {
        const tp = (p.temps || 0) + (eb.courant === i && eb.depuis ? now - eb.depuis : 0);
        set("ebP" + i, UI.duree(tp, false));
        if (b[i]) setW("ebPJ" + i, Math.min(100, (100 * tp) / (1.5 * b[i] * MIN)));
      });
    }
    const bl = lire("chronoBloc");
    if (bl) {
      const t = now - bl.debut, cycle = (bl.travail + bl.pause) * MIN, dans = t % cycle;
      const enT = dans < bl.travail * MIN;
      set("blSeg", UI.duree(t >= bl.duree * MIN ? 0 : enT ? bl.travail * MIN - dans : cycle - dans));
      set("blTotal", UI.duree(Math.min(t, bl.duree * MIN), false) + " / " + UI.minutesTexte(bl.duree));
      setW("blJauge", Math.min(100, (100 * t) / (bl.duree * MIN)));
    }
  }

  // Petit résumé pour le bandeau flottant (quand on n'est pas sur la page de l'outil)
  function bandeau(now) {
    const ex = lire("chronoExercice"), eb = lire("chronoExamen"), bl = lire("chronoBloc");
    if (eb && !eb.fin) return { lien: "#/outils/examen", texte: `Examen blanc · ${D.PAR_SLUG[eb.matiere].court}`, temps: UI.duree(Math.max(0, eb.duree * MIN - (now - eb.debut))), alerte: eb.duree * MIN - (now - eb.debut) <= 15 * MIN };
    if (ex && !ex.fin) {
      const t = actif(ex, now), bq = t - ex.dernierProgres;
      const al = ex.mode === "indices" && ex.aide < 4 && bq >= SEUILS[ex.aide] * MIN;
      return { lien: "#/outils/exercice", texte: `Exercice · ${D.PAR_SLUG[ex.matiere].court}${ex.pauseDebut ? " (pause)" : ""}${al ? " · demande l'indice" : ""}`, temps: UI.duree(t), alerte: al };
    }
    if (bl) {
      const t = now - bl.debut, cycle = (bl.travail + bl.pause) * MIN, dans = t % cycle, enT = dans < bl.travail * MIN;
      return { lien: "#/outils/bloc", texte: `Bloc ${bl.bloc} · ${t >= bl.duree * MIN ? "terminé" : enT ? "travail" : "pause"}`, temps: UI.duree(t >= bl.duree * MIN ? 0 : enT ? bl.travail * MIN - dans : cycle - dans), alerte: !enT };
    }
    return null;
  }

  window.O = {
    vueExercice, brancherExercice, vueExamen, brancherExamen, vueBloc, brancherBloc, vueJournee, brancherJournee, vueQcm, brancherQcm,
    tic, majLive, bandeau, lire, ecrire,
  };
})();
