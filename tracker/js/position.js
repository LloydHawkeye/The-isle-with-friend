/* Isle with friends : filtre de position.
 * La position lue dans le TAB n'arrive sur la carte (et chez les amis) que si elle est possible depuis la dernière retenue.
 * Un chiffre mal lu (un 9 lu 5, un « - » perdu) fait sauter de centaines de mètres en une image : aucun dino ne fait ça.
 * - Lecture impossible : écartée. Si changer un seul chiffre ambigu, ou le signe, la ramène près de la dernière position,
 *   elle est corrigée : « il ne peut pas être à l'autre bout de la carte, donc il est là ».
 * - Lecture possible : retenue quand 2 images de suite concordent (3 pour un grand déplacement, TAB resté fermé un moment).
 * - Grand déplacement retenu puis contredit par les images suivantes, revenues près d'avant : il est annulé.
 * - Position retenue sur trop peu d'images (départ mal lu) : une série de lectures plus longue qu'elle la remplace.
 * - Nouveau dino ailleurs : « Nettoyer map » repart de zéro. Sinon la position lue est signalée (pastille), et retenue
 *   toute seule à une ouverture du TAB où le temps écoulé la rend possible.
 * Calcul pur, sans la page : tracker/test/test-position.html le teste. */
(function (global) {
  'use strict';

  // Unités du jeu : le centimètre. Les plus rapides : Pteranodon ~58 km/h, Gallimimus ~54 km/h (≈ 1 600 u/s).
  // Marge large : 3 500 u/s (126 km/h) pendant 30 s, puis 2 200 u/s (79 km/h), personne ne sprinte des minutes.
  const VITESSE = 3500, VITESSE_LONGUE = 2200, DUREE_SPRINT = 30;
  const MARGE = 1000;              // 10 m : décalage entre l'image et l'heure de sa lecture, arrondis du jeu
  const rayon = dt => VITESSE * Math.min(dt, DUREE_SPRINT) + VITESSE_LONGUE * Math.max(0, dt - DUREE_SPRINT) + MARGE;
  const LIMITE = 650000;           // au-delà : hors de la carte
  const SAUT = 20000;              // grand déplacement (200 m) : une image de plus pour le confirmer, et annulable
  const ENCHAINEMENT = 1500;       // ms : au-delà, deux lectures ne se suivent plus (TAB refermé entre les deux)
  const COUT_CHIFFRE = 0.03;       // chiffre corrigé seulement s'il ressemble presque autant au chiffre attendu
  const DUREE_CORRECTION = 10;     // s : au-delà, la dernière position ne dit plus assez où il est pour corriger
  const SOUTIEN_MIN = 3;           // lectures nettes retenues d'affilée sur cette position avant d'oser corriger
  const ECART_VISIBLE = 4;         // lectures écartées d'affilée (≈ 0,5 s) avant de le signaler
  const RETOUR = 3;                // lectures revenues près d'avant un grand déplacement : il est annulé
  const SURVEILLANCE = 3000;       // ms après un grand déplacement pendant lesquelles il peut être annulé
  const VICTOIRE = 8;              // lectures écartées nettes d'affilée (1 s) au minimum pour remplacer la position retenue

  const distance = (a, b) => Math.hypot(a.lat - b.lat, a.long - b.long);
  const possible = (a, b) => distance(a, b) <= rayon(Math.max(0, (b.t - a.t) / 1000));
  const dans = v => Number.isFinite(v) && Math.abs(v) <= LIMITE;

  // Valeur lue sur un axe : nette (ok), ou moins nette / réparée (plausible), confrontée plus durement.
  function base(l) {
    if (!l) return null;
    if (l.ok && dans(l.valeur)) return { v: l.valeur, sure: true };
    if (l.plausible && dans(l.valeurPlausible)) return { v: l.valeurPlausible, sure: false };
    return null;
  }

  function creer(options = {}) {
    const variantes = options.variantes || ((l, cout) => global.IsleOCR.variantesNombre(l, cout));
    let ancre = null;           // dernière position retenue { lat, long, alt, t }
    let soutien = 0;            // lectures nettes retenues d'affilée sur cette position (confiance pour corriger)
    let suite = [];             // lectures possibles qui se suivent et concordent, en attente de confirmation
    let ecart = null;           // lectures écartées qui se suivent { n, depuis, loin, position, distance, max }
    let saut = null;            // dernier grand déplacement, encore annulable { avant, soutien, depuis, retours }

    // Lecture telle quelle si elle tombe dans le rayon possible autour de la dernière position. Sinon, la correction la moins
    // coûteuse d'un seul axe : le signe (« - » perdu ou en trop), ou un chiffre ambigu. Seulement si la dernière position est
    // sûre et récente (moins de 10 s) : on sait alors à 360 m près où il est. null : ni l'une ni l'autre.
    function choisir(m, bl, bg, dt, R) {
      if (distance({ lat: bl.v, long: bg.v }, ancre) <= R) return { lat: bl.v, long: bg.v, sure: bl.sure && bg.sure, corrections: [] };
      if (soutien < SOUTIEN_MIN || dt > DUREE_CORRECTION) return null;
      let meilleur = null;
      for (const [k, l, b, autre] of [['lat', m.lat, bl, bg], ['long', m.long, bg, bl]]) {
        const essais = b.v ? [{ v: -b.v, cout: 0.001, corr: { axe: k, type: 'signe', de: l.texte } }] : [];
        for (const x of variantes(l, COUT_CHIFFRE)) essais.push({ v: x.valeur, cout: x.cout, corr: { axe: k, type: 'chiffre', de: l.texte, vers: x.texte } });
        for (const e of essais) {
          if (!dans(e.v)) continue;
          const p = k === 'lat' ? { lat: e.v, long: autre.v } : { lat: autre.v, long: e.v }, d = distance(p, ancre);
          if (d > R) continue;
          if (!meilleur || e.cout < meilleur.cout || (e.cout === meilleur.cout && d < meilleur.d)) meilleur = { p, d, cout: e.cout, corr: e.corr };
        }
      }
      return meilleur && { lat: meilleur.p.lat, long: meilleur.p.long, sure: bl.sure && bg.sure, corrections: [meilleur.corr] };
    }

    // Une lecture par image du TAB : m = { lat, long } (lectures de IsleOCR.lireNombre), alt (nombre ou null), t (ms).
    // Rend { etat: 'acceptee' | 'attente' | 'ecartee' | 'annulee' | 'illisible', ... }.
    function proposer(m) {
      const bl = base(m.lat), bg = base(m.long), t = m.t;
      if (!bl || !bg) return { etat: 'illisible' };
      let c;
      if (!ancre) {
        // Première position (lancement, Nettoyer map) : lectures nettes seulement, rien à quoi les comparer.
        if (!bl.sure || !bg.sure) return { etat: 'illisible' };
        c = { lat: bl.v, long: bg.v, sure: true, corrections: [] };
      } else {
        const brut = { lat: bl.v, long: bg.v, alt: m.alt == null ? null : m.alt, t };
        // Suite d'une série de lectures écartées (TAB resté ouvert) : jugée à l'heure où la série a commencé. Sinon une fausse
        // lecture qui dure (image figée) deviendrait « possible » rien qu'en attendant. Le TAB refermé puis rouvert, la série
        // est oubliée : le temps passé entre-temps compte de nouveau.
        const enSerie = !!ecart && t - ecart.position.t <= ENCHAINEMENT && possible(ecart.position, brut);
        const dt = Math.max(0, ((enSerie ? ecart.depuis : t) - ancre.t) / 1000), R = rayon(dt);
        c = choisir(m, bl, bg, dt, R);
        if (!c) return ecarter(brut, dt, R, bl.sure && bg.sure, enSerie);
      }
      c.t = t;
      c.alt = m.alt == null ? null : m.alt;
      ecart = null;
      if (saut) saut.retours = 0;
      const der = suite[suite.length - 1];
      if (der && t - der.t <= ENCHAINEMENT && possible(der, c)) suite.push(c); else suite = [c];
      if (suite.length > 6) suite.shift();
      const loin = ancre ? distance(c, ancre) : Infinity;
      const besoin = !ancre ? 3
        : !c.sure && !c.corrections.length ? (loin > rayon(DUREE_CORRECTION) ? 5 : 3)
        : loin > SAUT ? 3 : 2;
      if (suite.length < besoin) return { etat: 'attente', nombre: suite.length, besoin };
      return retenir({ lat: c.lat, long: c.long, alt: c.alt, t }, c.corrections, c.sure && !c.corrections.length);
    }

    // Nouvelle position retenue. Soutien : lectures nettes d'affilée depuis l'ouverture du TAB (une ouverture après un temps
    // fermé, ou un grand déplacement, repart de 1 : rien ne dit encore que cette position-là est juste).
    function retenir(p, corrections, sure) {
      const loin = ancre ? distance(p, ancre) : Infinity, grand = !!ancre && loin > SAUT;
      const reprise = !ancre || grand || p.t - ancre.t > ENCHAINEMENT;
      if (grand) saut = { avant: ancre, soutien, depuis: p.t, retours: 0 };
      else if (saut && p.t - saut.depuis > SURVEILLANCE) saut = null;
      ancre = p;
      if (reprise) soutien = sure ? 1 : 0;
      else if (sure) soutien++;
      return { etat: 'acceptee', position: p, corrections, sure, saut: grand };
    }

    function ecarter(p, dt, R, sure, enSerie) {
      // Grand déplacement récent contredit par des lectures nettes revenues près d'avant : c'était lui la fausse lecture.
      if (saut && sure && p.t - saut.depuis <= SURVEILLANCE && possible(saut.avant, p)) {
        if (++saut.retours >= RETOUR) {
          const depuis = saut.depuis;
          ancre = saut.avant; soutien = saut.soutien;
          saut = null; suite = []; ecart = null;
          return { etat: 'annulee', depuis, position: ancre };
        }
      } else if (saut) saut.retours = 0;
      if (enSerie) { ecart.n++; ecart.position = p; }
      else ecart = { n: 1, nettes: 0, depuis: p.t, loin: distance(p, ancre), position: p };
      if (sure) ecart.nettes++;
      ecart.distance = distance(p, ancre);
      ecart.max = R;
      // La série écartée dure plus que celle qui a posé la position actuelle : c'est sans doute cette dernière qui était fausse
      // (départ mal lu, retour d'un TAB fermé mal lu). À plus de 200 m, seulement si la position actuelle vient d'être posée :
      // sinon c'est un nouveau dino (à « Nettoyer map »), ou une fausse lecture tenace.
      const besoin = ecart.loin > SAUT ? (soutien < SOUTIEN_MIN ? VICTOIRE : Infinity) : Math.max(VICTOIRE, Math.min(soutien, 64) + 1);
      if (ecart.nettes >= besoin) {
        const n = ecart.nettes;
        ecart = null;
        suite = [p];
        const d = retenir({ lat: p.lat, long: p.long, alt: p.alt, t: p.t }, [], false);
        soutien = Math.min(n, 64);
        return Object.assign(d, { reprise: true });
      }
      return { etat: 'ecartee', n: ecart.n, distance: ecart.distance, max: R, dt, position: p, visible: ecart.n >= ECART_VISIBLE };
    }

    // Position donnée par le joueur (collée, ou « utiliser quand même ») ou reprise (rechargement, point supprimé) : sûre.
    function forcer(p) {
      ancre = p ? { lat: p.lat, long: p.long, alt: p.alt == null ? null : p.alt, t: p.t } : null;
      soutien = p ? SOUTIEN_MIN : 0;
      suite = []; ecart = null; saut = null;
    }

    return {
      proposer, forcer,
      oublier: () => forcer(null),   // Nettoyer map : la prochaine lecture nette repart de zéro
      get ancre() { return ancre; }, get soutien() { return soutien; }, get ecart() { return ecart; },
    };
  }

  global.IslePosition = { creer, rayon, distance, VITESSE, SAUT };
})(window);
