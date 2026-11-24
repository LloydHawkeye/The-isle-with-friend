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

  // Cyan clair de l'onglet actif (~165,244,252) : ni le texte blanc, ni les fonds sombres.
  // Tolérant aux filtres de couleur (ex. éclat dynamique RTX) qui font baisser le rouge, et aux réglages qui le
  // pâlissent : chez un ami l'onglet est à ~205,253,253, et la limite de 210 le faisait perdre au moindre écart
  // de la capture (TAB lu seulement par moments). Le blanc du texte reste exclu par l'écart bleu - rouge.
  const cyanOnglet = (d, i) => d[i] >= 40 && d[i] <= 225 && d[i + 1] >= 195 && d[i + 2] >= 195 && d[i + 2] - d[i] >= 30;

  // Retrouve l'onglet « STATUS REPORT » actif : un grand rectangle cyan plein en haut de l'image.
  // Les bordures du TAB ont la même couleur mais sont fines : elles échouent au test de hauteur.
  function localiser(ctx, w, h) {
    const hz = Math.max(1, Math.round(h * 0.3)), d = ctx.getImageData(0, 0, w, hz).data;
    const candidats = [];
    for (let y = 0; y < hz; y += 2) {
      let run = 0, debut = 0;
      for (let x = 0; x <= w; x++) {
        if (x < w && cyanOnglet(d, (y * w + x) * 4)) { if (!run) debut = x; run++; continue; }
        if (run >= w * 0.08) candidats.push({ x0: debut, W: run, y });
        run = 0;
      }
    }
    candidats.sort((a, b) => b.W - a.W);
    const vus = [];
    for (const c of candidats) {
      if (vus.some(v => Math.abs(v.x0 - c.x0) < 6 && Math.abs(v.W - c.W) < 12)) continue;
      vus.push(c);
      if (vus.length > 12) break;
      // Hauteur mesurée dans la marge gauche de l'onglet (pas de texte à cet endroit).
      const xc = c.x0 + Math.max(2, Math.round(c.W * 0.015));
      let y0 = c.y, y1 = c.y;
      while (y0 > 0 && cyanOnglet(d, ((y0 - 1) * w + xc) * 4)) y0--;
      while (y1 < hz - 1 && cyanOnglet(d, ((y1 + 1) * w + xc) * 4)) y1++;
      const H = y1 - y0 + 1, ratio = c.W / H;
      if (ratio < 3.8 || ratio > 6.5) continue;
      // Le texte sombre de l'onglet doit être « STATUS REPORT » (~79 % de sa largeur) : GROUP, MUTATIONS
      // ou NEST actifs (25 à 60 %) ou un autre élément cyan du jeu ne sont pas le Status Report.
      let xa = -1, xb = -1;
      for (let x = c.x0; x < c.x0 + c.W; x++) {
        for (let y = y0 + Math.round(H * 0.3); y <= y0 + Math.round(H * 0.7); y++) {
          const i = (y * w + x) * 4;
          if (!cyanOnglet(d, i) && Math.max(d[i], d[i + 1], d[i + 2]) < 150) { if (xa < 0) xa = x; xb = x; break; }
        }
      }
      const texte = xa < 0 ? 0 : (xb - xa + 1) / c.W;
      if (texte < 0.68 || texte > 0.9) continue;
      const s = c.W / REF_ONGLET.w;
      return { s, ox: c.x0 - REF_ONGLET.x * s, oy: y0 - REF_ONGLET.y * s, boite: { x: c.x0, y: y0, w: c.W, h: H } };
    }
    return null;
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

  function classer(s, gabarits) {
    let best = null, d1 = Infinity, d2 = Infinity;
    for (const t of gabarits) {
      const d = distance(s, t);
      if (d < d1) { if (best && best.c !== t.c) d2 = d1; d1 = d; best = t; }
      else if (d < d2 && t.c !== best.c) d2 = d;
    }
    return best ? { c: best.c, d: d1, marge: d2 - d1 } : null;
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
          return { c: ra.c + rb.c, somme: ra.somme + rb.somme, n: ra.n + rb.n, max: Math.max(ra.max, rb.max), marge: Math.min(ra.marge, rb.marge) };
        }
      }
    }
    return { c: r.c, somme: r.d, n: 1, max: r.d, marge: r.marge };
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

  const FORMAT_NOMBRE = /^-?\d{1,3}(,\d{3})*(\.\d{1,3})?$/;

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
    let texte = '', pire = 0, margeMin = Infinity;
    for (const g of gs) {
      const r = lireGlyphe(m, g, L, gabarits, amax);
      texte += r.c;
      pire = Math.max(pire, r.max);
      margeMin = Math.min(margeMin, r.marge);
    }
    if (!texte.startsWith('-') && tiretAvant(m, gs[0], L)) texte = '-' + texte;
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
      valeur: ok ? parseFloat(texte.replace(/,/g, '')) : NaN, pire, marge: margeMin };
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
  function lireCroissance(img) {
    const { width: w, height: h, data: d } = img, vals = [];
    // Remplissage = cyan clair et lumineux (le rouge n'est pas testé : il varie avec les filtres de couleur).
    const plein = (x, y) => { const i = (y * w + x) * 4; return d[i + 2] > 185 && d[i + 1] > 165; };
    const bord = (x, y) => { const i = (y * w + x) * 4; return d[i + 2] > 150 && d[i + 1] > 130; };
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
      res.croissance = lireCroissance(extraire(ctx, 'croissance', a));
      const rs = rect('statuts', a);
      res.statuts = lignesStatuts(extraire(ctx, 'statuts', a), a.s)
        .map(l => Object.assign(l, { x: rs.x + l.xa, y: rs.y + l.y0, w: l.xb - l.xa + 1, h: l.y1 - l.y0 + 1 }));
    }
    res.ms = performance.now() - t0;
    return res;
  }

  global.IsleOCR = { REF, ZONES, rect, localiser, zonesValeurs, extraireRect, analyser, apprendre, lireNombre, lireCroissance,
    lignesStatuts, distanceLigne, extraire, apprendreTexte, lireTexte, bandesTexte };
})(window);
