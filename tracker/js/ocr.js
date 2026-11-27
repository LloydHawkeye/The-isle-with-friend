/* Lecteur spécialisé du « Status Report » (touche TAB) de The Isle Evrima.
 * Il lit uniquement l'image de la fenêtre que l'utilisateur partage : aucune lecture
 * mémoire, aucune interaction avec le jeu, aucune dépendance externe.
 *
 * Principe : la police et la position du TAB sont fixes. Au lieu d'un OCR générique,
 * chaque caractère est comparé à des gabarits appris sur l'écran du joueur. */
(function (global) {
  'use strict';

  // Rectangles mesurés sur une capture 1920x1080 : [x0, y0, x1, y1].
  // Ils sont replacés à partir de l'onglet « STATUS REPORT » retrouvé dans l'image (ancre),
  // ce qui absorbe une barre de titre, des bordures de fenêtre ou une autre résolution.
  const REF = { w: 1920, h: 1080 };
  const REF_ONGLET = { x: 46, y: 12, w: 348 };  // onglet actif sur la capture de référence
  // La colonne « Asset Location » se décale selon la longueur des textes voisins (Max Speed, etc.) :
  // on la retrouve par son titre, puis on découpe ses lignes en mots selon les espaces.
  const ZONES = {
    entete: [700, 108, 1750, 135],     // « Asset Location » (seul texte de cette bande)
    ligneLat: [700, 136, 1800, 161],   // « Lat: <valeur>   Alt: <valeur>   Official … »
    ligneLong: [700, 161, 1800, 187],  // « Long: <valeur> »
    profil: [90, 136, 1000, 161],      // « Asset Sex: … Diet: Carnivore Mating Status: … »
    aliments: [650, 278, 1300, 616],   // liste « Preferred Food » (s'arrête avant les silhouettes de dinosaures)
    croissance: [756, 866, 1860, 878],
    statuts: [98, 280, 615, 860],
  };

  const SEUIL = 125;          // blancheur minimale d'un pixel d'encre
  const CREUX = 0.62;         // colonne < 62 % de l'éclat du texte = espace entre deux caractères
  const GX = 8, GY = 14;      // grille de signature d'un caractère
  const PREFIXE_STATUT = 240; // largeur (px en 1080p) lue au début d'une ligne de statut
  const SX = 48, SY = 8;      // grille de signature d'une ligne de statut

  function rect(nom, a) {
    const z = ZONES[nom];
    const x = Math.round(a.ox + z[0] * a.s), y = Math.round(a.oy + z[1] * a.s);
    return { x, y, w: Math.max(1, Math.round(a.ox + z[2] * a.s) - x), h: Math.max(1, Math.round(a.oy + z[3] * a.s) - y) };
  }

  // Couleur d'accent de l'interface (onglet actif, cadres, barre de croissance) : cyan par défaut (~165,244,252), mais
  // réglable dans le jeu, et modifiée par les filtres de couleur (NVIDIA, éclat dynamique RTX) ou des réglages plus pâles
  // (~205,253,253 chez un ami). L'onglet est donc reconnu à sa forme, quelle que soit sa couleur : un aplat d'une seule
  // couleur claire ou vive (ni le fond sombre du TAB, ni le gris terne du décor derrière).
  const ecartCouleur = (d, i, c) => Math.max(Math.abs(d[i] - c[0]), Math.abs(d[i + 1] - c[1]), Math.abs(d[i + 2] - c[2]));
  const couleurAccent = (d, i) => {
    const M = Math.max(d[i], d[i + 1], d[i + 2]), m = Math.min(d[i], d[i + 1], d[i + 2]);
    return M >= 170 || (M >= 110 && M - m >= 0.35 * M);
  };
  const TOL_APLAT = 30;   // écart toléré dans l'aplat : bruit de la capture vidéo et de la compression
  const TOL_TEXTE = 90;   // le texte de l'onglet tranche nettement sur l'aplat
  // Sur un aplat sombre, le texte tranche moins : seuil proportionnel à l'éclat de l'aplat (inchangé pour un aplat clair).
  const tolTexte = c => Math.min(TOL_TEXTE, Math.max(35, 0.45 * Math.max(c[0], c[1], c[2])));

  // Onglet appris à la main (Réglages : clic sur l'onglet dans l'image, quand la détection automatique échoue) : sa couleur
  // et la largeur de son texte. Il est reconnu en plus des onglets clairs ou vifs, même sombre, terne ou dans une autre langue.
  let ongletAppris = null;   // { couleur: [r, g, b], texte: 0..1 }
  const TOL_APPRIS = 40;
  const procheAppris = c => !!ongletAppris && Math.abs(c[0] - ongletAppris.couleur[0]) <= TOL_APPRIS
    && Math.abs(c[1] - ongletAppris.couleur[1]) <= TOL_APPRIS && Math.abs(c[2] - ongletAppris.couleur[2]) <= TOL_APPRIS;
  function reglerOngletAppris(o) {
    ongletAppris = o && Array.isArray(o.couleur) && o.couleur.length === 3 && typeof o.texte === 'number' ? o : null;
  }

  // Mesure d'un aplat candidat (segment x0..x0+W de couleur c trouvé à la ligne y) : hauteur, marges unies, largeur du texte
  // et couleur du cœur de l'aplat (marge gauche, mi-hauteur ; la ligne trouvée peut être le bord, d'une teinte un peu différente).
  // rapide : abandonne (null) dès que la forme ou les marges ne peuvent pas être celles d'un onglet, avant la mesure du texte,
  // la plus coûteuse (un ciel en dégradé donne beaucoup de candidats).
  function mesurerOnglet(d, w, hz, x0, W, y, c, rapide) {
    // Hauteur mesurée dans la marge gauche de l'onglet (pas de texte à cet endroit).
    const xc = x0 + Math.max(2, Math.round(W * 0.015));
    let y0 = y, y1 = y;
    while (y0 > 0 && ecartCouleur(d, ((y0 - 1) * w + xc) * 4, c) <= TOL_APLAT) y0--;
    while (y1 < hz - 1 && ecartCouleur(d, ((y1 + 1) * w + xc) * 4, c) <= TOL_APLAT) y1++;
    const H = y1 - y0 + 1;
    if (rapide && (W / H < 3 || W / H > 8)) return null;
    // Marges haute et basse : aplat uni sur toute la largeur (le texte reste au centre). Une zone du décor de la bonne forme
    // (plage, ciel) a des détails partout.
    const uni = yy => { let n = 0; for (let x = x0; x < x0 + W; x++) if (ecartCouleur(d, (yy * w + x) * 4, c) <= TOL_APLAT) n++; return n / W; };
    const marges = Math.min(uni(y0 + Math.round(H * 0.12)), uni(y0 + Math.round(H * 0.88)));
    if (rapide && marges < 0.9) return null;
    // Largeur du texte (pixels qui tranchent sur l'aplat dans la bande du milieu), en part de la largeur de l'onglet.
    const seuil = tolTexte(c);
    let xa = -1, xb = -1;
    for (let x = x0; x < x0 + W; x++) {
      for (let yy = y0 + Math.round(H * 0.3); yy <= y0 + Math.round(H * 0.7); yy++) {
        if (ecartCouleur(d, (yy * w + x) * 4, c) > seuil) { if (xa < 0) xa = x; xb = x; break; }
      }
    }
    const coeur = [0, 0, 0];
    let n = 0;
    for (let yy = y0 + Math.round(H * 0.4); yy <= y0 + Math.round(H * 0.6); yy++) {
      for (let x = x0 + 2; x <= x0 + Math.max(3, Math.round(W * 0.06)); x++) {
        const i = (yy * w + x) * 4;
        if (ecartCouleur(d, i, c) <= TOL_APLAT) { coeur[0] += d[i]; coeur[1] += d[i + 1]; coeur[2] += d[i + 2]; n++; }
      }
    }
    return { y0, H, ratio: W / H, marges, texte: xa < 0 ? 0 : (xb - xa + 1) / W, couleur: (n ? coeur.map(v => v / n) : c).map(Math.round) };
  }

  const ancre = (x0, W, m) => {
    const s = W / REF_ONGLET.w;
    return { s, ox: x0 - REF_ONGLET.x * s, oy: m.y0 - REF_ONGLET.y * s, boite: { x: x0, y: m.y0, w: W, h: m.H }, couleur: m.couleur };
  };

  // Retrouve l'onglet « STATUS REPORT » actif : un rectangle plein d'une seule couleur, ~4,9 fois plus large que haut,
  // en haut de l'image. Les bordures du TAB ont la même couleur mais sont fines : elles échouent au test de hauteur.
  // Renvoie aussi la couleur de l'onglet (couleur d'accent), qui sert ensuite à lire la barre de croissance.
  function localiser(ctx, w, h) {
    const hz = Math.max(1, Math.round(h * 0.3)), d = ctx.getImageData(0, 0, w, hz).data;
    const candidats = [], minW = w * 0.08, maxW = w * 0.45, T = TOL_APLAT;
    // Début d'un aplat de l'onglet appris : à 15 près de sa couleur (connue exactement), pour ne pas commencer sur le bord.
    const A = ongletAppris ? ongletAppris.couleur : null, TA = 15;
    // Parcours rapide (8 images par seconde) : calcul direct, sans appel de fonction ni tableau par pixel.
    for (let y = 0; y < hz; y += 2) {
      for (let x = 0; x < w;) {
        const i = (y * w + x) * 4, r0 = d[i], g0 = d[i + 1], b0 = d[i + 2];
        const M = r0 > g0 ? (r0 > b0 ? r0 : b0) : (g0 > b0 ? g0 : b0), m = r0 < g0 ? (r0 < b0 ? r0 : b0) : (g0 < b0 ? g0 : b0);
        // Ni claire ni vive (= couleurAccent), ni proche de l'onglet appris : on passe.
        if (M < 170 && (M < 110 || M - m < 0.35 * M)
          && !(A && r0 - A[0] <= TA && A[0] - r0 <= TA && g0 - A[1] <= TA && A[1] - g0 <= TA && b0 - A[2] <= TA && A[2] - b0 <= TA)) { x++; continue; }
        // Segment de la couleur du 1er pixel (à TOL_APLAT près). Il peut commencer par le pixel de transition du bord : la
        // largeur de référence de l'onglet (REF_ONGLET.w) a été mesurée ainsi, et l'échelle de toute la lecture en dépend.
        let x1 = x + 1, j = i + 4, r = r0, g = g0, b = b0;
        for (; x1 < w; x1++, j += 4) {
          const dr = d[j] - r0, dg = d[j + 1] - g0, db = d[j + 2] - b0;
          if (dr > T || dr < -T || dg > T || dg < -T || db > T || db < -T) break;
          r += d[j]; g += d[j + 1]; b += d[j + 2];
        }
        const W = x1 - x;
        if (W >= minW && W <= maxW) {
          // La couleur moyenne de l'aplat doit elle-même être claire ou vive (un bouton sombre au bord clair n'en est pas un),
          // ou proche de l'onglet appris.
          const c = [r / W, g / W, b / W], appris = procheAppris(c);
          if (appris || couleurAccent(c, 0)) candidats.push({ x0: x, W, y, c, appris });
        }
        x = x1;
      }
    }
    candidats.sort((a, b) => b.W - a.W);
    // Nombre de lignes où l'on retrouve exactement le même segment : le vrai onglet en a beaucoup (toutes ses marges), un
    // aplat qui déborde sur un liseré voisin (interface peu contrastée) n'en a que quelques-unes.
    const lignes = new Map();
    for (const k of candidats) lignes.set(k.x0 + ':' + k.W, (lignes.get(k.x0 + ':' + k.W) || 0) + 1);
    const parLignes = candidats.filter(k => k.appris).sort((a, b) => lignes.get(b.x0 + ':' + b.W) - lignes.get(a.x0 + ':' + a.W) || b.W - a.W);
    const memeCouleur = (a, b) => Math.abs(a[0] - b[0]) <= 12 && Math.abs(a[1] - b[1]) <= 12 && Math.abs(a[2] - b[2]) <= 12;
    // 1er passage : détection automatique (aplat clair ou vif), du plus large au plus étroit. Le texte doit être « STATUS REPORT »
    // (~79 % de sa largeur) : GROUP, MUTATIONS ou NEST actifs (25 à 60 %) ou un autre aplat du jeu ne sont pas le Status Report.
    // 2e passage, seulement si rien n'est trouvé : l'onglet appris (forme un peu plus libre, texte de la largeur apprise),
    // qui ne peut donc jamais gêner la détection automatique ; ses aplats retrouvés sur le plus de lignes d'abord.
    const regles = [
      [candidats.filter(k => couleurAccent(k.c, 0)), m => m.ratio >= 3.8 && m.ratio <= 6.5 && m.marges >= 0.97 && m.texte >= 0.68 && m.texte <= 0.9],
      [parLignes, m => m.ratio >= 3 && m.ratio <= 8 && m.marges >= 0.9 && Math.abs(m.texte - ongletAppris.texte) <= 0.08],
    ];
    for (const [liste, valide] of regles) {
      const vus = [];
      for (const k of liste) {
        // Doublon : même segment (à 1 ou 2 px près) et même couleur. Le bord haut de l'onglet est d'une teinte un peu différente
        // de son aplat, et un segment voisin peut englober un liseré de l'interface : chacun est testé à part, sinon le bon
        // aplat était écarté comme doublon.
        if (vus.some(v => Math.abs(v.x0 - k.x0) <= 1 && Math.abs(v.W - k.W) <= 2 && memeCouleur(v.c, k.c))) continue;
        vus.push(k);
        if (vus.length > 60) break;
        const m = mesurerOnglet(d, w, hz, k.x0, k.W, k.y, k.c, true);
        if (m && valide(m)) return ancre(k.x0, k.W, m);
      }
    }
    return null;
  }

  // Couleurs les plus présentes autour d'un point (fenêtre de 31 px), de la plus fréquente à la moins fréquente (3 au plus,
  // chacune sur au moins 8 % de la fenêtre) : l'aplat de l'onglet en fait partie, même si le clic tombe sur une lettre.
  function couleursAutour(ctx, w, h, x, y) {
    const r = 15, x0 = Math.max(0, Math.min(w - 1, Math.round(x) - r)), y0 = Math.max(0, Math.min(h - 1, Math.round(y) - r));
    const d = ctx.getImageData(x0, y0, Math.min(2 * r + 1, w - x0), Math.min(2 * r + 1, h - y0)).data, groupes = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const cle = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4), g = groupes.get(cle) || [0, 0, 0, 0];
      g[0] += d[i]; g[1] += d[i + 1]; g[2] += d[i + 2]; g[3]++;
      groupes.set(cle, g);
    }
    return [...groupes.values()].sort((a, b) => b[3] - a[3]).filter((g, i) => i === 0 || g[3] >= 0.08 * d.length / 4).slice(0, 3)
      .map(g => g.slice(0, 3).map(v => Math.round(v / g[3])));
  }

  // Apprentissage d'un onglet montré par un clic (x, y en pixels de l'image) : on retrouve l'aplat autour du clic, on vérifie
  // qu'il a une forme d'onglet, et on renvoie sa couleur et la largeur de son texte (à mémoriser avec reglerOngletAppris).
  // Les couleurs présentes sous le clic sont essayées tour à tour (le clic peut tomber sur le texte).
  // Renvoie { ok: true, onglet, boite } ou { ok: false, message } (raison en français, affichée telle quelle).
  function apprendreOnglet(ctx, w, h, x, y) {
    const hz = Math.max(1, Math.round(h * 0.3));
    x = Math.round(x); y = Math.round(y);
    if (y >= hz) return { ok: false, message: 'le clic est trop bas : l’onglet STATUS REPORT est tout en haut de l’image' };
    const d = ctx.getImageData(0, 0, w, hz).data;
    let premier = null;
    for (const c of couleursAutour(ctx, w, h, x, y)) {
      const r = aplatSousClic(d, w, h, hz, x, y, c);
      if (r.ok) return r;
      premier = premier || r;
    }
    return premier;
  }

  function aplatSousClic(d, w, h, hz, x, y, c) {
    // Segments de cette couleur qui passent par la colonne du clic, au-dessus et en dessous : le plus fréquent est l'onglet
    // (ses marges haute et basse ; les lignes du texte sont coupées par les lettres, le cadre du TAB est rare).
    const comptes = new Map(), dy = Math.round(h * 0.1);
    for (let yy = Math.max(0, y - dy); yy <= Math.min(hz - 1, y + dy); yy++) {
      if (ecartCouleur(d, (yy * w + x) * 4, c) > TOL_APLAT) continue;
      let a = x, b = x;
      while (a > 0 && ecartCouleur(d, (yy * w + a - 1) * 4, c) <= TOL_APLAT) a--;
      while (b < w - 1 && ecartCouleur(d, (yy * w + b + 1) * 4, c) <= TOL_APLAT) b++;
      if (b - a + 1 < w * 0.05) continue;
      const cle = a + ':' + (b - a + 1);
      comptes.set(cle, (comptes.get(cle) || 0) + 1);
    }
    if (!comptes.size) return { ok: false, message: 'pas d’aplat assez large sous le clic (TAB fermé, ou clic à côté de l’onglet ?)' };
    const [x0, W] = [...comptes.entries()].sort((p, q) => q[1] - p[1])[0][0].split(':').map(Number);
    // Ligne de départ : la plus proche du clic où la marge gauche de l'aplat a la bonne couleur.
    const xc = x0 + Math.max(2, Math.round(W * 0.015));
    let y1 = -1;
    for (let e = 0; e <= dy && y1 < 0; e++) {
      for (const yy of [y - e, y + e]) if (y1 < 0 && yy >= 0 && yy < hz && ecartCouleur(d, (yy * w + xc) * 4, c) <= TOL_APLAT) y1 = yy;
    }
    if (y1 < 0) return { ok: false, message: 'bord gauche de l’aplat introuvable' };
    const m = mesurerOnglet(d, w, hz, x0, W, y1, c);
    if (m.ratio < 3 || m.ratio > 8) return { ok: false, message: `forme inattendue (${W} × ${m.H} px) : un onglet fait environ 5 fois plus large que haut` };
    if (m.marges < 0.9) return { ok: false, message: 'aplat pas uni : est-ce bien l’onglet ?' };
    if (m.texte < 0.3 || m.texte > 0.98) return { ok: false, message: 'pas de texte reconnu dans l’aplat' };
    return { ok: true, onglet: { couleur: m.couleur, texte: +m.texte.toFixed(3) }, boite: { x: x0, y: m.y0, w: W, h: m.H } };
  }

  function mediane(t) {
    const s = t.slice().sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  }

  // Éclat = plus grand des trois canaux : le texte ressort du fond sombre quelle que soit sa teinte
  // (blanc, ou cyan avec un filtre de couleur type éclat dynamique RTX).
  // Puis étirée entre le fond (médiane) et le texte (99e centile) : derrière un TAB transparent, une scène
  // claire éclaircit le fond ; après étirement, fond ≈ 0 et texte ≈ 255 dans tous les cas.
  function carteEclat(img) {
    const { width: w, height: h, data: d } = img, n = w * h, W = new Uint8Array(n), hist = new Uint32Array(256);
    for (let p = 0, i = 0; p < n; p++, i += 4) { const v = Math.max(d[i], d[i + 1], d[i + 2]); W[p] = v; hist[v]++; }
    const quantile = q => { let c = 0; for (let v = 0; v < 256; v++) { c += hist[v]; if (c >= q * n) return v; } return 255; };
    const fond = quantile(0.5), haut = quantile(0.99);
    if (haut - fond >= 60) for (let p = 0; p < n; p++) W[p] = Math.max(0, Math.min(255, Math.round((W[p] - fond) * 255 / (haut - fond))));
    return { W, w, h };
  }

  // Découpe une bande de texte en mots : colonnes d'encre séparées par des espaces d'au moins `ecart` px.
  // Mesuré en 1080p : 7-8 px entre « Lat: » et sa valeur, 3 px au plus à l'intérieur d'un nombre.
  function mots(img, ecart) {
    const m = carteEclat(img), res = [];
    let debut = -1, vide = 0;
    for (let x = 0; x <= m.w; x++) {
      let encre = false;
      if (x < m.w) for (let y = 0; y < m.h; y++) if (m.W[y * m.w + x] > 150) { encre = true; break; }
      if (encre) {
        if (debut < 0) debut = x;
        vide = 0;
      } else if (debut >= 0 && (++vide >= ecart || x === m.w)) {
        res.push({ x0: debut, x1: x - vide });
        debut = -1;
      }
    }
    return res;
  }

  // Rectangles (en pixels de l'image) des valeurs Lat, Long et Alt, ou null si introuvables.
  function zonesValeurs(ctx, a) {
    const ecart = Math.max(4, Math.round(5 * a.s)), marge = Math.max(2, Math.round(2 * a.s));
    const re = rect('entete', a), titre = mots(ctx.getImageData(re.x, re.y, re.w, re.h), ecart)[0];
    if (!titre) return null;
    const x0 = re.x + titre.x0 - marge * 3;
    const bande = nom => {
      const r = rect(nom, a), x = Math.max(0, x0), w = r.x + r.w - x;
      return { x, y: r.y, h: r.h, mots: mots(ctx.getImageData(x, r.y, w, r.h), ecart) };
    };
    const valeur = (b, i) => b.mots[i] && { x: b.x + b.mots[i].x0 - marge, y: b.y, w: b.mots[i].x1 - b.mots[i].x0 + 1 + 2 * marge, h: b.h };
    const bl = bande('ligneLat'), bg = bande('ligneLong');
    return { lat: valeur(bl, 1), alt: valeur(bl, 3), long: valeur(bg, 1) };
  }

  const extraireRect = (ctx, r) => ctx.getImageData(r.x, r.y, r.w, r.h);

  // Éclat maximal de chaque colonne et seuil d'espace relatif à l'éclat typique du texte,
  // pour ne pas dépendre de la luminosité du fond (TAB opaque ou transparent).
  function colonnes(m) {
    const cols = new Array(m.w).fill(0);
    for (let x = 0; x < m.w; x++) for (let y = 0; y < m.h; y++) cols[x] = Math.max(cols[x], m.W[y * m.w + x]);
    const encre = cols.filter(v => v > SEUIL);
    return { cols, seuil: Math.max(SEUIL, CREUX * mediane(encre)) };
  }

  function boite(m, x0, x1) {
    let y0 = m.h, y1 = -1, max = 0, n = 0;
    for (let x = x0; x <= x1; x++) {
      for (let y = 0; y < m.h; y++) {
        const v = m.W[y * m.w + x];
        if (v > SEUIL) { n++; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (v > max) max = v;
      }
    }
    return { x0, x1, y0, y1, n, max };
  }

  function glyphes(m) {
    const res = [], { cols, seuil } = colonnes(m);
    let x = 0;
    while (x < m.w) {
      if (cols[x] <= seuil) { x++; continue; }
      let x1 = x;
      while (x1 + 1 < m.w && cols[x1 + 1] > seuil) x1++;
      const b = boite(m, x, x1);
      if (b.n >= 2 && b.max >= 170) res.push(b);
      x = x1 + 1;
    }
    return res;
  }

  // Hauteur des chiffres et ligne de base, pour placer chaque caractère dans une même boîte.
  // Médianes plutôt qu'extrêmes : une icône plus haute (β, γ) en début de ligne ne fausse pas la référence.
  function ligneRef(gs) {
    const hauteurs = gs.map(g => g.y1 - g.y0 + 1).sort((a, b) => a - b);
    const href = hauteurs[Math.floor(hauteurs.length * 0.8)] || hauteurs[hauteurs.length - 1];
    const grands = gs.filter(g => g.y1 - g.y0 + 1 >= 0.7 * href && g.y1 - g.y0 + 1 <= 1.25 * href);
    const ref = grands.length ? grands : gs;
    const haut = mediane(ref.map(g => g.y0));
    const bas = mediane(ref.map(g => g.y1));
    return { haut, H: Math.max(4, bas - haut + 1) };
  }

  function moyenneZone(m, xa, xb, ya, yb, plage = 170) {
    const x0 = Math.floor(xa), y0 = Math.floor(ya);
    const x1 = Math.max(x0 + 1, Math.ceil(xb)), y1 = Math.max(y0 + 1, Math.ceil(yb));
    let s = 0, n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        n++;
        if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue;
        s += Math.max(0, Math.min(1, (m.W[y * m.w + x] - 60) / plage));
      }
    }
    return n ? s / n : 0;
  }

  function signature(m, g, L) {
    const f = new Array(GX * GY), gw = g.x1 - g.x0 + 1, yH = L.H * 1.3;
    for (let gy = 0; gy < GY; gy++) {
      for (let gx = 0; gx < GX; gx++) {
        f[gy * GX + gx] = moyenneZone(m,
          g.x0 + gx * gw / GX, g.x0 + (gx + 1) * gw / GX,
          L.haut + gy * yH / GY, L.haut + (gy + 1) * yH / GY);
      }
    }
    return { f, a: gw / L.H };
  }

  function distance(s, t) {
    let d = 0;
    for (let i = 0; i < s.f.length; i++) { const e = s.f[i] - t.f[i]; d += e * e; }
    const da = s.a - t.a;
    return d / s.f.length + 2 * da * da;
  }

  // Gabarit le plus proche. parCar : distance au meilleur gabarit de chaque caractère, pour savoir de quoi un chiffre se
  // rapproche le plus après lui (un 3 lu près d'un 8) : le filtre de position s'en sert pour corriger un chiffre mal lu.
  function classer(s, gabarits) {
    let best = null, d1 = Infinity, d2 = Infinity;
    const parCar = {};
    for (const t of gabarits) {
      const d = distance(s, t);
      if (!(parCar[t.c] <= d)) parCar[t.c] = d;
      if (d < d1) { if (best && best.c !== t.c) d2 = d1; d1 = d; best = t; }
      else if (d < d2 && t.c !== best.c) d2 = d;
    }
    return best ? { c: best.c, d: d1, marge: d2 - d1, parCar } : null;
  }

  // Coupe un caractère trop large à la colonne la plus sombre de son milieu.
  function couper(m, g) {
    const gw = g.x1 - g.x0 + 1;
    let xc = -1, min = Infinity;
    for (let x = g.x0 + Math.floor(gw * 0.3); x <= g.x0 + Math.ceil(gw * 0.7); x++) {
      let s = 0;
      for (let y = 0; y < m.h; y++) s = Math.max(s, m.W[y * m.w + x]);
      if (s < min) { min = s; xc = x; }
    }
    return [boite(m, g.x0, xc - 1), boite(m, xc, g.x1)];
  }

  // Lit un caractère ; s'il ressemble mal à tous les gabarits (ou est trop large), on essaie de le
  // couper en deux : gardé seulement si les deux moitiés se lisent nettement mieux (ex. « 51 » collés).
  function lireGlyphe(m, g, L, gabarits, amax, prof = 0) {
    const r = classer(signature(m, g, L), gabarits), gw = g.x1 - g.x0 + 1;
    if (prof < 2 && gw >= 6 && (r.d > 0.03 || gw / L.H > amax * 1.1)) {
      const [a, b] = couper(m, g);
      if (a.n >= 2 && b.n >= 2) {
        const ra = lireGlyphe(m, a, L, gabarits, amax, prof + 1), rb = lireGlyphe(m, b, L, gabarits, amax, prof + 1);
        if ((ra.somme + rb.somme) / (ra.n + rb.n) < r.d * 0.6) {
          return { c: ra.c + rb.c, somme: ra.somme + rb.somme, n: ra.n + rb.n, max: Math.max(ra.max, rb.max), marge: Math.min(ra.marge, rb.marge),
            details: ra.details.concat(rb.details) };
        }
      }
    }
    return { c: r.c, somme: r.d, n: 1, max: r.d, marge: r.marge, details: [{ c: r.c, d: r.d, parCar: r.parCar }] };
  }

  // Deux chiffres collés : on coupe tant qu'un bloc est plus large qu'un chiffre connu.
  function scinder(m, gs, L, gabarits) {
    const amax = Math.max(...gabarits.filter(t => /\d/.test(t.c)).map(t => t.a), 0.5) * 1.35;
    const res = [];
    const pile = gs.slice().reverse();
    while (pile.length) {
      const g = pile.pop(), gw = g.x1 - g.x0 + 1;
      if (gw / L.H <= amax || gw < 4) { res.push(g); continue; }
      const [a, b] = couper(m, g);
      pile.push(b, a);
    }
    return res;
  }

  // Format affiché par le jeu : groupes de 3 chiffres, 3 décimales au plus, sans zéro inutile. Le jeu n'écrit jamais
  // « 03,556 » ni « 0,123 », ni de zéro en fin de décimales (« -103,556.25 », « 300,767 ») : une lecture qui en contient
  // un a perdu ou mal lu un chiffre.
  const FORMAT_NOMBRE = /^-?(0|[1-9]\d{0,2}(,\d{3})*)(\.\d{0,2}[1-9])?$/;

  // Signe « - » devant le nombre : un trait fin, souvent plus pâle que les chiffres (lissage sur 2 lignes de pixels),
  // que glyphes() écarte alors comme du bruit. On cherche à gauche du premier chiffre un trait horizontal à mi-hauteur,
  // net par rapport à ce qui l'entoure au-dessus et en dessous.
  function tiretAvant(m, premier, L) {
    const yA = Math.round(L.haut + 0.3 * L.H), yB = Math.round(L.haut + 0.8 * L.H);
    const dessus = Math.round(L.haut + 0.1 * L.H), dessous = Math.round(L.haut + 0.95 * L.H);
    let run = 0, meilleur = 0;
    for (let x = 0; x < premier.x0 - 1; x++) {
      let fort = 0, autour = 0;
      for (let y = Math.max(0, yA); y <= Math.min(m.h - 1, yB); y++) fort = Math.max(fort, m.W[y * m.w + x]);
      for (const y of [dessus, dessous]) if (y >= 0 && y < m.h) autour = Math.max(autour, m.W[y * m.w + x]);
      if (fort >= 100 && autour < fort * 0.5) { run++; meilleur = Math.max(meilleur, run); } else run = 0;
    }
    return meilleur >= Math.max(3, 0.3 * L.H) && meilleur <= 1.2 * L.H;
  }

  function lireNombre(img, gabarits) {
    const m = carteEclat(img);
    let gs = glyphes(m);
    if (!gs.length || !gabarits.length) return null;
    const L = ligneRef(gs);
    gs = scinder(m, gs, L, gabarits);
    const amax = Math.max(...gabarits.filter(t => /\d/.test(t.c)).map(t => t.a), 0.5);
    let texte = '', pire = 0, margeMin = Infinity, details = [];
    for (const g of gs) {
      const r = lireGlyphe(m, g, L, gabarits, amax);
      texte += r.c;
      pire = Math.max(pire, r.max);
      margeMin = Math.min(margeMin, r.marge);
      details = details.concat(r.details);
    }
    if (!texte.startsWith('-') && tiretAvant(m, gs[0], L)) { texte = '-' + texte; details.unshift({ c: '-', d: 0, tiret: true }); }
    // Nette jusqu'à 0,075 : mesuré sur la capture décalée / redimensionnée, des lectures justes montent à 0,09 sans aucun chiffre faux
    // (les erreurs vues sont des points ou virgules perdus, que le format attrape). Un « 4 » d'écran réel donnait 0,054 à 0,063.
    const format = FORMAT_NOMBRE.test(texte), ok = format && pire < 0.075;
    // Lecture réparée : un point parasite au milieu du nombre (poussière, « 1 » coupé en deux : « -277,6.15.474 ») est retiré,
    // seul le dernier point (celui des décimales) est gardé. Le format strict (groupes de 3 chiffres) écarte les réparations douteuses.
    const dernier = texte.lastIndexOf('.');
    const repare = dernier < 0 ? texte : texte.slice(0, dernier).replace(/\./g, '') + texte.slice(dernier);
    // plausible : format valide (après réparation) mais lecture moins nette (jusqu'à 0,10) ; l'appelant la confronte à la dernière position connue.
    const plausible = FORMAT_NOMBRE.test(repare) && pire < 0.10;
    return { texte, ok, plausible, valeurPlausible: plausible ? parseFloat(repare.replace(/,/g, '')) : NaN,
      valeur: ok ? parseFloat(texte.replace(/,/g, '')) : NaN, pire, marge: margeMin, details };
  }

  const nombre = t => parseFloat(t.replace(/,/g, ''));

  // Autres lectures possibles d'un nombre lu, pour le filtre de position (js/position.js) : un chiffre remplacé par un autre
  // qui lui ressemble presque autant (coût = écart de ressemblance en plus, ex. un 9 lu 5). Le signe, lui, est essayé par le filtre.
  // Seules les variantes au format du jeu sont gardées, de la moins coûteuse à la plus coûteuse.
  function variantesNombre(l, coutMax) {
    if (!l || !l.details || !FORMAT_NOMBRE.test(l.texte)) return [];
    const t = l.texte, res = [];
    l.details.forEach((g, i) => {
      if (!/\d/.test(g.c) || !g.parCar) return;
      for (let c = 0; c <= 9; c++) {
        const k = String(c), dk = g.parCar[k];
        if (k === g.c || dk == null || dk - g.d > coutMax) continue;
        const v = t.slice(0, i) + k + t.slice(i + 1);
        if (FORMAT_NOMBRE.test(v)) res.push({ texte: v, valeur: nombre(v), cout: dk - g.d, rang: i });
      }
    });
    return res.sort((a, b) => a.cout - b.cout);
  }

  // Apprentissage : l'utilisateur donne la valeur affichée, on mémorise la forme de chaque caractère.
  function apprendre(img, texte) {
    const t = texte.replace(/\s/g, '');
    const m = carteEclat(img), gs = glyphes(m);
    // Moins de blocs que de caractères : on coupe le plus large jusqu'à correspondre.
    while (gs.length && gs.length < t.length) {
      let i = 0;
      gs.forEach((g, j) => { if (g.x1 - g.x0 > gs[i].x1 - gs[i].x0) i = j; });
      gs.splice(i, 1, ...couper(m, gs[i]));
    }
    if (gs.length !== t.length) return { ok: false, trouves: gs.length, attendus: t.length };
    const L = ligneRef(gs);
    return {
      ok: true,
      gabarits: gs.map((g, i) => {
        const s = signature(m, g, L);
        return { c: t[i], a: +s.a.toFixed(4), f: s.f.map(v => +v.toFixed(3)) };
      }),
    };
  }

  // ---------- Texte (statuts, régime, aliments) ----------
  // Même principe que les chiffres : des gabarits de lettres appris sur un texte connu du TAB
  // (liste « Preferred Food » et statuts de la capture de référence), puis comparaison caractère par caractère.

  // Découpe une ligne en mots (espaces ≥ `ecart` px) puis chaque mot en caractères.
  function decouperTexte(m, ecart) {
    const { cols, seuil } = colonnes(m), mots = [];
    let debut = -1, vide = 0;
    for (let x = 0; x <= m.w; x++) {
      const encre = x < m.w && cols[x] > seuil;
      if (encre) { if (debut < 0) debut = x; vide = 0; }
      else if (debut >= 0 && (++vide >= ecart || x === m.w)) { mots.push([debut, x - vide]); debut = -1; }
    }
    return mots.map(([a, b]) => {
      const gs = [];
      let x = a;
      while (x <= b) {
        if (cols[x] <= seuil) { x++; continue; }
        let x1 = x;
        while (x1 + 1 <= b && cols[x1 + 1] > seuil) x1++;
        const g = boite(m, x, x1);
        if (g.n >= 2) gs.push(g);
        x = x1 + 1;
      }
      return gs;
    }).filter(gs => gs.length);
  }

  // Apprend les lettres d'une ligne dont on connaît le texte ; un mot n'est retenu que si son
  // nombre de caractères découpés correspond exactement (les lettres collées sont ignorées).
  function apprendreTexte(img, texte, ecart) {
    const m = carteEclat(img), mots = decouperTexte(m, ecart);
    const attendus = texte.split(/\s+/).filter(Boolean);
    if (!mots.length || mots.length !== attendus.length) return [];
    const L = ligneRef(mots.flat()), res = [];
    mots.forEach((gs, i) => {
      if (gs.length !== attendus[i].length) return;
      gs.forEach((g, j) => {
        const s = signature(m, g, L);
        res.push({ c: attendus[i][j], a: +s.a.toFixed(4), f: s.f.map(v => +v.toFixed(3)) });
      });
    });
    return res;
  }

  // Lit une ligne de texte ; `moyenne` = écart moyen aux gabarits (plus c'est bas, plus c'est sûr).
  function lireTexte(img, gabarits, ecart) {
    const m = carteEclat(img), mots = decouperTexte(m, ecart);
    if (!mots.length || !gabarits.length) return { texte: '', moyenne: 1 };
    const L = ligneRef(mots.flat()), amax = Math.max(...gabarits.map(t => t.a));
    let somme = 0, n = 0;
    const texte = mots.map(gs => gs.map(g => {
      const r = lireGlyphe(m, g, L, gabarits, amax);
      somme += r.somme; n += r.n;
      return r.c;
    }).join('')).join(' ');
    return { texte, moyenne: somme / Math.max(1, n) };
  }

  // Lignes de texte d'une zone (bandes horizontales d'encre), hauteur entre hmin et hmax px.
  function bandesTexte(img, hmin, hmax) {
    const m = carteEclat(img), res = [];
    let debut = -1;
    for (let y = 0; y <= m.h; y++) {
      let encre = false;
      if (y < m.h) for (let x = 0; x < m.w; x++) if (m.W[y * m.w + x] > 150) { encre = true; break; }
      if (encre && debut < 0) debut = y;
      if (!encre && debut >= 0) { if (y - debut >= hmin && y - debut <= hmax) res.push([debut, y - 1]); debut = -1; }
    }
    return res;
  }

  // Croissance : proportion remplie de la barre « Growth ».
  // couleur : couleur d'accent lue sur l'onglet (localiser). La barre est remplie de cette couleur, et son bord droit
  // est un trait de la même couleur (parfois adouci par la capture, d'où une tolérance plus large).
  // Sans couleur : le cyan d'origine (le rouge n'est pas testé : il varie avec les filtres de couleur).
  function lireCroissance(img, couleur) {
    const { width: w, height: h, data: d } = img, vals = [];
    // Tolérances proportionnelles à l'éclat de l'onglet : la barre peut être un peu voilée (TAB transparent sur un décor clair).
    const tolPlein = couleur ? Math.max(45, 0.25 * Math.max(...couleur)) : 0, tolBord = couleur ? 0.45 * Math.max(...couleur) : 0;
    const plein = couleur ? (x, y) => ecartCouleur(d, (y * w + x) * 4, couleur) <= tolPlein
      : (x, y) => { const i = (y * w + x) * 4; return d[i + 2] > 185 && d[i + 1] > 165; };
    const bord = couleur ? (x, y) => ecartCouleur(d, (y * w + x) * 4, couleur) <= tolBord
      : (x, y) => { const i = (y * w + x) * 4; return d[i + 2] > 150 && d[i + 1] > 130; };
    const yc = Math.floor(h / 2);
    for (const y of [yc - 1, yc, yc + 1]) {
      if (y < 0 || y >= h) continue;
      let x0 = -1;
      for (let x = 0; x < w * 0.2; x++) if (plein(x, y)) { x0 = x; break; }
      if (x0 < 0) continue;
      let x1 = x0;
      while (x1 + 1 < w && (plein(x1 + 1, y) || (x1 + 2 < w && plein(x1 + 2, y)))) x1++;
      let xr = x1;
      for (let x = w - 1; x > x1 + 2; x--) if (bord(x, y)) { xr = x; break; }
      vals.push(Math.min(1, (x1 - x0 + 1) / (xr - x0 + 1)));
    }
    return vals.length ? mediane(vals) : null;
  }

  // Statuts : une signature par ligne (début de ligne), comparée aux statuts déjà connus.
  function lignesStatuts(img, echelle) {
    const m = carteEclat(img), { W, w, h } = m;
    const enc = new Array(h).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (W[y * w + x] > 150) enc[y]++;
    const lignes = [];
    let y = 0;
    while (y < h) {
      if (!enc[y]) { y++; continue; }
      let y1 = y;
      while (y1 + 1 < h && enc[y1 + 1]) y1++;
      if (y1 - y >= 6 * echelle) lignes.push([y, y1]);
      y = y1 + 1;
    }
    const P = Math.round(PREFIXE_STATUT * echelle);
    return lignes.map(([y0, y1]) => {
      let xa = -1, xb = -1;
      for (let x = 0; x < w; x++) {
        for (let yy = y0; yy <= y1; yy++) if (W[yy * w + x] > 150) { if (xa < 0) xa = x; xb = x; break; }
      }
      // Le curseur de la souris ou une petite tache ne sont pas une ligne de texte (« - Good Diet » fait déjà ~110 px).
      if (xb - xa < 60 * echelle) return null;
      // Normalisée par l'éclat de la ligne elle-même : un filtre de couleur ne change pas la signature.
      let pmax = 0;
      for (let yy = y0; yy <= y1; yy++) for (let x = xa; x <= xb; x++) pmax = Math.max(pmax, W[yy * w + x]);
      const f = new Array(SX * SY);
      for (let gy = 0; gy < SY; gy++) {
        for (let gx = 0; gx < SX; gx++) {
          f[gy * SX + gx] = moyenneZone(m, xa + gx * P / SX, xa + (gx + 1) * P / SX,
            y0 + gy * (y1 - y0 + 1) / SY, y0 + (gy + 1) * (y1 - y0 + 1) / SY, Math.max(60, pmax - 60));
        }
      }
      return { y0, y1, xa, xb, f: f.map(v => +v.toFixed(3)) };
    }).filter(Boolean);
  }

  function distanceLigne(a, b) {
    let d = 0;
    for (let i = 0; i < a.length; i++) { const e = a[i] - b[i]; d += e * e; }
    return d / a.length;
  }

  function extraire(ctx, nom, a) {
    const r = rect(nom, a);
    return ctx.getImageData(r.x, r.y, r.w, r.h);
  }

  // Analyse complète d'une image du jeu déjà dessinée dans ctx (taille w x h).
  function analyser(ctx, w, h, gabarits) {
    const t0 = performance.now();
    const a = localiser(ctx, w, h);
    const res = { tab: !!a, ancre: a, taille: [w, h] };
    if (a) {
      res.zones = zonesValeurs(ctx, a) || {};
      for (const k of ['lat', 'long', 'alt']) res[k] = res.zones[k] ? lireNombre(extraireRect(ctx, res.zones[k]), gabarits) : null;
      res.croissance = lireCroissance(extraire(ctx, 'croissance', a), a.couleur);
      const rs = rect('statuts', a);
      res.statuts = lignesStatuts(extraire(ctx, 'statuts', a), a.s)
        .map(l => Object.assign(l, { x: rs.x + l.xa, y: rs.y + l.y0, w: l.xb - l.xa + 1, h: l.y1 - l.y0 + 1 }));
    }
    res.ms = performance.now() - t0;
    return res;
  }

  global.IsleOCR = { REF, ZONES, FORMAT_NOMBRE, rect, localiser, zonesValeurs, extraireRect, analyser, apprendre, lireNombre, variantesNombre, lireCroissance,
    lignesStatuts, distanceLigne, extraire, apprendreTexte, lireTexte, bandesTexte, apprendreOnglet, reglerOngletAppris,
    get ongletAppris() { return ongletAppris; } };
})(window);
