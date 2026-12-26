/* Rendu Markdown minimal et sûr (tout le HTML du texte est échappé).
   Gère : titres, paragraphes, gras, italique, barré, code, blocs de code,
   citations, listes imbriquées, cases à cocher, tableaux, liens, règles. */
(function () {
  "use strict";

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function slug(s) {
    return String(s)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/<[^>]+>/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
  }

  // Texte brut (sans marques Markdown) : pour les titres de navigation, les comparaisons.
  function brut(s) {
    return String(s)
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\*\*|__|~~/g, "")
      .replace(/(^|[^\w*])\*([^*]+)\*/g, "$1$2")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .trim();
  }

  function lienSur(url) {
    url = url.trim();
    if (/^(https?:|mailto:|#)/i.test(url)) return url;
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return null; // javascript:, data:, etc. refusés
    return url; // chemin relatif : traité par l'application
  }

  // Formules LaTeX : $…$ (dans le texte) et $$…$$ (centrée), rendues par KaTeX (app/katex/, hors ligne).
  function formule(tex, bloc) {
    if (window.katex) {
      try { return window.katex.renderToString(tex, { displayMode: bloc, throwOnError: false, output: "html", strict: "ignore" }); }
      catch (e) { /* formule invalide : on montre le texte */ }
    }
    return '<span class="tex-brut">' + esc(tex) + "</span>";
  }

  function inline(src) {
    // 1. Mettre de côté les formules, le code et les échappements
    const reserve = [];
    const garder = (html) => "\u0000" + (reserve.push(html) - 1) + "\u0000";
    let s = String(src);
    s = s.replace(/\$\$([\s\S]+?)\$\$|(^|[^\\$])\$(?!\s)([^$\n]*?[^\s\\$])\$(?!\d)/g, (m, bloc, avant, tex) =>
      bloc !== undefined ? garder(formule(bloc.trim(), true)) : avant + garder(formule(tex, false)));
    s = s.replace(/\\([\\`*_{}\[\]()#+\-.!|~>])/g, (m, c) => garder(esc(c)));
    s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (m, f, code) => garder("<code>" + esc(code.trim()) + "</code>"));
    // 2. Liens (avant l'échappement, on échappe les morceaux)
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, texte, url) => {
      const u = lienSur(url);
      if (!u) return m;
      const ext = /^https?:/i.test(u) ? ' target="_blank" rel="noopener"' : "";
      const attr = /^https?:|^mailto:|^#/i.test(u) ? `href="${esc(u)}"` : `href="#/doc/${esc(u)}" data-relatif="${esc(u)}"`;
      return garder(`<a ${attr}${ext}>`) + texte + garder("</a>");
    });
    // 3. Échapper le reste
    s = esc(s);
    // 4. Emphases
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
    s = s.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_]+?)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/(^|[^\w])_(?!\s)([^_]+?)_(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+?)~~/g, "<del>$1</del>");
    // 5. Remettre les morceaux gardés
    s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => reserve[+i]);
    return s;
  }

  function cellules(ligne) {
    let l = ligne.trim();
    if (l.startsWith("|")) l = l.slice(1);
    if (l.endsWith("|") && !l.endsWith("\\|")) l = l.slice(0, -1);
    const out = [];
    let cur = "";
    let dansCode = false, dansMath = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === "\\" && l[i + 1] === "|") { cur += "\\|"; i++; continue; }
      if (c === "`" && !dansMath) dansCode = !dansCode;
      if (c === "$" && !dansCode && l[i - 1] !== "\\") dansMath = !dansMath;
      if (c === "|" && !dansCode && !dansMath) { out.push(cur.trim()); cur = ""; continue; }
      cur += c;
    }
    out.push(cur.trim());
    return out;
  }

  const RE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
  const RE_LISTE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const RE_TITRE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
  const RE_HR = /^\s*([-*_])(\s*\1){2,}\s*$/;

  function estDebutBloc(l, suivante) {
    return (
      RE_TITRE.test(l) ||
      RE_HR.test(l) ||
      /^\s*```/.test(l) ||
      /^\s*>/.test(l) ||
      RE_LISTE.test(l) ||
      (l.includes("|") && suivante !== undefined && RE_SEP.test(suivante))
    );
  }

  function rendreListe(lignes, i0, opts) {
    // Construit une liste imbriquée à partir de lignes de liste consécutives.
    const items = []; // {indent, ordonne, texte, debut}
    let i = i0;
    while (i < lignes.length) {
      const l = lignes[i];
      const m = l.match(RE_LISTE);
      if (m) {
        items.push({ indent: m[1].replace(/\t/g, "    ").length, ordonne: /\d/.test(m[2]), num: parseInt(m[2], 10), texte: m[3] });
        i++;
        continue;
      }
      if (/^\s*$/.test(l)) {
        // ligne vide : la liste continue seulement si la suivante est un item ou une suite indentée
        const n = lignes[i + 1];
        if (n !== undefined && (RE_LISTE.test(n) || /^\s{2,}\S/.test(n)) && items.length) { i++; continue; }
        break;
      }
      if (/^\s+\S/.test(l) && items.length && !estDebutBloc(l.trim(), lignes[i + 1])) {
        items[items.length - 1].texte += " " + l.trim();
        i++;
        continue;
      }
      if (items.length && !estDebutBloc(l, lignes[i + 1]) && !/^\s*$/.test(l) && /^\S/.test(l)) {
        // continuation paresseuse
        items[items.length - 1].texte += " " + l.trim();
        i++;
        continue;
      }
      break;
    }
    // Arbre
    let html = "";
    const pile = []; // {indent, tag}
    for (const it of items) {
      while (pile.length && it.indent < pile[pile.length - 1].indent) {
        html += "</li></" + pile.pop().tag + ">";
      }
      let haut = pile[pile.length - 1];
      const tagVoulu = it.ordonne ? "ol" : "ul";
      if (haut && it.indent === haut.indent && haut.tag !== tagVoulu) {
        html += "</li></" + pile.pop().tag + ">";
        haut = pile[pile.length - 1];
      }
      if (!haut || it.indent > haut.indent) {
        const tag = it.ordonne ? "ol" : "ul";
        const start = it.ordonne && it.num !== 1 ? ` start="${it.num}"` : "";
        pile.push({ indent: it.indent, tag });
        html += `<${tag}${start}>`;
      } else {
        html += "</li>";
      }
      let t = it.texte;
      const tache = t.match(/^\[( |x|X)\]\s+(.*)$/);
      if (tache) {
        const coche = tache[1] !== " ";
        html += `<li class="tache${coche ? " fait" : ""}"><span class="case" aria-hidden="true">${coche ? "✓" : ""}</span><span class="txt">` + inline(tache[2]) + "</span>";
      } else {
        html += "<li>" + inline(t);
      }
    }
    while (pile.length) html += "</li></" + pile.pop().tag + ">";
    return { html, fin: i };
  }

  function rendre(texte, opts) {
    opts = opts || {};
    const lignes = String(texte).replace(/\r\n?/g, "\n").split("\n");
    let html = "";
    const titres = [];
    const idsVus = {};
    let i = 0;
    while (i < lignes.length) {
      const l = lignes[i];
      if (/^\s*$/.test(l)) { i++; continue; }

      // Bloc de code
      const fence = l.match(/^\s*```\s*([\w-]*)/);
      if (fence) {
        const code = [];
        i++;
        while (i < lignes.length && !/^\s*```\s*$/.test(lignes[i])) code.push(lignes[i++]);
        i++;
        html += `<pre class="code"><code>${esc(code.join("\n"))}</code></pre>`;
        continue;
      }

      // Titre
      const t = l.match(RE_TITRE);
      if (t) {
        const niv = t[1].length;
        let id = slug(brut(t[2])) || "section";
        if (idsVus[id]) id += "-" + ++idsVus[id]; else idsVus[id] = 1;
        titres.push({ niveau: niv, texte: brut(t[2]), id });
        html += `<h${niv} id="${id}">${inline(t[2])}</h${niv}>`;
        i++;
        continue;
      }

      if (RE_HR.test(l)) { html += "<hr>"; i++; continue; }

      // Citation
      if (/^\s*>/.test(l)) {
        const bloc = [];
        while (i < lignes.length && /^\s*>/.test(lignes[i])) bloc.push(lignes[i++].replace(/^\s*>\s?/, ""));
        const interne = rendre(bloc.join("\n"), opts).html;
        let cls = "";
        if (/^\s*(\*\*)?(⚠|attention|piège|piege)/i.test(bloc[0])) cls = ' class="alerte"';
        html += `<blockquote${cls}>${interne}</blockquote>`;
        continue;
      }

      // Tableau
      if (l.includes("|") && i + 1 < lignes.length && RE_SEP.test(lignes[i + 1])) {
        const ent = cellules(l);
        i += 2;
        const corps = [];
        while (i < lignes.length && lignes[i].includes("|") && !/^\s*$/.test(lignes[i])) corps.push(cellules(lignes[i++]));
        html += '<div class="table-wrap"><table><thead><tr>' + ent.map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>";
        for (const r of corps) {
          html += "<tr>";
          for (let k = 0; k < ent.length; k++) html += `<td>${inline(r[k] || "")}</td>`;
          html += "</tr>";
        }
        html += "</tbody></table></div>";
        continue;
      }

      // Liste
      if (RE_LISTE.test(l)) {
        const r = rendreListe(lignes, i, opts);
        html += r.html;
        i = r.fin;
        continue;
      }

      // Paragraphe
      const para = [];
      while (i < lignes.length && !/^\s*$/.test(lignes[i]) && !(para.length && estDebutBloc(lignes[i], lignes[i + 1]))) {
        para.push(lignes[i]);
        i++;
      }
      const contenu = para.map((p) => (/\s{2,}$/.test(p) ? inline(p.trim()) + "<br>" : inline(p.trim()))).join("\n");
      html += `<p>${contenu}</p>`;
    }
    return { html, titres };
  }

  window.MD = { rendre, inline, esc, slug, brut, cellules };
})();
