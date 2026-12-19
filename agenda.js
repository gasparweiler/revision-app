/* Agenda heure par heure : semaine (type Calendrier) et journée.
   Sources : tableau « Heure | Activité » de plan.md (journée type), tableaux « Jour » (blocs),
   tableau des examens (heures réelles). Rien n'est inventé : sans ligne de plan, la journée est vide. */
(function () {
  "use strict";
  const { esc, brut } = window.MD;
  const D = window.D;

  const H_DEBUT = 7 * 60;        // 07:00
  const H_FIN = 23 * 60 + 30;    // 23:30
  const TRAVAIL = 50, PAUSE = 10; // règle du plan : 10 min de pause toutes les 50 min

  const hm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  const couleur = (slug) => (D.PAR_SLUG[slug] ? D.PAR_SLUG[slug].couleur : null);

  // Nom de colonne du plan → lettre du bloc de la journée type.
  function lettreBloc(nom) {
    const n = brut(nom);
    if (/bloc\s*m|matin/i.test(n)) return "M";
    if (/bloc\s*a|apr[èe]s/i.test(n)) return "A";
    if (/bloc\s*s|soir/i.test(n)) return "S";
    return null;
  }
  const NOM_BLOC = { M: "Bloc M", A: "Bloc A", S: "Bloc S" };

  function libelleRoutine(t) {
    const court = t.split(/[(,:]/)[0].trim();
    return { titre: court || t, detail: t.slice(court.length).replace(/^[\s,:(]+|\)$/g, "").trim() };
  }

  function finExamen(ex) {
    const p = D.plage(ex.heure);
    if (p && p.fin) return p;
    if (ex.debut) { const d = ex.debut.h * 60 + ex.debut.m; return { debut: d, fin: d + (ex.dureeMin || 180) }; }
    return null;
  }

  // Événements d'un jour : [{debut, fin, titre, detail, type, slugs, bloc, pauses[]}] + points [{min, titre}]
  function evenements(S, d) {
    const j = S.plan.jours.find((x) => D.memeJour(x.date, d));
    const ex = S.plan.examens.find((e) => D.memeJour(e.date, d));
    const out = { jour: j, examen: ex, conge: !!(j && j.conge), evts: [], points: [] };
    if (!j && !ex) return out;
    if (out.conge) return out;
    const routine = S.plan.routine || [];
    const plageEx = ex ? finExamen(ex) : null;

    if (plageEx) {
      out.evts.push({ ...plageEx, type: "examen", slugs: [ex.slug], titre: `Examen · ${D.PAR_SLUG[ex.slug] ? D.PAR_SLUG[ex.slug].nom : ex.matiere}`, detail: `${ex.code} · ${ex.duree.replace(/\s*\(.*$/, "")} · coef ${ex.coef ?? "?"}` });
      out.points.push({ min: plageEx.debut - 30, titre: "Arrivée en avance" });
    }

    // Blocs du jour, placés aux heures de la journée type
    const blocsVides = new Set();
    for (const b of j ? j.blocs : []) {
      const L = lettreBloc(b.nom);
      const r = L && routine.find((x) => x.bloc === L);
      const t = brut(b.texte);
      if (!r || !r.fin) continue;
      if (!t) { blocsVides.add(L); continue; }
      if (/\bEXAMEN\b/.test(t) && plageEx) continue; // l'examen est déjà à sa vraie heure
      let { debut, fin } = r;
      if (plageEx && debut < plageEx.fin && fin > plageEx.debut) {
        // chevauchement avec l'examen : on garde la partie hors examen la plus longue
        const avant = plageEx.debut - debut, apres = fin - plageEx.fin;
        if (avant >= apres) fin = plageEx.debut - 30; else debut = plageEx.fin + 15;
        if (fin - debut < 30) continue;
      }
      const libre = /^\W*libre/i.test(t);
      const leger = /^\W*l[ée]ger/i.test(t);
      const ajouter = (deb, f, titre) => {
        const pauses = [];
        // pas de pause en fin de bloc (le repas ou le sport suit) ni dans le bloc S (1 h 30 d'un seul tenant)
        if (!libre && L !== "S" && !/EB|examen blanc/i.test(titre)) {
          for (let x = deb + TRAVAIL; x + PAUSE < f; x += TRAVAIL + PAUSE) pauses.push(x);
        }
        out.evts.push({
          debut: deb, fin: f, bloc: NOM_BLOC[L], titre, detail: "", pauses, slugs: D.matieresDans(titre),
          type: libre ? "libre" : leger ? "leger" : /rattrapage|tampon/i.test(titre) ? "rattrapage" : "travail",
        });
      };
      // « Construction méca (1 h 30) + Physique (2 h) » → deux créneaux consécutifs
      const parts = t.split(/\s\+\s/);
      const durees = parts.map((x) => { const m = x.match(/\((\d+)\s*h\s*(\d{1,2})?\)/); return m ? +m[1] * 60 + (m[2] ? +m[2] : 0) : null; });
      if (parts.length > 1 && durees.every((x) => x)) {
        let x = debut;
        parts.forEach((p, i) => { const f = Math.min(fin, x + durees[i]); if (f - x >= 15) ajouter(x, f, p.trim()); x = f; });
      } else ajouter(debut, fin, t);
    }

    // Reste de la journée type (réveil, repas, sport, fin du travail, coucher)
    for (const r of routine) {
      if (r.bloc) continue;
      const { titre, detail } = libelleRoutine(r.texte);
      if (r.fin === null) { out.points.push({ min: r.debut, titre, detail }); continue; }
      let { debut, fin } = r;
      if (plageEx && debut < plageEx.fin && fin > plageEx.debut) {
        if (fin <= plageEx.fin + 60) debut = plageEx.fin; else continue;
        if (fin - debut < 20) continue;
      }
      out.evts.push({ debut, fin, titre, detail, type: /sport|marche/i.test(r.texte) ? "sport" : "routine", slugs: [] });
    }
    out.evts.sort((a, b) => a.debut - b.debut);
    out.points.sort((a, b) => a.min - b.min);
    return out;
  }

  // ---------- Rendu ----------
  function styleEvt(e) {
    const c = e.slugs.length ? couleur(e.slugs[0]) : null;
    return c ? `--c:${c}` : "";
  }
  function classeEvt(e) {
    return ["evt", "evt-" + e.type, e.slugs.length ? "evt-mat" : "", e.slugs.length > 1 ? "evt-multi" : ""].join(" ");
  }

  function colonne(S, d, pxMin, opts = {}) {
    const ev = evenements(S, d);
    const y = (m) => (m - H_DEBUT) * pxMin;
    let h = "";
    if (ev.conge) {
      h += `<div class="evt evt-conge" style="top:${y(9 * 60)}px;height:${y(18 * 60) - y(9 * 60)}px"><div class="evt-t">Congé</div><div class="evt-d">Repos complet</div></div>`;
    }
    for (const e of ev.evts) {
      const top = y(Math.max(e.debut, H_DEBUT)), haut = Math.max(y(Math.min(e.fin, H_FIN)) - top - 2, 14);
      const pauses = (e.pauses || []).map((p) => `<i class="pause" style="top:${(p - e.debut) * pxMin}px;height:${Math.max(PAUSE * pxMin, 3)}px" title="Pause 10 min · ${hm(p)}"></i>`).join("");
      const puces = e.slugs.length > 1 ? `<span class="evt-pts">${e.slugs.map((s) => `<b style="background:${couleur(s)}"></b>`).join("")}</span>` : "";
      const lien = opts.lien ? ` onclick="location.hash='#/jour/${D.iso(d)}'"` : "";
      h += `<div class="${classeEvt(e)}" style="${styleEvt(e)};top:${top}px;height:${haut}px"${lien} title="${esc(`${hm(e.debut)}–${hm(e.fin)} · ${e.bloc ? e.bloc + " · " : ""}${e.titre}`)}">${pauses}
        <div class="evt-h">${hm(e.debut)}–${hm(e.fin)}${e.bloc ? ` · ${e.bloc}` : ""}${puces}</div>
        <div class="evt-t">${esc(e.titre)}</div>${e.detail && opts.detail && haut >= 56 ? `<div class="evt-d">${esc(e.detail)}</div>` : ""}</div>`;
    }
    if (opts.points !== false) {
      for (const p of ev.points) {
        if (p.min < H_DEBUT || p.min > H_FIN) continue;
        h += `<div class="pt" style="top:${y(p.min)}px" title="${esc(hm(p.min) + " · " + p.titre)}"><span>${hm(p.min)} ${esc(p.titre)}</span></div>`;
      }
    }
    // Ligne « maintenant » (heure réelle, sur le jour affiché comme aujourd'hui)
    if (D.memeJour(d, D.aujourdhui())) {
      const n = new Date(), m = n.getHours() * 60 + n.getMinutes();
      if (m >= H_DEBUT && m <= H_FIN) h += `<div class="maintenant" style="top:${y(m)}px"></div>`;
    }
    return { html: h, ev };
  }

  function graduation(pxMin) {
    let h = "";
    for (let m = H_DEBUT; m <= H_FIN; m += 60) h += `<div class="heure" style="top:${(m - H_DEBUT) * pxMin}px"><span>${hm(m)}</span></div>`;
    return `<div class="grille-h">${h}</div><div></div>`;
  }
  const hauteur = (pxMin) => (H_FIN - H_DEBUT) * pxMin;

  // Vue semaine : lundi → dimanche, axe des heures à gauche.
  function semaine(S, lundi) {
    const px = 0.8;
    const auj = D.aujourdhui();
    const jours = [...Array(7)].map((_, i) => D.ajouterJours(lundi, i));
    let tete = `<div class="sem-tete"><div></div>`;
    let corps = `<div class="sem-corps" style="height:${hauteur(px)}px">${graduation(px)}`;
    for (const d of jours) {
      const ex = S.plan.examens.find((e) => D.memeJour(e.date, d));
      const j = S.plan.jours.find((x) => D.memeJour(x.date, d));
      const cls = ["sem-j", D.memeJour(d, auj) ? "auj" : "", d < auj ? "passe" : ""].join(" ");
      const phase = j && j.phase ? (j.phase.match(/Phase\s*\d/) || [""])[0] : "";
      tete += `<a class="${cls}" href="#/jour/${D.iso(d)}"><span class="sj">${D.JOURS_COURTS[d.getDay()]}</span><span class="nj">${d.getDate()}</span>
        ${ex ? `<span class="badge-ex" style="--c:${couleur(ex.slug)}">${esc(D.PAR_SLUG[ex.slug].court)}</span>` : j && j.conge ? `<span class="badge-gris">Congé</span>` : phase ? `<span class="badge-gris">${esc(phase)}</span>` : `<span class="badge-vide"></span>`}</a>`;
      const col = colonne(S, d, px, { lien: true, points: false });
      corps += `<div class="sem-col ${D.memeJour(d, auj) ? "auj" : ""} ${!j && !ex ? "hors" : ""}">${col.html}</div>`;
    }
    tete += `</div>`;
    corps += `</div>`;
    return `<div class="agenda semaine">${tete}<div class="sem-defil">${corps}</div></div>`;
  }

  // Vue journée : une colonne large avec détail, pauses et repères (réveil, coucher…).
  function journee(S, d, opts = {}) {
    const px = opts.px || 1.05;
    const col = colonne(S, d, px, { detail: true });
    const ev = col.ev;
    if (!ev.jour && !ev.examen) return null;
    const travail = ev.evts.filter((e) => e.type === "travail" || e.type === "rattrapage" || e.type === "leger").reduce((s, e) => s + (e.fin - e.debut) - (e.pauses || []).length * PAUSE, 0);
    const resume = ev.conge ? "Congé" : `${Math.floor(travail / 60)} h ${String(travail % 60).padStart(2, "0")} de travail prévu${ev.examen ? " + l'examen" : ""}`;
    return `<div class="agenda journee">
      <div class="jour-resume"><span>${esc(resume)}</span><span class="muet">Pauses de 10 min toutes les 50 min (hachures)</span></div>
      <div class="jour-corps" style="height:${hauteur(px)}px">${graduation(px)}<div class="jour-col">${col.html}</div></div>
    </div>`;
  }

  function lundiDe(d) { return D.ajouterJours(d, -((d.getDay() + 6) % 7)); }

  window.A = { evenements, semaine, journee, lundiDe, hm };
})();
