/* Statuts lus dans le TAB : reconnaissance (signature d'image, puis texte), effet sur les conditions Prime
 * (infertilité, spasmes, Perfect Diet) et affichage (statuts actuels, lignes non lues, statuts appris). */
(function (global) {
  'use strict';
  const { $, el } = global.IsleOutils;

  const SEUIL_STATUT = 0.015; // même statut : ≤ 0.008 mesuré (y compris couleurs saturées) ; statuts différents : ≥ 0.033
  const STABILITE_STATUT = 3; // une ligne inconnue doit être vue identique sur 3 lectures de suite
  const SEUIL_TEXTE = 0.035;  // écart moyen mesuré : 0,000 à 0,010 sur les statuts, jusqu'à 0,02 sur les aliments
  const CATEGORIES = {
    neutre: { libelle: 'Sans danger', couleur: '#8fb3bf' },
    infertile: { libelle: 'Infertilité', couleur: '#ff5c5c' },
    spasmes: { libelle: 'Spasmes musculaires', couleur: '#ff5c5c' },
    diete: { libelle: 'Perfect Diet', couleur: '#7be07b' },
  };

  // ---------- Lecture de texte ----------
  // Nombre minimal de fautes pour trouver `motif` n'importe où dans `texte` (lettres mal lues tolérées).
  function fautes(texte, motif) {
    const t = texte.toLowerCase(), p = motif.toLowerCase();
    let prec = new Array(t.length + 1).fill(0);
    for (let i = 1; i <= p.length; i++) {
      const cour = [i];
      for (let j = 1; j <= t.length; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (p[i - 1] === t[j - 1] ? 0 : 1));
      prec = cour;
    }
    return Math.min(...prec);
  }

  // Certaines lettres (f, P, S…) n'existent pas dans le texte de référence : la tolérance aux fautes compense.
  function classerTexte(texte) {
    // « Temporarily Infertile » est souvent lu sans son « T » (non appris) : d'où « temporar » en plus.
    if (fautes(texte, 'infertil') <= 2 || fautes(texte, 'temporar') <= 2) return 'infertile';
    if (fautes(texte, 'spasm') <= 1) return 'spasmes';
    if (fautes(texte, 'perfect diet') <= 3) return 'diete';
    return 'neutre';
  }
  // Statuts sans effet sur les conditions Prime : reconnus par leur nom, sans alerte ni « lecture incertaine ».
  const STATUTS_NEUTRES = [['wounded', 'Wounded (vie < 50 %)']];
  function nomConnu(texte) {
    const hit = STATUTS_NEUTRES.find(([motif]) => fautes(texte, motif) <= 2);
    return hit ? hit[1] : null;
  }
  function nomDepuisTexte(texte) {
    return texte.replace(/^[\s\-–•.]+/, '').replace(/[\d.,]+\s*%?/g, '').replace(/\s+/g, ' ').trim();
  }
  const ecartMots = a => Math.max(4, Math.round(5 * a.s));

  // Vignette d'une ligne de statut (pour les lignes que l'outil n'a pas réussi à lire).
  function vignette(ctx, l) {
    const m = 4, c = el('canvas', { width: l.w + 2 * m, height: l.h + 2 * m });
    c.getContext('2d').drawImage(ctx.canvas, l.x - m, l.y - m, c.width, c.height, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }

  // options : stock, vie() (vie en cours), marquer(id, etat, auto) → true si changé, alerte(texte, niveau),
  // surChangement() (les conditions sont à redessiner).
  function creer({ stock, vie, marquer, alerte, surChangement }) {
    let connus = stock.lire('statuts', null);
    let inconnus = [];
    let affiches = '', analyses = 0, candidats = [];
    const memoriser = () => stock.ecrire('statuts', connus);

    function meilleur(f) {
      let best = null, d = Infinity;
      for (const s of connus) { const x = global.IsleOCR.distanceLigne(s.f, f); if (x < d) { d = x; best = s; } }
      return best ? { s: best, d } : null;
    }

    function appliquer(s) {
      if (s.categorie === 'infertile' && marquer('fertile', 'echec')) alerte(`INFERTILITÉ détectée (« ${s.nom} ») : condition Prime perdue.`, 'danger');
      if (s.categorie === 'spasmes' && marquer('spasmes', 'echec')) alerte(`SPASMES MUSCULAIRES détectés (« ${s.nom} ») : condition Prime perdue.`, 'danger');
      if (s.categorie === 'diete' && marquer('diete', 'ok', true)) alerte('Perfect Diet détecté dans le TAB : condition validée.', 'succes');
      surChangement();
    }

    // Identification à la main d'une ligne non lue.
    function apprendre(u, categorie, nom) {
      const s = { nom, categorie, f: u.f };
      connus.push(s);
      memoriser();
      inconnus = inconnus.filter(x => x !== u);
      if (categorie !== 'neutre') {
        // La détection a eu lieu à ce moment-là : on date l'échec à la croissance de la détection.
        const v = vie(), avant = v.croissance;
        v.croissance = u.croissance;
        appliquer(s);
        v.croissance = avant;
      }
      affiches = '';
      rendreInconnus(); surChangement(); rendreAppris();
    }

    // Une ligne jamais vue est lue en texte et classée toute seule. Seules les lignes illisibles restent
    // dans « Lignes non lues », sans alerte ni question (on peut les identifier à la main si on veut).
    function traiter(lignes, ctx, a, lettres) {
      analyses++;
      const actuels = [];
      for (const l of lignes) {
        const m = meilleur(l.f);
        if (m && m.d < SEUIL_STATUT) { actuels.push(m.s); appliquer(m.s); continue; }
        const nonLu = inconnus.find(u => global.IsleOCR.distanceLigne(u.f, l.f) < SEUIL_STATUT);
        if (nonLu) { actuels.push({ nom: nonLu.texte ? `${nonLu.texte} (lecture incertaine)` : 'Ligne non lue', categorie: 'inconnu' }); continue; }
        // Une ligne inconnue doit rester identique plusieurs lectures de suite : un survol de souris ou
        // une infobulle change l'image en permanence.
        let c = candidats.find(x => global.IsleOCR.distanceLigne(x.f, l.f) < SEUIL_STATUT);
        if (!c) { c = { f: l.f, vus: 0 }; candidats.push(c); }
        c.vus++; c.tic = analyses;
        if (c.vus < STABILITE_STATUT) continue;
        const lu = global.IsleOCR.lireTexte(ctx.getImageData(l.x - 3, l.y - 3, l.w + 6, l.h + 6), lettres, ecartMots(a));
        const connu = nomConnu(lu.texte);
        const nom = connu || nomDepuisTexte(lu.texte), categorie = classerTexte(lu.texte);
        // Infertilité / spasmes : on préfère une fausse alerte à un oubli, d'où une tolérance plus large.
        const sur = connu || (nom.length >= 3 && (lu.moyenne <= SEUIL_TEXTE || (categorie !== 'neutre' && nom.length >= 8 && lu.moyenne <= 0.08)));
        if (sur) {
          const s = { nom, categorie, f: l.f, auto: true };
          connus.push(s);
          memoriser();
          actuels.push(s);
          appliquer(s);
          rendreAppris();
          continue;
        }
        inconnus.push({ f: l.f, image: vignette(ctx, l), texte: nom, croissance: vie().croissance });
        if (inconnus.length > 6) inconnus.shift();
        actuels.push({ nom: nom ? `${nom} (lecture incertaine)` : 'Ligne non lue', categorie: 'inconnu' });
        rendreInconnus();
      }
      candidats = candidats.filter(x => x.tic === analyses && x.vus < STABILITE_STATUT);
      const cle = actuels.map(s => s.nom).join('|');
      if (cle === affiches) return;
      affiches = cle;
      $('statutsActuels').replaceChildren(...actuels.map(s => el('li', { textContent: s.nom, style: `color:${(CATEGORIES[s.categorie] || { couleur: '#ffb347' }).couleur}` })));
    }

    function rendreInconnus() {
      $('inconnus').replaceChildren(...inconnus.map(u => {
        const actions = el('div', { className: 'actions' });
        for (const [cat, def] of Object.entries(CATEGORIES)) {
          const b = el('button', { textContent: def.libelle });
          b.onclick = () => {
            const nom = cat === 'neutre' ? (prompt('Nom de ce statut (facultatif) :', u.texte || '') || 'Statut sans danger') : def.libelle;
            apprendre(u, cat, nom);
          };
          actions.append(b);
        }
        return el('div', { className: 'inconnu' },
          el('img', { src: u.image, alt: 'statut inconnu' }),
          u.texte ? el('div', { className: 'petit', textContent: `Lu : « ${u.texte} » (incertain)` }) : '',
          actions);
      }));
      $('blocInconnus').hidden = !inconnus.length;
    }

    function rendreAppris() {
      $('statutsAppris').textContent = connus.map(s => `${s.nom} [${CATEGORIES[s.categorie].libelle}]`).join(' · ');
    }

    return {
      get connus() { return connus; },
      get inconnus() { return inconnus; },
      // Statuts de la capture de référence, utilisés seulement si rien n'est encore appris.
      initialiser(liste) { if (!connus) { connus = liste; memoriser(); } },
      oublier() { connus = null; memoriser(); },
      secours() { connus = connus || []; },
      traiter, rendreInconnus, rendreAppris,
    };
  }

  global.IsleStatuts = { creer, CATEGORIES, ecartMots, fautes, classerTexte, nomConnu, nomDepuisTexte };
})(window);
