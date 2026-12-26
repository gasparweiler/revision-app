/* Fiche affichée comme une feuille A4 (mémoire visuelle de Gaspar, 16.12).
   La feuille vide (écriture de mémoire) et la feuille remplie (vérification) sont LA MÊME page :
   le contenu est seulement rendu invisible, donc chaque titre reste exactement à la même place. */
(function () {
  "use strict";
  const { esc, rendre } = window.MD;
  const L = 794, H = 1123;             // A4 à 96 points par pouce
  const TAILLES = [12.5, 12, 11.5, 11, 10.7]; // compact, vue d'ensemble : une page si possible ; sinon plusieurs pages à 12
  const COULEURS = ["#1769c2", "#23833c", "#8a3fc0", "#b06a00", "#0a8296", "#c2397a"];

  // Le type d'une rubrique fixe sa couleur : toujours la même d'une fiche à l'autre.
  function couleur(titre, i) {
    if (/pi[eè]ges?|pitfall|trap/i.test(titre)) return "#cc2b1d";
    if (/formulaire|polycopi/i.test(titre)) return "#6b6b73";
    return COULEURS[i % COULEURS.length];
  }

  // Fiche à trous (20.12) : un texte qui contient [[…]] est affiché en mini-cours sur deux colonnes.
  // [[…]] = à retrouver (vide à l'étape 1, bleu à l'étape 2) ; @@…@@ = formule encadrée ;
  // {C} ♥ par cœur, {A4} ma feuille, {E} mon erreur, {H} hors cours, {F9} formulaire p. 9 ; bloc ```svg = schéma.
  const ETIQ = { C: ["coeur", "♥", "♥"], A4: ["a4", "ma feuille", "my sheet"], E: ["err", "mon erreur", "my mistake"], H: ["hors", "hors cours", "not in course"] };
  const TEINTES = ["#a5d3ff", "#d8bdff", "#93e6dc", "#ffc2dd", "#ffe27a", "#c9d4ff", "#ffcfa8", "#cdeaf5"];
  const teinte = (t, i) => /pi[eè]ges?|pitfall/i.test(t) ? "#ffb0ab" : /m[eé]thod/i.test(t) ? "#b0eaa2" : /on me demande|asked/i.test(t) ? "#ffd383" : TEINTES[i % TEINTES.length];
  const aTrous = (t) => /\[\[/.test(t || "");
  function rendreTrous(x, anglais) {
    const svgs = [];
    const texte = (s) => s.replace(/(<text[^>]*?) fill="([^"]+)"/g, '$1 style="fill:$2"');
    // Grandes fractions, et ponctuation collée à la formule (jamais seule en début de ligne).
    const maths = (s) => s.replace(/(^|[^$\\])\$(?!\$)([^$\n]+)\$(?!\$)([.,;:]?)/g, (m, av, f, p) => av + "$" + (/\\frac/.test(f) && !/\^\{[^}]*\\frac/.test(f) ? "\\displaystyle " : "") + f + (p ? "\\text{" + p + "}" : "") + "$");
    x = x.replace(/```svg *(\w*)\n([\s\S]*?)```/g, (m, cote, s) => /<script|<foreignObject|\son\w+\s*=|javascript:/i.test(s) ? "" : `\n\nSCHEMA${svgs.push(`<div class="t-svg ${esc(cote)}">${texte(s)}</div>`) - 1}FIN\n\n`);
    x = x.replace(/ ([?!;:»])/g, "\u00a0$1").replace(/« /g, "«\u00a0"); // pas de « ? » seul au début d'une ligne
    x = x.replace(/\]\]([.,;)])/g, "$1]]"); // la ponctuation qui suit un trou entre dedans
    return rendre(maths(x)).html
      .replace(/@@([\s\S]+?)@@/g, '<span class="t-cadre">$1</span>')
      .replace(/\[\[/g, '<span class="t-trou"><span>').replace(/\]\]/g, "</span></span>")
      .replace(/\s*\{(C|A4|E|H|F\d+)\}/g, (m, e) => { const q = ETIQ[e] || ["form", "form. p. " + e.slice(1), "form. p. " + e.slice(1)]; return `\u00a0<span class="t-e t-${q[0]}">${q[anglais ? 2 : 1]}</span>`; })
      .replace(/<p>SCHEMA(\d+)FIN<\/p>/g, (m, i) => svgs[+i]);
  }

  function html(texte, chemin, matiere, vide) {
    const t = String(texte).replace(/\r\n?/g, "\n");
    const titre = (t.match(/^#\s+(.*)$/m) || [null, ""])[1];
    const morceaux = t.replace(/^#\s+.*\n?/m, "").split(/^##\s+/m);
    const intro = morceaux.shift().trim();
    if (!morceaux.length) return null; // pas de rubriques : affichage ordinaire
    if (aTrous(t)) {
      const anglais = /^Goal\s*:/m.test(intro);
      let k = 0;
      const b = morceaux.map((m) => {
        const j = m.indexOf("\n"), tt = m.slice(0, j).trim();
        return `<section class="f-bloc"><h2><span style="background:${teinte(tt, k)}">${rendreTrous(tt.replace(/\s*\{\w+\}$/, ""), anglais).replace(/<\/?p>/g, "")}</span>${rendreTrous("x" + (tt.match(/\s*\{\w+\}$/) || [""])[0], anglais).replace(/^<p>x|<\/p>$/g, "")}</h2><div class="f-corps">${rendreTrous(m.slice(j + 1), anglais)}</div></section>${/m[eé]thod|pi[eè]ge|pitfall|on me demande|asked/i.test(tt) ? "" : (k++, "")}`;
      }).join("");
      return `<div class="f-cadre trous${vide ? " vide" : ""}" data-feuille data-matiere="${esc(matiere)}" data-chemin="${esc(chemin)}">
        <div class="f-source doc" data-chemin="${esc(chemin)}"><div class="f-titre"><span>${esc(matiere.replace(/ I$| générale.*$/, ""))} ${rendre(titre.replace(/^(\d+\w?)\./, "$1 ·")).html.replace(/<\/?p>/g, "")}</span></div><div class="f-intro">${rendreTrous(intro, anglais)}</div>${b}</div></div>`;
    }
    const enLigne = (x) => rendre(x).html.replace(/^\s*<p>|<\/p>\s*$/g, "");
    let n = 0;
    const blocs = morceaux.map((m) => {
      const k = m.indexOf("\n");
      const tt = (k < 0 ? m : m.slice(0, k)).trim(), corps = k < 0 ? "" : m.slice(k + 1);
      return `<section class="f-bloc" style="--f:${couleur(tt, n++)}"><h2>${enLigne(tt)}</h2><div class="f-corps">${rendre(corps).html}</div></section>`;
    }).join("");
    return `<div class="f-cadre${vide ? " vide" : ""}" data-feuille data-matiere="${esc(matiere)}">
      <div class="f-source doc" data-chemin="${esc(chemin)}"><div class="f-titre">${enLigne(titre)}</div><div class="f-intro">${rendre(intro).html}</div>${blocs}</div></div>`;
  }

  // Coupe la suite des blocs en nCol pages (ordre gardé, jamais un bloc coupé) en minimisant la plus remplie.
  function repartir(h, nCol, esp) {
    const essai = (max) => {
      const cols = [[]]; let s = 0;
      h.forEach((x, i) => {
        const c = cols[cols.length - 1];
        if (c.length && s + esp + x > max) { cols.push([i]); s = x; } else { s += (c.length ? esp : 0) + x; c.push(i); }
      });
      return cols;
    };
    let a = Math.max(...h), b = h.reduce((x, y) => x + y + esp, 0);
    while (b - a > 1) { const m = (a + b) / 2; if (essai(m).length <= nCol) b = m; else a = m; }
    const cols = essai(b);
    while (cols.length < nCol) cols.push([]);
    return { cols, max: b };
  }

  function page(cadre, num, total) {
    const p = document.createElement("div");
    p.className = "f-page doc";
    p.innerHTML = `<div class="f-tete"></div><div class="f-cols"><div class="f-col"></div>${cadre.classList.contains("trous") ? '<div class="f-col"></div>' : ""}</div><div class="f-pied"><span>${cadre.dataset.matiere}</span><span>${total > 1 ? `${num} / ${total}` : ""}</span></div>`;
    return p;
  }

  function composer(cadre) {
    if (!cadre._src) {
      const s = cadre.querySelector(".f-source");
      cadre._src = { titre: s.querySelector(".f-titre"), intro: s.querySelector(".f-intro"), blocs: [...s.querySelectorAll(".f-bloc")] };
    }
    const { titre, intro, blocs } = cadre._src;
    const essayer = (nPages, taille, marge) => {
      cadre.replaceChildren();
      cadre.style.setProperty("--tm", (marge || 1) + "px");
      cadre.style.setProperty("--ft", taille + "px");
      const pages = [];
      for (let i = 0; i < nPages; i++) { const p = page(cadre, i + 1, nPages); cadre.appendChild(p); pages.push(p); }
      pages[0].querySelector(".f-tete").append(titre, intro);
      const cols = pages.flatMap((p) => [...p.querySelectorAll(".f-col")]);
      // Mesure dans la première page, à la vraie largeur, sans étirement.
      cadre.classList.add("mesure");
      blocs.forEach((b) => cols[0].appendChild(b));
      ajusterFormules(blocs);
      const hs = blocs.map((b) => b.offsetHeight);
      blocs.forEach((b) => b.remove());
      const dispo = Math.min(...pages.map((p) => p.querySelector(".f-cols").clientHeight));
      cadre.classList.remove("mesure");
      const deux = cadre.classList.contains("trous");
      const r = repartir(hs, deux ? nPages * 2 : nPages, deux ? 10 : 6);
      r.cols.forEach((ids, c) => ids.forEach((i) => cols[c].appendChild(blocs[i])));
      return r.max <= dispo;
    };
    let ok = false;
    const tailles = cadre.classList.contains("trous") ? [13, 12.7, 12.4, 12.1, 11.8, 11.5] : TAILLES; // à trous : jamais trop petit, il faut pouvoir écrire dedans
    for (const t of tailles) if ((ok = essayer(1, t))) break;
    for (let n = 2; n <= 8 && !ok; n++) ok = essayer(n, cadre.classList.contains("trous") ? 12.7 : 12);
    // À trous : la place libre agrandit les trous, pour pouvoir écrire dedans.
    if (ok && cadre.classList.contains("trous")) {
      const n = cadre.children.length, t = parseFloat(cadre.style.getPropertyValue("--ft"));
      for (const m of [7, 6, 5, 4, 3, 2, 1]) if (essayer(n, t, m)) break;
    }
    cadre.classList.toggle("deborde", !ok);
    cadre.classList.toggle("plusieurs", cadre.children.length > 1); // pas de cadres étirés sur plusieurs pages
    echelle(cadre);
  }

  // Une formule centrée plus large que la colonne est réduite, jamais coupée.
  function ajusterFormules(blocs) {
    for (const b of blocs) for (const d of b.querySelectorAll(".katex-display")) {
      d.style.fontSize = "";
      const f = d.querySelector(".katex-html");
      if (!f) continue;
      const large = [...f.children].reduce((s, x) => s + x.getBoundingClientRect().width, 0);
      const place = d.getBoundingClientRect().width;
      if (large > place) d.style.fontSize = Math.max(0.6, (place / large) * 0.98) + "em";
    }
  }

  function echelle(cadre) {
    const place = cadre.parentElement.clientWidth;
    const grand = cadre.classList.contains("grand");
    const k = grand ? Math.max(1, place / L) : Math.min(1.25, place / L);
    cadre.style.setProperty("--k", k);
    cadre.querySelectorAll(".f-page").forEach((p) => { p.style.marginBottom = p.offsetHeight * (k - 1) + 18 + "px"; });
    cadre.style.width = L * k + "px";
  }

  function brancher(racine) {
    const cadre = racine.querySelector("[data-feuille]");
    if (!cadre) return;
    composer(cadre);
    // Les polices des formules se chargent à l'affichage : recomposer une fois prêtes.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (document.body.contains(cadre)) composer(cadre); });
    racine.querySelectorAll("[data-action=feuille-zoom]").forEach((b) => b.addEventListener("click", () => {
      b.textContent = cadre.classList.toggle("grand") ? "Page entière" : "Agrandir";
      echelle(cadre);
    }));
    racine.querySelectorAll("[data-action=feuille-imprimer]").forEach((b) => b.addEventListener("click", () => {
      // App installée sur iPad / iPhone : iOS ignore window.print(). On ouvre le PDF de la fiche (outils/17-pdf-fiches.py)
      // dans le lecteur : pages à trous d'abord, puis pages remplies ; « Partager » → Imprimer ou Enregistrer.
      const ch = cadre.dataset.chemin;
      if (navigator.standalone !== true || !ch) { window.print(); return; }
      const pdf = ch.replace(/\/([^/]+)\.md$/, "/pdf/$1.pdf");
      const page = cadre.classList.contains("vide") ? 1 : cadre.querySelectorAll(".f-page").length + 1;
      location.hash = "#/pdf/" + encodeURIComponent(pdf) + "?page=" + page;
    }));
  }
  window.addEventListener("resize", () => document.querySelectorAll("[data-feuille]").forEach((c) => { if (c._src) echelle(c); }));

  window.FEUILLE = { html, brancher, aTrous };
})();
