/* Écriture au stylet (22.12) sur les fiches et sur les PDF. Apple Pencil seulement : le doigt fait toujours défiler.
   Les traits sont gardés sur l'appareil (IndexedDB, clé « encre:… ») jusqu'à « Effacer ». Coordonnées relatives à la page
   (largeur de la page = 1000) : même place à tous les zooms, fiche vide ou remplie, plein écran ou écran partagé. */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg", COULEURS = { noir: "#16161a", rouge: "#d11a1a" };
  const TRAIT = 1.9, GOMME = 9; // en millièmes de la largeur de la page
  const MEM = new Map();        // clé → { pages: { n: [trait] }, hist, pret, timer, vues }
  let outil = "noir", parTouch = false;

  // Barre affichée sur une tablette tactile, ou dès qu'un stylet a servi sur cet appareil.
  const dispo = () => localStorage.getItem("stylet") === "1" || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) >= 700);

  function encre(cle) {
    let e = MEM.get(cle);
    if (!e) {
      e = { pages: {}, hist: [], timer: null, vues: new Set(), charge: false };
      e.pret = window.STOCK.pdf.lire("encre:" + cle).then((g) => { if (g && g.pages) e.pages = g.pages; }, () => {}).then(() => { e.charge = true; });
      MEM.set(cle, e);
    }
    return e;
  }
  function garder(cle, vite) {
    const e = MEM.get(cle);
    clearTimeout(e.timer);
    const f = () => { e.timer = null; window.STOCK.pdf.ecrire("encre:" + cle, { v: 1, pages: e.pages }); };
    if (vite) f(); else e.timer = setTimeout(f, 300);
  }
  // L'app passe en arrière-plan : écrire tout de suite ce qui attend
  const toutGarder = () => MEM.forEach((e, cle) => { if (e.timer) garder(cle, true); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") toutGarder(); });
  window.addEventListener("pagehide", toutGarder);

  // Les tableaux de traits ne sont jamais modifiés sur place : « Annuler » reprend l'état précédent.
  function changer(cle, n, traits) {
    const e = MEM.get(cle);
    e.hist.push(e.pages); if (e.hist.length > 100) e.hist.shift();
    e.pages = { ...e.pages, [n]: traits };
    if (!traits.length) delete e.pages[n];
    garder(cle); e.vues.forEach((v) => v.peindre());
  }

  function chemin(p) { // courbe lissée par les milieux ; un point seul reste visible
    if (p.length < 4) return `M${p[0]} ${p[1]}l.01 0`;
    let d = `M${p[0]} ${p[1]}`;
    for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i]} ${p[i + 1]} ${((p[i] + p[i + 2]) / 2).toFixed(1)} ${((p[i + 1] + p[i + 3]) / 2).toFixed(1)}`;
    return d + `L${p[p.length - 2]} ${p[p.length - 1]}`;
  }
  function tracer(t) {
    const s = document.createElementNS(NS, "path");
    s.setAttribute("d", chemin(t.p)); s.setAttribute("stroke", COULEURS[t.c] || COULEURS.noir);
    return s;
  }
  function touche(t, x, y) { // la gomme touche-t-elle ce trait ?
    const p = t.p, r2 = GOMME * GOMME;
    for (let i = 0; i < p.length; i += 2) {
      const ax = p[i], ay = p[i + 1], bx = i + 2 < p.length ? p[i + 2] : ax, by = i + 2 < p.length ? p[i + 3] : ay;
      const l2 = (bx - ax) ** 2 + (by - ay) ** 2, k = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2)) : 0;
      if ((ax + k * (bx - ax) - x) ** 2 + (ay + k * (by - ay) - y) ** 2 <= r2) return true;
    }
    return false;
  }

  /* zone : élément qui contient les pages · o.cle · o.sel : sélecteur des pages · o.barre : où mettre les boutons
     o.page() : page visée par « Effacer » (sinon tout le document) */
  function attacher(zone, o) {
    const e = encre(o.cle);
    const pages = () => [...zone.querySelectorAll(o.sel)];
    const calque = (pg) => {
      let s = pg.querySelector(":scope > svg.encre");
      if (!s) { s = document.createElementNS(NS, "svg"); s.setAttribute("class", "encre"); s.setAttribute("viewBox", "0 0 1000 1000"); s._t = null; pg.appendChild(s); }
      return s;
    };
    const vue = {
      peindre() {
        if (!zone.isConnected) { e.vues.delete(vue); obs.disconnect(); return; }
        pages().forEach((pg, i) => {
          const t = e.pages[i + 1];
          if (!t && !pg.querySelector(":scope > svg.encre")) return;
          const s = calque(pg);
          if (s._t !== t) { s._t = t; s.replaceChildren(...(t || []).map(tracer)); }
        });
        boutons();
      },
    };
    const obs = new MutationObserver(() => vue.peindre()); // la fiche est recomposée quand les polices arrivent
    obs.observe(zone, { childList: true });

    // ----- Barre d'outils
    const barre = document.createElement("div");
    barre.className = "encre-barre hors-feuille";
    barre.innerHTML = `<button type="button" class="btn" data-o="noir"><i style="background:${COULEURS.noir}"></i>Stylo</button><button type="button" class="btn" data-o="rouge"><i style="background:${COULEURS.rouge}"></i>Rouge</button><button type="button" class="btn" data-o="gomme">Gomme</button><span></span><button type="button" class="btn" data-o="annuler">Annuler</button><button type="button" class="btn" data-o="effacer">${o.page ? "Effacer la page" : "Effacer"}</button>`;
    function boutons() {
      barre.hidden = !dispo();
      zone.classList.toggle("encre-zone", !barre.hidden);
      barre.querySelectorAll("[data-o]").forEach((b) => {
        const a = b.dataset.o;
        if (a === "annuler") b.disabled = !e.hist.length;
        else if (a === "effacer") b.disabled = !Object.keys(e.pages).length;
        else { b.classList.toggle("actif", a === outil); b.setAttribute("aria-pressed", a === outil); }
      });
    }
    barre.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-o]"), a = b && b.dataset.o;
      if (!a) return;
      if (a === "annuler") { if (e.hist.length) { e.pages = e.hist.pop(); garder(o.cle); e.vues.forEach((v) => v.peindre()); } }
      else if (a === "effacer") {
        const n = o.page && o.page();
        if (n && !e.pages[n]) { window.UI.toast("Rien d'écrit sur cette page."); return; }
        if (!confirm(n ? `Effacer ton écriture sur la page ${n} ?` : "Effacer toute ton écriture sur cette fiche ?")) return;
        if (n) changer(o.cle, n, []);
        else { e.hist.push(e.pages); e.pages = {}; garder(o.cle); e.vues.forEach((v) => v.peindre()); }
      } else { outil = a; boutons(); }
    });
    o.barre(barre);

    // ----- Trait en cours
    let tr = null;
    function point(x, y) { const r = tr.rect(); return [+(((x - r.left) / r.width) * 1000).toFixed(1), +(((y - r.top) / r.width) * 1000).toFixed(1)]; }
    function debut(cible, x, y, id) {
      const pg = cible.closest && cible.closest(o.sel);
      if (!pg || !e.charge) return false;
      const n = pages().indexOf(pg) + 1;
      tr = { id, n, rect: () => pg.getBoundingClientRect(), gomme: outil === "gomme", p: [], c: outil };
      if (tr.gomme) tr.reste = e.pages[n] || [];
      else { tr.p = point(x, y); tr.el = tracer(tr); calque(pg).appendChild(tr.el); }
      if (tr.gomme) bouge(x, y);
      return true;
    }
    function bouge(x, y) {
      const [a, b] = point(x, y);
      if (tr.gomme) {
        const [a0, b0] = tr.der || [a, b], pas = Math.max(1, Math.ceil(Math.hypot(a - a0, b - b0) / GOMME)); // geste rapide : points intermédiaires
        tr.der = [a, b];
        let r = tr.reste;
        for (let i = 1; i <= pas; i++) r = r.filter((t) => !touche(t, a0 + ((a - a0) * i) / pas, b0 + ((b - b0) * i) / pas));
        if (r.length !== tr.reste.length) { const s = calque(pages()[tr.n - 1]); [...s.children].forEach((c, i) => { if (!r.includes(tr.reste[i])) c.remove(); }); tr.reste = r; s._t = null; }
        return;
      }
      const p = tr.p, k = p.length;
      if (Math.hypot(a - p[k - 2], b - p[k - 1]) < 0.6) return;
      p.push(a, b);
      tr.el.setAttribute("d", chemin(p));
    }
    function fin(abandon) {
      const t = tr; tr = null;
      if (!t) return;
      const avant = e.pages[t.n] || [];
      if (t.el) t.el.remove();
      if (!abandon && barre.hidden) { localStorage.setItem("stylet", "1"); boutons(); } // à la fin du premier trait : sinon la page se décalerait en pleine écriture
      if (abandon) { const pg = pages()[t.n - 1]; if (pg) calque(pg)._t = null; vue.peindre(); return; }
      if (t.gomme) { if (t.reste.length !== avant.length) changer(o.cle, t.n, t.reste); }
      else changer(o.cle, t.n, [...avant, { c: t.c, p: t.p }]);
    }

    // iPad : les événements « touch » disent si c'est le Pencil, et preventDefault y bloque le défilement.
    const passif = { passive: false };
    const bloquer = (ev) => { if (ev.cancelable) ev.preventDefault(); };
    zone.addEventListener("touchstart", (ev) => {
      for (const t of ev.changedTouches) if (t.touchType === "stylus") {
        if (tr && !parTouch) fin(true); // commencé par l'événement « pointer » juste avant : une seule voie
        parTouch = true;
        if (!tr && debut(t.target, t.clientX, t.clientY, t.identifier)) bloquer(ev);
      }
      if (tr) bloquer(ev); // paume ou doigt posé pendant l'écriture
    }, passif);
    zone.addEventListener("touchmove", (ev) => {
      if (!tr) return;
      bloquer(ev);
      if (parTouch) for (const t of ev.changedTouches) if (t.identifier === tr.id) bouge(t.clientX, t.clientY);
    }, passif);
    const leve = (ev) => { if (tr && parTouch) for (const t of ev.changedTouches) if (t.identifier === tr.id) { bloquer(ev); fin(); break; } };
    zone.addEventListener("touchend", leve, passif);
    zone.addEventListener("touchcancel", leve, passif);

    // Autres appareils à stylet (Windows, Android)
    zone.addEventListener("pointerdown", (ev) => {
      if (parTouch || ev.pointerType !== "pen" || tr) return;
      if (debut(ev.target, ev.clientX, ev.clientY, ev.pointerId)) { ev.preventDefault(); try { zone.setPointerCapture(ev.pointerId); } catch (x) { /* */ } }
    });
    zone.addEventListener("pointermove", (ev) => {
      if (parTouch || !tr || ev.pointerId !== tr.id) return;
      const l = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
      (l.length ? l : [ev]).forEach((x) => bouge(x.clientX, x.clientY));
    });
    const lache = (ev) => { if (!parTouch && tr && ev.pointerId === tr.id) fin(); };
    zone.addEventListener("pointerup", lache);
    zone.addEventListener("pointercancel", lache);

    e.vues.add(vue);
    boutons();
    e.pret.then(() => vue.peindre());
    return { detacher() { e.vues.delete(vue); obs.disconnect(); if (e.timer) garder(o.cle, true); } };
  }

  // Fiche : même écriture sur la vue à trous et sur la vue remplie
  function fiche(racine, ch) {
    const cadre = racine.querySelector("[data-feuille]");
    if (cadre) attacher(cadre, { cle: "fiche:" + ch, sel: ".f-page", barre: (b) => racine.querySelector(".f-zone").before(b) });
  }

  window.STYLET = { attacher, fiche };
})();
