/* Fiche en écran partagé (22.12) : la version complétée (à gauche) et ma version, feuille à trous + stylet (à droite).
   iPad couché : gauche / droite ; iPad debout et téléphone : haut / bas. Les deux côtés défilent ensemble, au même endroit.
   Même moteur que la fiche (feuille.js), même écriture (stylet.js, clé « fiche:<chemin> »). */
(function () {
  "use strict";
  let ouverte = null;

  function fermer() {
    if (!ouverte) return;
    const { boite, encre, taille } = ouverte;
    ouverte = null;
    taille.disconnect(); encre.detacher(); boite.remove();
    document.body.classList.remove("compare-ouvert");
  }

  function ouvrir(texte, chemin, matiere) {
    fermer();
    const boite = document.createElement("div");
    boite.className = "lecteur partage comparer";
    const cote = (nom, titre, vide) => `<div class="lect-cote ${nom}"><div class="comp-titre">${titre}</div><div class="lect-pages"><div class="f-zone">${window.FEUILLE.html(texte, chemin, matiere, vide)}</div></div></div>`;
    boite.innerHTML = `<div class="lect-barre"><button type="button" class="btn" data-l="retour">← Fermer</button><span class="lect-titre"></span>
      <button type="button" class="btn" data-l="moins" aria-label="Réduire">−</button><button type="button" class="btn" data-l="plus" aria-label="Agrandir">+</button></div>
      <div class="lect-corps">${cote("gauche", "Version complétée", false)}<div class="lect-sep" role="separator" aria-label="Taille des deux côtés"></div>${cote("droite", "Ma version", true)}</div>`;
    boite.querySelector(".lect-titre").textContent = (texte.match(/^#\s+(.*)$/m) || [null, "Fiche"])[1].replace(/\$/g, "");
    document.body.appendChild(boite);
    document.body.classList.add("compare-ouvert");

    const corps = boite.querySelector(".lect-corps"), vues = [...boite.querySelectorAll(".lect-pages")], zones = vues.map((v) => v.querySelector(".f-zone"));
    zones.forEach((z) => window.FEUILLE.brancher(z));
    const encre = window.STYLET.attacher(zones[1].querySelector("[data-feuille]"), { cle: "fiche:" + chemin, sel: ".f-page", barre: (b) => boite.querySelector(".lect-barre").after(b) });

    // Défilement lié : le côté touché en dernier mène, l'autre suit (en largeurs de page : juste même si les côtés n'ont pas la même taille).
    let meneur = 0, zoom = 1;
    const lier = () => {
      const a = vues[meneur], b = vues[1 - meneur], k = zones[1 - meneur].offsetWidth / zones[meneur].offsetWidth;
      b.scrollTop = a.scrollTop * k; b.scrollLeft = a.scrollLeft * k;
    };
    vues.forEach((v, i) => {
      for (const t of ["touchstart", "pointerdown", "wheel"]) v.addEventListener(t, () => { meneur = i; }, { passive: true, capture: true });
      v.addEventListener("scroll", () => { if (meneur === i) lier(); }, { passive: true });
    });

    // La feuille prend la largeur de sa zone (echelle() de feuille.js, appelée par « resize ») ; l'endroit regardé reste au même endroit.
    function mettre(nouveau) {
      const v = vues[meneur], z = zones[meneur], l = z.offsetWidth, x = (v.scrollLeft + v.clientWidth / 2) / l, y = (v.scrollTop + v.clientHeight / 2) / l, haut = v.scrollTop < 2;
      zoom = Math.min(4, Math.max(1, nouveau));
      vues.forEach((w, i) => {
        const large = Math.max(100, (w.clientWidth - 16) * zoom);
        zones[i].style.width = large + "px";
        zones[i].querySelector("[data-feuille]").classList.toggle("grand", large > 794); // sans « grand », feuille.js s'arrête à 1,25
      });
      window.dispatchEvent(new Event("resize"));
      v.scrollLeft = x * z.offsetWidth - v.clientWidth / 2;
      v.scrollTop = haut ? 0 : y * z.offsetWidth - v.clientHeight / 2;
      lier();
      boite.querySelector("[data-l=moins]").disabled = zoom <= 1;
      boite.querySelector("[data-l=plus]").disabled = zoom >= 4;
    }
    boite.querySelector("[data-l=plus]").onclick = () => mettre(zoom * 1.25);
    boite.querySelector("[data-l=moins]").onclick = () => mettre(zoom / 1.25);
    boite.querySelector("[data-l=retour]").onclick = fermer;
    window.LECTEUR.separateur(corps, corps.querySelector(".lect-sep"));
    let larg = "";
    const taille = new ResizeObserver(() => { const l = vues.map((v) => v.clientWidth).join(); if (l !== larg) { larg = l; mettre(zoom); } }); // rotation, barre du milieu
    vues.forEach((v) => taille.observe(v));
    ouverte = { boite, encre, taille };
    mettre(1);
  }

  window.addEventListener("hashchange", fermer);
  window.COMPARER = { ouvrir, fermer };
})();
