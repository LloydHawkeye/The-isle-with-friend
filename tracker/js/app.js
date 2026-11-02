/* Isle Plus : tracker compagnon pour The Isle Evrima (Gateway).
 * Position, croissance, conditions Prime et statuts lus sur la fenêtre partagée par le joueur. */
(function () {
  'use strict';

  // Conversion coordonnées du TAB -> carte normalisée (ajustée exactement sur 279 points, voir outils/calibrer-carte.ps1)
  const CONV = { a: 0.45413669081215, kx: 8.99280575581369e-7, b: 0.543906810256823, ky: 8.96057347886689e-7 };
  const versNorm = (lat, long) => ({ left: CONV.a + long * CONV.kx, top: CONV.b + lat * CONV.ky });
  const depuisNorm = p => ({ lat: (p.top - CONV.b) / CONV.ky, long: (p.left - CONV.a) / CONV.kx });

  const REFERENCE = {
    valeurs: { lat: '-103,556.25', long: '347,904.625', alt: '28,067.433' },
    statuts: ['Great Diet', 'Growth Rate Increased', 'Health Regen Increased', 'Blood Regen Increased', 'Bleed Resist Increased'],
    // Texte exact de la capture de référence, pour apprendre les lettres
    lignesStatuts: ['- Great Diet', '- Growth Rate Increased 61.43%', '- Health Regen Increased 5.55%', '- Blood Regen Increased 6.74%', '- Bleed Resist Increased 6.14%'],
    aliments: ['Boar, Located: All Land Biomes', 'Tenontosaurus, Located: Riverdelta, Grasslands, Jungles, Island',
      'Herrerasaurus, Located: Jungles, Riverdelta', 'Ceratosaurus, Located: All Land Biomes', 'Diabloceratops, Located: Highland , Grassland',
      'Carnotaurus, Located: Grasslands', 'Hypsilophodon, Located: Jungles, Coastal', 'Deer, Located: All Land Biomes',
      'Chicken, Located: All Land Biomes', 'Gallimimus, Located: Highlands, Grasslands'],
    profil: 'Asset Sex: Female Diet: Carnivore Mating Status: Error Max Speed: 50.6 KM/h',
  };

  const ESPECES = Object.keys(window.IsleRegimes.ESPECES).sort().concat('Autre');
  const PETITES = ['Hypsilophodon', 'Troodon', 'Beipiaosaurus', 'Dryosaurus', 'Deinosuchus'];

  // Conditions Prime : voir travail/fiche-elder.md (8 ou 10 selon les sources)
  // « À faire » (type auto / statut / manuel) puis « à ne pas perdre » (type passif : acquises par défaut).
  const CONDITIONS = [
    { id: 'sanctuaire', nom: 'Visiter un sanctuaire (juvénile, avant 50 %)', type: 'auto' },
    { id: 'migration2', nom: 'Visiter 2 zones de migration', type: 'auto' },
    { id: 'mmz', nom: 'Visiter une migration de masse (MMZ)', type: 'inactive' },
    { id: 'patrouille4', nom: 'Visiter 4 zones de patrouille', type: 'auto' },
    { id: 'diete', nom: 'Perfect Diet', type: 'statut' },
    { id: 'oeuf', nom: "Naître d'un œuf / nid d'un joueur", type: 'manuel' },
    { id: 'elever', nom: 'Élever un petit (50 % / subadulte)', type: 'manuel' },
    { id: 'fertile', nom: 'Jamais infertile', type: 'passif' },
    { id: 'spasmes', nom: 'Jamais de spasmes musculaires', type: 'passif' },
    // Information seulement : abaisse le seuil de 5 à 4, ne compte pas comme condition remplie (double comptage douteux).
    { id: 'petite', nom: 'Seuil requis (petite espèce : 4, sinon 5)', type: 'seuil' },
  ];
  const LIMITE_PRIME = 0.75;
  // Guides (theisle.info, evrimaquickguide) : le sanctuaire doit être visité « en étant juvénile ». Seuil exact non publié :
  // 50 % (début du stade subadulte, 2e slot de mutation) est une hypothèse prudente, à ajuster ici.
  const LIMITE_JUVENILE = 0.5;
  const VITESSE_MAX = 3500;   // unités du jeu par seconde (~126 km/h), au-delà une lecture est suspecte
  const SEUIL_STATUT = 0.015; // même statut : ≤ 0.008 mesuré (y compris couleurs saturées) ; statuts différents : ≥ 0.033
  const STABILITE_STATUT = 3; // une ligne inconnue doit être vue identique sur 3 lectures de suite
  const CATEGORIES = {
    neutre: { libelle: 'Sans danger', couleur: '#8fb3bf' },
    infertile: { libelle: 'Infertilité', couleur: '#ff5c5c' },
    spasmes: { libelle: 'Spasmes musculaires', couleur: '#ff5c5c' },
    diete: { libelle: 'Perfect Diet', couleur: '#7be07b' },
  };

  // ---------- Stockage local (navigateur) ----------
  const stock = {
    lire(k, d) { try { const v = localStorage.getItem('isleplus.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    ecrire(k, v) { try { localStorage.setItem('isleplus.' + k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } },
  };
  const reglages = Object.assign({ espece: '', suivre: true, pic: 87, calques: null, filtres: {}, regimeApplique: null },
    stock.lire('reglages', {}));
  const nouvelleVie = () => ({ debut: Date.now(), espece: reglages.espece, zones: {}, conditions: {}, trace: [], croissance: null, derniere: null });
  let vie = stock.lire('vie', null) || nouvelleVie();
  // Version du format des gabarits et des signatures de statut : si le lecteur change de méthode,
  // les anciens apprentissages ne sont plus comparables et sont refaits depuis la référence.
  const VERSION_LECTEUR = 4;
  if (stock.lire('versionLecteur', 1) !== VERSION_LECTEUR) {
    stock.ecrire('gabarits', null);
    stock.ecrire('statuts', null);
    stock.ecrire('versionLecteur', VERSION_LECTEUR);
    reglages.filtres = {};   // les catégories sont désormais des cases maîtresses : on repart d'un état cohérent
    reglages.calques = null;
  }
  // Statuts appris : v2 = remise à zéro unique (des lignes de décor ont pu être mémorisées comme « Perfect Diet » & co).
  if (stock.lire('versionStatuts', 1) !== 2) { stock.ecrire('statuts', null); stock.ecrire('versionStatuts', 2); }
  let gabarits = stock.lire('gabarits', null);
  let statutsConnus = stock.lire('statuts', null);
  let gabaritsLettres = [];   // appris à chaque démarrage sur le texte de la capture de référence
  let inconnus = [];
  let sauvegardeEnAttente = null;
  function sauver() {
    clearTimeout(sauvegardeEnAttente);
    sauvegardeEnAttente = setTimeout(() => { stock.ecrire('vie', vie); stock.ecrire('reglages', reglages); }, 500);
  }

  // ---------- Raccourcis DOM ----------
  const $ = id => document.getElementById(id);
  const fmt = v => v == null || Number.isNaN(v) ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 3 });
  const pct = v => v == null ? '—' : (v * 100).toFixed(1) + ' %';
  const el = (tag, props, ...enfants) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...enfants); return e; };

  // ---------- Alertes ----------
  // Plus de popup : les messages sont journalisés dans la console (l'état Prime reste visible dans la liste).
  function alerte(texte, niveau) {
    (niveau === 'danger' || niveau === 'attention' ? console.warn : console.info)(texte);
  }

  // ---------- Zones ----------
  let couches, zones, carte;
  function dansPolygone(p, pts) {
    let dedans = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.top > p.top) !== (b.top > p.top) && p.left < (b.left - a.left) * (p.top - a.top) / (b.top - a.top) + a.left) dedans = !dedans;
    }
    return dedans;
  }
  function preparerZones() {
    zones = couches.zones.map(z => {
      let l0 = 1, l1 = 0, t0 = 1, t1 = 0;
      for (const p of z.points) { l0 = Math.min(l0, p.left); l1 = Math.max(l1, p.left); t0 = Math.min(t0, p.top); t1 = Math.max(t1, p.top); }
      // Contour en coordonnées du jeu, et rayon équivalent (surface du polygone)
      const pts = z.points.map(depuisNorm);
      let aire = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) aire += (pts[j].long + pts[i].long) * (pts[j].lat - pts[i].lat);
      const rayon = Math.sqrt(Math.abs(aire / 2) / Math.PI);
      return { id: z.id, nom: z.name, kind: z.kind, points: z.points, pts, rayon, l0, l1, t0, t1 };
    });
  }
  const zonesEn = p => zones.filter(z => p.left >= z.l0 && p.left <= z.l1 && p.top >= z.t0 && p.top <= z.t1 && dansPolygone(p, z.points));

  // Distance (unités du jeu) entre un point et le bord d'une zone.
  function distanceBord(c, z) {
    let d = Infinity;
    for (let i = 0, j = z.pts.length - 1; i < z.pts.length; j = i++) {
      const a = z.pts[j], b = z.pts[i], dx = b.long - a.long, dy = b.lat - a.lat, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((c.long - a.long) * dx + (c.lat - a.lat) * dy) / l2)) : 0;
      d = Math.min(d, Math.hypot(c.long - a.long - t * dx, c.lat - a.lat - t * dy));
    }
    return d;
  }
  // Une visite ne compte que bien à l'intérieur : 20 m du bord (2000 unités), ou 30 % du rayon pour une petite zone.
  // Valeur prudente (hypothèse) : le jeu semble exiger d'entrer franchement dans la zone.
  const MARGE_VISITE = 2000;
  const margeZone = z => Math.min(MARGE_VISITE, z.rayon * 0.3);
  const NOMS_TYPES = { migration: 'Migration', patrol: 'Patrouille', sanctuary: 'Sanctuaire' };

  // ---------- Conditions Prime ----------
  const avantLimite = x => x.croissance == null || x.croissance < LIMITE_PRIME;
  const juvenile = x => x.croissance == null || x.croissance < LIMITE_JUVENILE;
  function evaluer() {
    const visites = Object.values(vie.zones).filter(avantLimite);
    const nb = k => visites.filter(z => z.kind === k).length;
    const sanctuaires = visites.filter(z => z.kind === 'sanctuary'), jeunes = sanctuaires.filter(juvenile).length;
    const detail = {
      sanctuaire: [jeunes >= 1, jeunes ? '1/1' : sanctuaires.length ? `vu à ${pct(sanctuaires[0].croissance)} : trop tard` : '0/1'],
      migration2: [nb('migration') >= 2, `${nb('migration')}/2`],
      mmz: [visites.some(z => z.kind === 'migration' && /MMZ/i.test(z.nom)), ''],
      patrouille4: [nb('patrol') >= 4, `${nb('patrol')}/4`],
      petite: [PETITES.includes(vie.espece), vie.espece || 'espèce ?'],
    };
    return CONDITIONS.map(c => {
      const e = vie.conditions[c.id];
      if (c.type === 'seuil') return { c, etat: 'info', info: `${detail.petite[0] ? 4 : 5} · ${vie.espece || 'espèce ?'}` };
      // Non active sur la version actuelle du jeu (à confirmer) : affichée mais jamais comptée.
      if (c.type === 'inactive') return { c, etat: 'info', info: 'non comptée (à confirmer)' };
      // Correction manuelle (clic) : elle remplace la détection automatique jusqu'à « Revenir à la détection auto ».
      if (e && e.manuel) return { c, etat: e.etat, info: 'manuel' };
      if (c.type === 'auto') return { c, etat: detail[c.id][0] ? 'ok' : 'attente', info: detail[c.id][1] };
      if (c.type === 'passif') return e && e.etat === 'echec'
        ? { c, etat: 'echec', info: `raté à ${pct(e.croissance)}` }
        : { c, etat: 'ok', info: 'intact' };
      if (e && e.etat === 'ok') return avantLimite(e) ? { c, etat: 'ok', info: e.auto ? 'vu dans le TAB' : '' } : { c, etat: 'tard', info: `fait à ${pct(e.croissance)}` };
      return { c, etat: 'attente', info: c.type === 'statut' ? 'auto (TAB) ou clic' : 'à cocher' };
    });
  }
  function marquer(id, etat, auto) {
    const e = vie.conditions[id];
    // Une correction manuelle gagne sur la détection : elle ne se réécrit pas tant qu'on ne la réinitialise pas.
    if (e && (e.manuel || e.etat === etat)) return false;
    vie.conditions[id] = { etat, t: Date.now(), croissance: vie.croissance, auto: !!auto };
    sauver();
    return true;
  }

  // ---------- Position ----------
  let precedent = null;
  function coherent(a, b) {
    const dt = Math.max(0.1, (b.t - a.t) / 1000);
    return Math.hypot(b.lat - a.lat, b.long - a.long) <= VITESSE_MAX * dt + 100;
  }

  function proposerPosition(p) {
    if (Math.abs(p.lat) > 650000 || Math.abs(p.long) > 650000) return;
    // Deux lectures successives cohérentes entre elles = position confirmée (une lecture isolée ne suffit pas).
    const ok = precedent && coherent(precedent, p);
    precedent = p;
    if (ok) accepterPosition(p);
  }

  function accepterPosition(p) {
    vie.derniere = p;
    IsleRooms.publier(p);
    const n = versNorm(p.lat, p.long);
    const der = vie.trace[vie.trace.length - 1];
    if (!der || Math.hypot(p.lat - der.lat, p.long - der.long) > 250) {
      vie.trace.push({ lat: p.lat, long: p.long, t: p.t });
      if (vie.trace.length > 20000) vie.trace.splice(0, vie.trace.length - 20000);
    }
    const ici = zonesEn(n), auBord = [];
    for (const z of ici) {
      if (vie.zones[z.id]) continue;
      if (distanceBord(p, z) < margeZone(z)) { auBord.push(z); continue; }
      vie.zones[z.id] = { kind: z.kind, nom: z.nom, t: p.t, croissance: vie.croissance };
      const tard = vie.croissance != null && vie.croissance >= LIMITE_PRIME;
      alerte(`Nouvelle zone : ${NOMS_TYPES[z.kind]} « ${z.nom} »${tard ? ' (après 75 %, ne compte plus)' : ''}`, tard ? 'info' : 'succes');
    }
    $('zoneActuelle').textContent = ici.length
      ? ici.map(z => `${NOMS_TYPES[z.kind]} : ${z.nom}${auBord.includes(z) ? ' (au bord : avance encore pour valider)' : ''}`).join(' · ')
      : 'hors zone de quête';
    majCarte(true);
    rendreConditions();
    rendrePosition();
    sauver();
  }

  // Coordonnées copiées en jeu (clic sur la position dans le TAB) : « -15,103.278, 90,013.869,  31,482.91 » = Lat, Long, Alt.
  function lireCoordonnees(txt) {
    const t = String(txt || '').trim();
    let morceaux = t.split(/,\s+|;|\t|\n/).map(s => s.trim()).filter(Boolean);
    if (morceaux.length < 2) morceaux = t.split(/\s+/).filter(Boolean);
    const nombres = morceaux.map(s => s.replace(/,/g, '')).filter(s => /^-?\d+(\.\d+)?$/.test(s)).map(Number);
    if (nombres.length < 2 || morceaux.length > 4) return null;
    const [lat, long, alt] = nombres;
    if (Math.abs(lat) > 650000 || Math.abs(long) > 650000) return null;
    return { lat, long, alt: alt == null ? null : alt };
  }

  let derniereLecture = null;
  function placerManuel(c, texte) {
    precedent = null;
    accepterPosition({ lat: c.lat, long: c.long, alt: c.alt, t: Date.now(), manuel: true });
    // TAB vu il y a moins de 15 s : on apprend la forme exacte de tes chiffres à partir de ce que tu as collé.
    let appris = 0;
    if (texte && derniereLecture && Date.now() - derniereLecture.t < 15000) {
      const morceaux = texte.trim().split(/,\s+/), noms = ['lat', 'long', 'alt'];
      morceaux.slice(0, 3).forEach((m, i) => {
        const img = derniereLecture.images[noms[i]];
        const r = img && IsleOCR.apprendre(img, m);
        if (r && r.ok) { gabarits = gabarits.concat(r.gabarits); appris++; }
      });
      if (appris) {
        if (gabarits.length > 400) gabarits = gabarits.slice(0, 32).concat(gabarits.slice(-368));
        stock.ecrire('gabarits', gabarits);
      }
    }
    alerte(`Position placée : ${fmt(c.lat)}, ${fmt(c.long)}${appris ? ` · chiffres appris sur ton écran (${appris}/3)` : ''}`, 'info');
  }

  // ---------- Croissance ----------
  // La barre peut s'animer à l'ouverture du TAB ou être cachée par le curseur : une valeur n'est retenue
  // que si 3 lectures de suite concordent, et une baisse doit durer plus de 4 s pour suggérer une nouvelle vie.
  const tamponCroissance = [];
  let baisseDepuis = 0;
  function proposerCroissance(v) {
    if (v == null) return;
    tamponCroissance.push(v);
    if (tamponCroissance.length > 3) tamponCroissance.shift();
    if (tamponCroissance.length < 3 || Math.max(...tamponCroissance) - Math.min(...tamponCroissance) > 0.004) return;
    const m = tamponCroissance[2];
    if (vie.croissance != null && m < vie.croissance - 0.08) {
      if (!baisseDepuis) baisseDepuis = Date.now();
      else if (Date.now() - baisseDepuis > 4000) $('banniereVie').hidden = false;
      return;
    }
    baisseDepuis = 0;
    if (vie.croissance != null && m < vie.croissance) return; // la croissance ne redescend pas : petite variation de lecture
    if (vie.croissance != null && vie.croissance < LIMITE_PRIME && m >= LIMITE_PRIME) {
      alerte('75 % atteint : les conditions Prime sont verrouillées. Teste le 4e slot de mutation.', 'attention');
    }
    vie.croissance = m;
    rendreCroissance();
  }

  // ---------- Statuts ----------
  function meilleurStatut(f) {
    let best = null, d = Infinity;
    for (const s of statutsConnus) { const x = IsleOCR.distanceLigne(s.f, f); if (x < d) { d = x; best = s; } }
    return best ? { s: best, d } : null;
  }

  // Vignette d'une ligne de statut (pour les lignes que l'outil n'a pas réussi à lire).
  function vignette(ctx, l) {
    const m = 4, c = el('canvas', { width: l.w + 2 * m, height: l.h + 2 * m });
    c.getContext('2d').drawImage(ctx.canvas, l.x - m, l.y - m, c.width, c.height, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }

  function appliquerStatut(s) {
    if (s.categorie === 'infertile' && marquer('fertile', 'echec')) alerte(`INFERTILITÉ détectée (« ${s.nom} ») : condition Prime perdue.`, 'danger');
    if (s.categorie === 'spasmes' && marquer('spasmes', 'echec')) alerte(`SPASMES MUSCULAIRES détectés (« ${s.nom} ») : condition Prime perdue.`, 'danger');
    if (s.categorie === 'diete' && marquer('diete', 'ok', true)) alerte('Perfect Diet détecté dans le TAB : condition validée.', 'succes');
    rendreConditions();
  }

  // ---------- Lecture de texte ----------
  // Distance d'édition (nombre de lettres à changer, ajouter ou retirer).
  function levenshtein(a, b) {
    let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cour = [i];
      for (let j = 1; j <= b.length; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prec = cour;
    }
    return prec[b.length];
  }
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
  const SEUIL_TEXTE = 0.035;  // écart moyen mesuré : 0,000 à 0,010 sur les statuts, jusqu'à 0,02 sur les aliments
  const ecartMots = a => Math.max(4, Math.round(5 * a.s));

  function nomDepuisTexte(texte) {
    return texte.replace(/^[\s\-–•.]+/, '').replace(/[\d.,]+\s*%?/g, '').replace(/\s+/g, ' ').trim();
  }

  function apprendreStatut(u, categorie, nom) {
    const s = { nom, categorie, f: u.f };
    statutsConnus.push(s);
    stock.ecrire('statuts', statutsConnus);
    inconnus = inconnus.filter(x => x !== u);
    if (categorie !== 'neutre') {
      // La détection a eu lieu à ce moment-là : on date l'échec à la croissance de la détection.
      const avant = vie.croissance;
      vie.croissance = u.croissance;
      appliquerStatut(s);
      vie.croissance = avant;
    }
    statutsAffiches = '';
    rendreInconnus(); rendreConditions(); rendreStatutsAppris();
  }

  // Une ligne jamais vue est lue en texte et classée toute seule. Seules les lignes illisibles restent
  // dans « Lignes non lues », sans alerte ni question (on peut les identifier à la main si on veut).
  let statutsAffiches = '', analyses = 0, candidats = [];
  function traiterStatuts(lignes, ctx, a) {
    analyses++;
    const actuels = [];
    for (const l of lignes) {
      const m = meilleurStatut(l.f);
      if (m && m.d < SEUIL_STATUT) { actuels.push(m.s); appliquerStatut(m.s); continue; }
      const nonLu = inconnus.find(u => IsleOCR.distanceLigne(u.f, l.f) < SEUIL_STATUT);
      if (nonLu) { actuels.push({ nom: nonLu.texte ? `${nonLu.texte} (lecture incertaine)` : 'Ligne non lue', categorie: 'inconnu' }); continue; }
      // Une ligne inconnue doit rester identique plusieurs lectures de suite : un survol de souris ou
      // une infobulle change l'image en permanence.
      let c = candidats.find(x => IsleOCR.distanceLigne(x.f, l.f) < SEUIL_STATUT);
      if (!c) { c = { f: l.f, vus: 0 }; candidats.push(c); }
      c.vus++; c.tic = analyses;
      if (c.vus < STABILITE_STATUT) continue;
      const lu = IsleOCR.lireTexte(ctx.getImageData(l.x - 3, l.y - 3, l.w + 6, l.h + 6), gabaritsLettres, ecartMots(a));
      const connu = nomConnu(lu.texte);
      const nom = connu || nomDepuisTexte(lu.texte), categorie = classerTexte(lu.texte);
      // Infertilité / spasmes : on préfère une fausse alerte à un oubli, d'où une tolérance plus large.
      const sur = connu || (nom.length >= 3 && (lu.moyenne <= SEUIL_TEXTE || (categorie !== 'neutre' && nom.length >= 8 && lu.moyenne <= 0.08)));
      if (sur) {
        const s = { nom, categorie, f: l.f, auto: true };
        statutsConnus.push(s);
        stock.ecrire('statuts', statutsConnus);
        actuels.push(s);
        appliquerStatut(s);
        rendreStatutsAppris();
        continue;
      }
      inconnus.push({ f: l.f, image: vignette(ctx, l), texte: nom, croissance: vie.croissance });
      if (inconnus.length > 6) inconnus.shift();
      actuels.push({ nom: nom ? `${nom} (lecture incertaine)` : 'Ligne non lue', categorie: 'inconnu' });
      rendreInconnus();
    }
    candidats = candidats.filter(x => x.tic === analyses && x.vus < STABILITE_STATUT);
    const cle = actuels.map(s => s.nom).join('|');
    if (cle === statutsAffiches) return;
    statutsAffiches = cle;
    $('statutsActuels').replaceChildren(...actuels.map(s => el('li', { textContent: s.nom, style: `color:${(CATEGORIES[s.categorie] || { couleur: '#ffb347' }).couleur}` })));
  }

  // ---------- Analyse d'une image ----------
  // Une lecture nette (écart < 0,06) est prise telle quelle. Une lecture un peu moins nette (jusqu'à 0,10, pluie ou fond clair
  // derrière le TAB) n'est acceptée que si elle reste plausible par rapport à la dernière position connue.
  function lectureAcceptee(l, champ) {
    if (!l) return null;
    if (l.ok) return l.valeur;
    const d = vie.derniere;
    if (!l.plausible || !d) return null;
    const v = parseFloat(l.texte.replace(/,/g, '')), dt = Math.min(120, Math.max(1, (Date.now() - d.t) / 1000));
    return Math.abs(v - d[champ]) <= VITESSE_MAX * dt + 500 ? v : null;
  }

  function traiterAnalyse(r, ctx) {
    const lat = r.tab ? lectureAcceptee(r.lat, 'lat') : null, long = r.tab ? lectureAcceptee(r.long, 'long') : null;
    // TAB « confirmé » = au moins une coordonnée lue pour de bon. Un cadre cyan du jeu, ou une scène claire, peut ressembler
    // à l'onglet : sans cette confirmation, on lisait des « statuts » dans le décor (herbe, pluie…).
    const confirme = lat != null || long != null;
    $('etatTab').textContent = confirme ? 'TAB ouvert : lecture' : 'En attente du TAB';
    $('etatTab').className = 'pastille ' + (confirme ? 'ok' : 'attente');
    $('perf').textContent = `${r.ms.toFixed(0)} ms`;
    rendreDiagnostic(r, ctx);
    if (!r.tab) return;
    // Images des valeurs gardées quelques secondes : si l'utilisateur colle sa position, on apprend ses chiffres.
    if (r.zones) derniereLecture = { t: Date.now(), images: Object.fromEntries(['lat', 'long', 'alt'].filter(k => r.zones[k]).map(k => [k, IsleOCR.extraireRect(ctx, r.zones[k])])) };
    if (lat != null && long != null) {
      proposerPosition({ lat, long, alt: r.alt && r.alt.ok ? r.alt.valeur : null, t: Date.now() });
    }
    if (!confirme) return;   // pas de TAB lisible : ni croissance ni statuts
    proposerCroissance(r.croissance);
    // Statuts et régime seulement si le Status Report est vraiment affiché (bloc « Asset Location » trouvé).
    if (!r.zones || !(r.zones.lat || r.zones.long)) return;
    traiterStatuts(r.statuts || [], ctx, r.ancre);
  }

  // ---------- Régime et aliments (lus dans le TAB) ----------
  // Ce que mange chaque espèce : js/regimes.js (evrimaquickguide.com).
  const { ALIMENTS, ALIAS, ESPECES: REGIMES } = window.IsleRegimes;
  const normaliser = t => t.toLowerCase().replace(/[^a-z]/g, '');
  const vocabulaire = Object.entries(ALIMENTS).map(([nom, v]) => ({ nom, mot: normaliser(nom), cle: v.cle, cat: v.cat }))
    .concat(Object.entries(ALIAS).map(([alias, nom]) => ({ nom, mot: normaliser(alias), cle: ALIMENTS[nom].cle, cat: ALIMENTS[nom].cat })));
  function rapprocher(texte) {
    const mot = normaliser(texte);
    if (mot.length < 3) return null;
    // Accepté jusqu'à ~1 faute sur 3 lettres, à condition que le 2e candidat soit nettement moins proche.
    let best = null, dmin = Infinity, d2 = Infinity;
    // Le 2e candidat doit désigner un autre aliment (un alias du même nom ne compte pas comme concurrent).
    const dist = vocabulaire.map(v => [levenshtein(mot, v.mot), v]).sort((x, y) => x[0] - y[0]);
    if (dist.length) {
      [dmin, best] = dist[0];
      const autre = dist.find(([, v]) => v.nom !== best.nom);
      d2 = autre ? autre[0] : Infinity;
    }
    return dmin <= Math.max(2, Math.round(best.mot.length * 0.35)) && d2 - dmin >= 2 ? best : null;
  }

  const NOMS_REGIMES = { carnivore: 'Carnivore', herbivore: 'Herbivore', omnivore: 'Omnivore', piscivore: 'Piscivore' };

  // Régime et aliments viennent uniquement de l'espèce choisie dans la liste (plus de lecture ni de devinette dans le TAB).
  function afficherRegime() {
    const r = REGIMES[vie.espece];
    $('regimeLu').textContent = r
      ? `${vie.espece} : ${NOMS_REGIMES[r.regime] || r.regime} · ${r.aliments.length} aliments`
      : 'Régime : choisis ton espèce dans la liste.';
  }

  // Affiche sur la carte tout ce que mange l'espèce choisie. Une catégorie sans aliment est éteinte.
  function filtrerSurAliments(noms) {
    const surCarte = [...new Set(noms)].map(n => ALIMENTS[n]).filter(v => v && v.cle);
    for (const cat of ['animals', 'plants']) {
      const cles = surCarte.filter(v => v.cat === cat).map(v => v.cle);
      for (const k of clesCategorie(cat)) carte.filtres[cat + ':' + k] = cles.includes(k);
    }
    synchroniserCalques();
    const vus = [...new Set(surCarte.map(v => v.cle))];
    const nomDe = k => NOMS_FR[k] || (Object.entries(ALIMENTS).find(([, v]) => v.cle === k) || [k])[0];
    if (vus.length) alerte(`Carte filtrée sur ce que mange ton dino (${vus.length} types) : ${vus.map(nomDe).join(', ')}`, 'info');
  }

  function choisirEspece(esp) {
    vie.espece = reglages.espece = esp;
    $('espece').value = esp;
    sauver();
    rendreConditions();
    afficherRegime();
    if (REGIMES[esp]) filtrerSurAliments(REGIMES[esp].aliments);
  }

  let dernierDiag = 0;
  function rendreDiagnostic(r, ctx) {
    if (!$('diag').open || Date.now() - dernierDiag < 500) return;
    dernierDiag = Date.now();
    const a = r.ancre;
    $('debug').textContent = `image reçue : ${r.taille[0]}×${r.taille[1]}\n`
      + (a ? `onglet STATUS REPORT trouvé en ${a.boite.x},${a.boite.y} (échelle ${a.s.toFixed(3)})\n` : 'onglet STATUS REPORT introuvable (TAB fermé ou autre onglet ?)\n')
      + ['lat', 'long', 'alt'].map(k => `${k} : ${r[k] ? r[k].texte : '∅'} ${r[k] && r[k].ok ? '✓' : '✗'}${r[k] ? ` (écart ${r[k].pire.toFixed(3)})` : ''}`).join('\n')
      + `\ncroissance brute : ${pct(r.croissance)} · lignes de statut : ${(r.statuts || []).length} · ${r.ms.toFixed(1)} ms`;
    const box = $('diagImages');
    box.replaceChildren();
    if (!a) return;
    for (const k of ['lat', 'long', 'alt']) {
      const z = r.zones && r.zones[k];
      if (!z) { box.append(el('div', { className: 'petit', textContent: `${k} : zone introuvable` })); continue; }
      const c = el('canvas', { width: z.w, height: z.h, title: k });
      c.getContext('2d').drawImage(ctx.canvas, z.x, z.y, z.w, z.h, 0, 0, z.w, z.h);
      box.append(c);
    }
  }

  // ---------- Capture de la fenêtre ----------
  let flux = null, capteur = null, video = null, minuteur = null, intervalle = null, occupe = false;
  const toile = document.createElement('canvas');
  const ctxToile = toile.getContext('2d', { willReadFrequently: true });

  async function lireImage() {
    let source, w, h, bmp = null;
    if (capteur) {
      bmp = await capteur.grabFrame();
      source = bmp; w = bmp.width; h = bmp.height;
    } else {
      source = video; w = video.videoWidth; h = video.videoHeight;
    }
    if (!w || !h) return;
    if (toile.width !== w || toile.height !== h) { toile.width = w; toile.height = h; }
    ctxToile.drawImage(source, 0, 0);
    if (bmp) bmp.close();
    traiterAnalyse(IsleOCR.analyser(ctxToile, w, h, gabarits), ctxToile);
  }

  async function tic() {
    if (occupe || !flux) return;
    occupe = true;
    try { await lireImage(); } catch (e) { /* image pas encore disponible */ }
    occupe = false;
  }

  async function demarrer() {
    try {
      flux = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
    } catch (e) {
      alerte('Partage annulé ou refusé.', 'info');
      return;
    }
    const piste = flux.getVideoTracks()[0];
    piste.addEventListener('ended', arreter);
    if ('ImageCapture' in window) {
      capteur = new ImageCapture(piste);
    } else {
      video = el('video', { muted: true });
      video.srcObject = flux;
      await video.play();
    }
    // Minuteur dans un worker : le navigateur le ralentit beaucoup moins quand la page est en arrière-plan.
    try {
      const code = 'let t;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}';
      minuteur = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      minuteur.onmessage = tic;
      minuteur.postMessage(125);
    } catch (e) {
      intervalle = setInterval(tic, 125);
    }
    $('btnCapture').textContent = 'Arrêter le partage';
    $('etatCapture').textContent = 'Fenêtre partagée';
    $('etatCapture').className = 'pastille ok';
  }

  function arreter() {
    if (minuteur) { minuteur.terminate(); minuteur = null; }
    clearInterval(intervalle);
    if (flux) flux.getTracks().forEach(t => t.stop());
    flux = null; capteur = null; video = null;
    $('btnCapture').textContent = 'Partager la fenêtre du jeu';
    $('etatCapture').textContent = 'Capture arrêtée';
    $('etatCapture').className = 'pastille';
    $('etatTab').textContent = '—';
    $('etatTab').className = 'pastille';
  }

  // ---------- Apprentissage (gabarits des chiffres et statuts de référence) ----------
  function charger(src) {
    return new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error(src)); i.src = src; });
  }

  function apprendreDepuis(ctx, w, h, valeurs) {
    const a = IsleOCR.localiser(ctx, w, h);
    if (!a) return { ok: false, message: 'onglet STATUS REPORT introuvable : ouvre le TAB.' };
    const zones = IsleOCR.zonesValeurs(ctx, a);
    if (!zones) return { ok: false, message: 'titre « Asset Location » introuvable.' };
    let g = [];
    for (const k of ['lat', 'long', 'alt']) {
      if (!valeurs[k]) continue;
      if (!zones[k]) return { ok: false, message: `valeur « ${k} » introuvable dans le TAB.` };
      const r = IsleOCR.apprendre(IsleOCR.extraireRect(ctx, zones[k]), valeurs[k]);
      if (!r.ok) return { ok: false, message: `« ${k} » : ${r.trouves} caractères vus pour ${r.attendus} attendus.` };
      g = g.concat(r.gabarits);
    }
    return { ok: true, gabarits: g };
  }

  async function apprendreReference() {
    if (!window.ISLE_REFERENCE_TAB) throw new Error('reference absente');
    const img = await charger(window.ISLE_REFERENCE_TAB);
    const c = el('canvas', { width: img.naturalWidth, height: img.naturalHeight });
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const r = apprendreDepuis(ctx, c.width, c.height, REFERENCE.valeurs);
    if (!r.ok) throw new Error('apprentissage de référence impossible : ' + r.message);
    if (!gabarits) { gabarits = r.gabarits; stock.ecrire('gabarits', gabarits); }
    const an = IsleOCR.analyser(ctx, c.width, c.height, gabarits);
    if (!statutsConnus) {
      statutsConnus = an.statuts.map((l, i) => ({ nom: REFERENCE.statuts[i] || 'Statut ' + (i + 1), categorie: 'neutre', f: l.f }));
      stock.ecrire('statuts', statutsConnus);
    }
    // Lettres : statuts, aliments (sans l'icône α/β/γ, d'où le départ décalé) et ligne du profil.
    const a = an.ancre, ecart = ecartMots(a), lire = (x, y, w, h) => ctx.getImageData(x, y, w, h);
    gabaritsLettres = [];
    an.statuts.forEach((l, i) => {
      if (REFERENCE.lignesStatuts[i]) gabaritsLettres.push(...IsleOCR.apprendreTexte(lire(l.x - 3, l.y - 3, l.w + 6, l.h + 6), REFERENCE.lignesStatuts[i], ecart));
    });
    const za = IsleOCR.rect('aliments', a), xa = Math.round(a.ox + 685 * a.s), wa = za.x + za.w - xa;
    IsleOCR.bandesTexte(lire(xa, za.y, wa, za.h), Math.round(10 * a.s), Math.round(26 * a.s)).forEach(([y0, y1], i) => {
      if (REFERENCE.aliments[i]) gabaritsLettres.push(...IsleOCR.apprendreTexte(lire(xa, za.y + y0 - 3, wa, y1 - y0 + 7), REFERENCE.aliments[i], ecart));
    });
    const zp = IsleOCR.rect('profil', a);
    gabaritsLettres.push(...IsleOCR.apprendreTexte(lire(zp.x, zp.y, zp.w, zp.h), REFERENCE.profil, ecart));
  }

  function recalibrer() {
    if (!flux || !toile.width) { alerte('Partage d’abord la fenêtre du jeu, TAB ouvert.', 'info'); return; }
    const c = lireCoordonnees($('calCoords').value);
    if (!c) { alerte('Colle les coordonnées copiées en jeu (Lat, Long, Alt).', 'info'); return; }
    // On réapprend à partir du texte exact collé (mêmes séparateurs que l'affichage du TAB).
    const morceaux = $('calCoords').value.trim().split(/,\s+/);
    const r = apprendreDepuis(ctxToile, toile.width, toile.height, { lat: morceaux[0], long: morceaux[1], alt: morceaux[2] });
    if (!r.ok) { alerte('Échec : ' + r.message, 'attention'); return; }
    gabarits = r.gabarits;
    stock.ecrire('gabarits', gabarits);
    alerte('Chiffres réappris sur ton écran.', 'succes');
  }

  // ---------- Rendu du panneau ----------
  function rendrePosition() {
    const p = vie.derniere;
    $('posLat').textContent = p ? fmt(p.lat) : '—';
    $('posLong').textContent = p ? fmt(p.long) : '—';
    $('posAlt').textContent = p ? fmt(p.alt) : '—';
    $('posAge').textContent = p ? `il y a ${Math.max(0, Math.round((Date.now() - p.t) / 1000))} s${p.manuel ? ' (collée)' : ''}` : 'aucune lecture';
  }

  function rendreCroissance() {
    const v = vie.croissance;
    $('croissanceValeur').textContent = pct(v);
    $('croissanceBarre').style.width = v == null ? '0' : (v * 100).toFixed(1) + '%';
    $('croissanceBarre').className = v != null && v >= LIMITE_PRIME ? 'tard' : '';
    $('reperePic').style.left = reglages.pic + '%';
    $('legendePic').style.left = reglages.pic + '%';
    $('legendePic').textContent = reglages.pic + ' %';
    rendreConditions();
  }

  let cleConditions = '';
  // Un seul écouteur sur la liste, lu au moment du clic : pas de référence à une ancienne ligne.
  function cliquerCondition(id) {
    const x = evaluer().find(v => v.c.id === id);
    if (!x) return;
    if (x.c.type === 'manuel') {
      if (vie.conditions[id] && vie.conditions[id].etat === 'ok') delete vie.conditions[id];
      else vie.conditions[id] = { etat: 'ok', t: Date.now(), croissance: vie.croissance, manuel: true };
    } else {
      // Passives (infertilité, spasmes) : perdue (rouge) ↔ intacte. Conditions à accomplir : fait ↔ à faire, jamais rouge.
      // Le choix est figé (manuel) : la détection ne le réécrit plus.
      const suivant = x.c.type === 'passif'
        ? (x.etat === 'ok' ? 'echec' : 'ok')
        : (x.etat === 'ok' ? 'attente' : 'ok');
      vie.conditions[id] = { etat: suivant, t: Date.now(), croissance: vie.croissance, manuel: true };
    }
    sauver(); rendreConditions();
  }
  $('conditions').addEventListener('click', e => {
    const li = e.target.closest('li[data-id]');
    if (li) cliquerCondition(li.dataset.id);
  });

  function rendreConditions() {
    const ev = evaluer();
    const requis = PETITES.includes(vie.espece) ? 4 : 5;
    const faits = ev.filter(x => x.etat === 'ok').length;
    const verrou = vie.croissance != null && vie.croissance >= LIMITE_PRIME;
    $('primeCompteur').textContent = `${faits} / ${requis}`;
    $('primeCompteur').className = faits >= requis ? 'ok' : (verrou ? 'echec' : '');
    $('primeResume').textContent = verrou
      ? (faits >= requis ? 'Verrouillé : Prime probable. Vérifie le 4e slot.' : 'Verrouillé : Frail probable.')
      : (faits >= requis ? 'Seuil atteint : ne perds pas les conditions passives !' : `Encore ${requis - faits} condition(s) avant 75 %.`);
    const icones = { ok: '✔', echec: '✖', attente: '○', tard: '⏱', info: 'ℹ' };
    const titre = t => el('li', { className: 'cond-titre', textContent: t });
    // Liste reconstruite seulement si son contenu change : elle est mise à jour à chaque analyse du TAB,
    // et un remplacement entre le clic et son relâchement faisait perdre le clic.
    const cle = ev.map(x => `${x.c.id}|${x.etat}|${x.info}`).join('§');
    if (cle === cleConditions) return;
    cleConditions = cle;
    const lignes = ev.map(x => {
      const cliquable = ['manuel', 'statut', 'auto', 'passif'].includes(x.c.type);
      const li = el('li', { className: 'cond ' + x.etat + (cliquable ? ' cliquable' : '') },
        el('span', { className: 'ico', textContent: icones[x.etat] }),
        el('span', { className: 'nom', textContent: x.c.nom + (x.c.note ? ` (${x.c.note})` : '') }),
        el('span', { className: 'info', textContent: x.info }));
      if (cliquable) {
        li.dataset.id = x.c.id;
        li.title = x.c.type === 'manuel' ? 'Cliquer pour cocher / décocher' : 'Cliquer pour corriger à la main (valider ou invalider)';
      }
      return li;
    });
    // « À faire » d'abord, puis « à ne pas perdre » : une condition passive ne se coche pas, elle se perd.
    const seuil = lignes.filter((l, i) => ev[i].c.type === 'seuil');
    const aFaire = lignes.filter((l, i) => ev[i].c.type !== 'passif' && ev[i].c.type !== 'seuil'), aGarder = lignes.filter((l, i) => ev[i].c.type === 'passif');
    $('conditions').replaceChildren(...seuil, titre('À faire'), ...aFaire, titre('À ne pas perdre (comptent dans le total tant qu’elles sont intactes)'), ...aGarder);
    const visites = Object.values(vie.zones);
    $('zonesVisitees').textContent = visites.length
      ? visites.map(z => `${NOMS_TYPES[z.kind]} ${z.nom} (${pct(z.croissance)})`).join(' · ')
      : 'aucune pour cette vie';
  }

  function rendreInconnus() {
    $('inconnus').replaceChildren(...inconnus.map(u => {
      const actions = el('div', { className: 'actions' });
      for (const [cat, def] of Object.entries(CATEGORIES)) {
        const b = el('button', { textContent: def.libelle });
        b.onclick = () => {
          const nom = cat === 'neutre' ? (prompt('Nom de ce statut (facultatif) :', u.texte || '') || 'Statut sans danger') : def.libelle;
          apprendreStatut(u, cat, nom);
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

  function rendreStatutsAppris() {
    $('statutsAppris').textContent = statutsConnus.map(s => `${s.nom} [${CATEGORIES[s.categorie].libelle}]`).join(' · ');
  }

  function majCarte(deplacement) {
    if (!carte) return;
    carte.visitees = new Set(Object.keys(vie.zones));
    carte.trace = vie.trace.map(p => versNorm(p.lat, p.long));
    const p = vie.derniere;
    carte.joueur = p ? versNorm(p.lat, p.long) : null;
    const n = vie.trace.length;
    if (n >= 2) {
      const a = vie.trace[n - 2], b = vie.trace[n - 1];
      carte.cap = Math.atan2((b.lat - a.lat) * CONV.ky * carte.IH, (b.long - a.long) * CONV.kx * carte.IW);
    } else carte.cap = null;
    if (p && deplacement && reglages.suivre) carte.centrerSur(carte.joueur);
    carte.sale = true;
  }

  // ---------- Calques et filtres ----------
  const NOMS_FR = {
    boar: 'Sanglier', chicken: 'Poulet', crab: 'Crabe', deer: 'Cerf', deino: 'Deino (IA)', dryo: 'Dryo (IA)', fish: 'Poisson',
    frog: 'Grenouille', galli: 'Galli (IA)', goat: 'Chèvre', rabbit: 'Lapin', taco: 'Taco', turtle: 'Tortue',
    gastro: 'Gastrolithe', mudwallow: 'Boue (mud wallow)', saltrock: 'Pierre à sel',
  };
  // Une catégorie (Animaux, Plantes…) est la case maîtresse de ses espèces : elle est cochée si au moins
  // une espèce l'est (partielle si certaines seulement), et la cocher / décocher règle toutes les espèces.
  const especesParCategorie = {};
  const synchros = [];
  const clesCategorie = cat => especesParCategorie[cat] || [];
  function memoriserCalques() {
    reglages.calques = Object.assign({}, carte.calques);
    reglages.filtres = Object.assign({}, carte.filtres);
    carte.sale = true;
    sauver();
  }
  function synchroniserCalques() { synchros.forEach(f => f()); memoriserCalques(); }

  function rendreCalques() {
    if (reglages.calques) { delete reglages.calques.reperes; Object.assign(carte.calques, reglages.calques); }
    Object.assign(carte.filtres, reglages.filtres);
    const caseCalque = (k, nom, couleur) => {
      const cb = el('input', { type: 'checkbox', checked: !!carte.calques[k] });
      cb.onchange = () => { carte.calques[k] = cb.checked; memoriserCalques(); };
      return el('label', {}, cb, ' ', ...(couleur ? [el('span', { textContent: '■', style: `color:${couleur}` }), ' '] : []), nom);
    };
    const groupe = (titre, cat, elements, aide) => {
      especesParCategorie[cat] = elements.map(e => e[0]);
      const cle = k => cat + ':' + k;
      // Espèce jamais réglée : elle suit l'état de sa catégorie (éteinte par défaut).
      for (const [k] of elements) if (!(cle(k) in carte.filtres)) carte.filtres[cle(k)] = !!carte.calques[cat];
      const etiquette = caseCalque(cat, titre), maitre = etiquette.querySelector('input');
      const liste = el('div', { className: 'filtres' });
      const cases = elements.map(([k, nom, icone, n]) => {
        const cb = el('input', { type: 'checkbox' });
        cb.onchange = () => { carte.filtres[cle(k)] = cb.checked; synchroniserCalques(); };
        liste.append(el('label', {}, cb, el('img', { src: `donnees/icones/${icone}.png`, alt: '', onerror() { this.remove(); } }), ` ${nom} `, el('span', { className: 'petit', textContent: n })));
        return cb;
      });
      const synchro = () => {
        cases.forEach((cb, i) => { cb.checked = carte.filtres[cle(elements[i][0])] === true; });
        const nb = cases.filter(cb => cb.checked).length;
        carte.calques[cat] = nb > 0;
        maitre.checked = nb > 0;
        maitre.indeterminate = nb > 0 && nb < cases.length;
      };
      synchros.push(synchro);
      const regler = v => { for (const [k] of elements) carte.filtres[cle(k)] = v; synchroniserCalques(); };
      maitre.onchange = () => regler(maitre.checked);
      const tout = el('button', { textContent: 'tout' }), rien = el('button', { textContent: 'rien' });
      tout.onclick = () => regler(true);
      rien.onclick = () => regler(false);
      synchro();
      return el('details', {}, el('summary', {}, etiquette), aide ? el('div', { className: 'petit', textContent: aide }) : '', el('div', { className: 'boutons' }, tout, rien), liste);
    };
    // Compte par espèce : [clé, nom, icône, texte du nombre]
    const parCle = cat => {
      const m = new Map();
      for (const r of couches.resources) if (r.category === cat) {
        const e = m.get(r.key) || { cle: r.key, nom: NOMS_FR[r.key] || r.name, icone: r.iconKey, points: 0, zones: 0 };
        e.points++; m.set(r.key, e);
      }
      if (cat === 'animals') {
        for (const z of couches.aiSpawnZones) for (const k of new Set(z.speciesKeys.map(CarteGateway.especeIA))) {
          const e = m.get(k) || { cle: k, nom: NOMS_FR[k] || k, icone: CarteGateway.ICONE_IA[k] || k, points: 0, zones: 0 };
          e.zones++; m.set(k, e);
        }
      }
      return [...m.values()].sort((a, b) => a.nom.localeCompare(b.nom))
        .map(e => [e.cle, e.nom, e.icone, e.zones ? `${e.points} + ${e.zones} zones` : String(e.points)]);
    };
    $('calques').replaceChildren(
      caseCalque('migration', 'Migrations', '#2ee66b'), caseCalque('patrol', 'Patrouilles', '#ffe83a'), caseCalque('sanctuary', 'Sanctuaires', '#ff9a1f'),
      caseCalque('noms', 'Noms des zones'), caseCalque('water', 'Points d’eau'), caseCalque('routes', 'Routes'), caseCalque('nomsRoutes', 'Noms des routes (ponts…)'),
      caseCalque('trace', 'Mon trajet'), caseCalque('tracesAmis', 'Trajets des amis'),
      groupe('Animaux', 'animals', parCle('animals'), 'Points : emplacements repérés. Zones pointillées : zones où le jeu fait réapparaître l’animal (max et délai en zoomant).'),
      groupe('Plantes', 'plants', parCle('plants')),
      groupe('Sel, gastrolithes, boue', 'earth', parCle('earth')));
  }

  // Clic sur la carte : coordonnées et zones sous le curseur (rien n'est enregistré).
  function panneauClic(n) {
    const c = depuisNorm(n), ici = zonesEn(n), box = $('clic');
    box.replaceChildren(`Lat ${fmt(Math.round(c.lat))} · Long ${fmt(Math.round(c.long))}` + (ici.length ? ' · ' + ici.map(z => `${NOMS_TYPES[z.kind]} ${z.nom}`).join(', ') : ''));
  }

  // ---------- Démarrage ----------
  async function init() {
    // Carte, icônes et données : fichiers locaux de tracker/donnees/ (usage personnel). Aucun appel réseau.
    couches = window.GATEWAY_COUCHES;
    if (!couches) throw new Error('données de carte absentes (tracker/donnees). Lance outils\\telecharger-sources.ps1 puis outils\\generer-donnees.ps1.');
    preparerZones();
    $('espece').append(...[''].concat(ESPECES).map(e => el('option', { value: e, textContent: e || '— choisir —' })));
    $('espece').value = vie.espece || '';
    afficherRegime();
    $('espece').onchange = () => choisirEspece($('espece').value);

    $('btnCapture').onclick = () => (flux ? arreter() : demarrer());
    const recommencer = () => { IsleRooms.nouvelleTrace(); vie = nouvelleVie(); sauver(); $('banniereVie').hidden = true; precedent = null; tamponCroissance.length = 0; majCarte(false); rendrePosition(); rendreCroissance(); };
    $('btnResetPrime').onclick = () => {
      for (const [id, e] of Object.entries(vie.conditions)) if (e.manuel) delete vie.conditions[id];
      sauver(); rendreConditions();
    };
    $('btnVie').onclick = () => { if (confirm('Commencer une nouvelle vie ? Le trajet, les zones et les conditions seront remis à zéro.')) recommencer(); };
    $('btnVieOui').onclick = recommencer;
    $('btnVieNon').onclick = () => { $('banniereVie').hidden = true; baisseDepuis = 0; vie.croissance = null; };
    $('btnRecal').onclick = recalibrer;
    $('btnReinit').onclick = async () => {
      gabarits = null; statutsConnus = null;
      stock.ecrire('gabarits', null); stock.ecrire('statuts', null);
      await apprendreReference(); rendreStatutsAppris();
      alerte('Gabarits et statuts d’origine restaurés.', 'info');
    };
    $('pic').value = reglages.pic;
    $('pic').onchange = () => { const v = Number($('pic').value); if (v > 75 && v < 100) { reglages.pic = v; sauver(); rendreCroissance(); } };
    $('suivre').checked = reglages.suivre;
    $('suivre').onchange = () => { reglages.suivre = $('suivre').checked; sauver(); if (reglages.suivre) majCarte(true); };
    $('btnCentrer').onclick = () => { if (carte.joueur) carte.centrerSur(carte.joueur); else carte.cadrer(); };
    $('btnPlacer').onclick = () => { const c = lireCoordonnees($('saisieCoords').value); if (c) { placerManuel(c, $('saisieCoords').value); $('saisieCoords').value = ''; } else alerte('Format attendu : -15,103.278, 90,013.869, 31,482.91', 'info'); };
    $('saisieCoords').onkeydown = e => { if (e.key === 'Enter') $('btnPlacer').click(); };
    // Ctrl+V n'importe où dans la page (hors champ de saisie) place directement la position copiée en jeu.
    document.addEventListener('paste', e => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.id !== 'saisieCoords') return;
      const texte = e.clipboardData.getData('text'), c = lireCoordonnees(texte);
      if (!c) return;
      e.preventDefault();
      placerManuel(c, texte);
      if (t.id === 'saisieCoords') t.value = '';
    });
    $('btnExport').onclick = () => {
      const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ vie }, null, 1)], { type: 'application/json' })),
        download: `isleplus-vie-${new Date(vie.debut).toISOString().slice(0, 10)}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };

    try { await apprendreReference(); } catch (e) { alerte('Données de référence absentes : lance outils\\generer-donnees.ps1, puis réapprends dans Réglages.', 'attention'); gabarits = gabarits || []; statutsConnus = statutsConnus || []; }
    rendreStatutsAppris();

    const img = await charger('donnees/GatewayMap.webp');
    const cles = new Set(couches.resources.map(r => r.iconKey).concat(couches.icons.map(i => i.key)));
    const icones = new Map();
    await Promise.all([...cles].map(k => charger(`donnees/icones/${k}.png`).then(i => icones.set(k, i), () => {})));
    carte = new CarteGateway($('carte'), img, couches, icones);
    carte.onDeplacementManuel = () => { if (reglages.suivre) { reglages.suivre = false; $('suivre').checked = false; sauver(); } };
    carte.onClic = panneauClic;
    rendreCalques();
    IsleRooms.init({ carte, versNorm });
    majCarte(true);
    rendrePosition(); rendreCroissance(); rendreInconnus();
    setInterval(rendrePosition, 1000);
    $('chargement').hidden = true;

    // Accès pour le banc de test
    window.IslePlus = { carte: () => carte, traiterAnalyse, lireCoordonnees, placerManuel, classerTexte, nomConnu, nomDepuisTexte, fautes, rapprocher, filtrerSurAliments,
      distanceBord, zones: () => zones, versNorm, zonesEn, evaluer, proposerCroissance,
      get vie() { return vie; }, get gabarits() { return gabarits; }, get gabaritsLettres() { return gabaritsLettres; },
      get statutsConnus() { return statutsConnus; }, get inconnus() { return inconnus; }, carte: () => carte };
  }

  init().catch(e => { $('chargement').textContent = 'Erreur au chargement : ' + e.message; });
})();
