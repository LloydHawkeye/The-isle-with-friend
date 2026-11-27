/* Isle with friends : tracker compagnon pour The Isle Evrima (Gateway).
 * Assemble les modules : position, croissance, lecture du TAB, panneau et carte.
 * Voir aussi : outils.js, zones.js, prime.js, statuts.js, capture.js, calques.js, carte.js, ocr.js, rooms.js. */
(function () {
  'use strict';
  const { $, el, fmt, pct, stock, session, alerte } = IsleOutils;
  const { CONV, versNorm, depuisNorm, NOMS_TYPES } = IsleZones;
  const { LIMITE_PRIME } = IslePrime;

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
  const VITESSE_MAX = 3500;   // unités du jeu par seconde (~126 km/h), au-delà une lecture est suspecte

  // ---------- État ----------
  // La vie et les réglages ne durent que le temps de l'onglet : on refait souvent des dinos, chaque lancement repart de zéro.
  // (Les anciennes versions les gardaient d'une session à l'autre : on efface ces restes.)
  stock.effacer('vie'); stock.effacer('reglages');
  // Boussole tirée au hasard à chaque nouvel onglet (gardée si on recharge la page, modifiable dans les Réglages).
  const reglages = Object.assign({ espece: '', suivre: true, pic: 87, boussole: IsleBoussole.MODELES[Math.floor(Math.random() * IsleBoussole.MODELES.length)], calques: null, filtres: {},
    nutriments: { alpha: true, beta: true, gamma: true } }, session.lire('reglages', {}));
  const nouvelleVie = () => ({ debut: Date.now(), espece: reglages.espece, zones: {}, conditions: {}, trace: [], croissance: null, derniere: null });
  let vie = session.lire('vie', null) || nouvelleVie();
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
  // Onglet STATUS REPORT montré à la main (Réglages) quand la détection automatique échouait : gardé dans ce navigateur.
  IsleOCR.reglerOngletAppris(stock.lire('ongletAppris', null));
  let gabaritsLettres = [];   // appris à chaque démarrage sur le texte de la capture de référence
  let sauvegardeEnAttente = null;
  function sauver() {
    clearTimeout(sauvegardeEnAttente);
    sauvegardeEnAttente = setTimeout(() => { session.ecrire('vie', vie); session.ecrire('reglages', reglages); }, 500);
  }

  // Détection automatique d'une condition (statut lu dans le TAB) : sauvegardée si elle change quelque chose.
  function marquer(id, etat, auto) {
    const change = IslePrime.marquer(vie, id, etat, auto);
    if (change) sauver();
    return change;
  }
  function rendreConditions() { IslePrime.rendre(vie); }

  const statuts = IsleStatuts.creer({ stock, vie: () => vie, marquer, alerte, surChangement: rendreConditions });
  const capture = IsleCapture.creer((ctx, w, h) => traiterAnalyse(IsleOCR.analyser(ctx, w, h, gabarits), ctx));

  let couches, zones, carte, calques;
  const zonesEn = p => IsleZones.zonesEn(zones, p);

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
      if (IsleZones.distanceBord(p, z) < IsleZones.margeZone(z)) { auBord.push(z); continue; }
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
  // que si 3 lectures de suite concordent. Une baisse est ignorée : c'était presque toujours une fausse lecture
  // (l'ancien bandeau « nettoyer la map ? » se trompait). Pour un nouveau dino, bouton « Nettoyer map ».
  const tamponCroissance = [];
  function proposerCroissance(v) {
    if (v == null) return;
    tamponCroissance.push(v);
    if (tamponCroissance.length > 3) tamponCroissance.shift();
    if (tamponCroissance.length < 3 || Math.max(...tamponCroissance) - Math.min(...tamponCroissance) > 0.004) return;
    const m = tamponCroissance[2];
    if (vie.croissance != null && m < vie.croissance) return; // la croissance ne redescend pas : lecture fausse ou imprécise
    if (vie.croissance != null && vie.croissance < LIMITE_PRIME && m >= LIMITE_PRIME) {
      alerte('75 % atteint : les conditions Prime sont verrouillées. Teste le 4e slot de mutation.', 'attention');
    }
    vie.croissance = m;
    rendreCroissance();
    suivreRegime();
  }

  // ---------- Analyse d'une image ----------
  // Une lecture nette (écart < 0,075) est prise telle quelle. Une lecture un peu moins nette (jusqu'à 0,10, pluie ou fond clair
  // derrière le TAB) n'est acceptée que si elle reste plausible par rapport à la dernière position connue.
  function lectureAcceptee(l, champ) {
    if (!l) return null;
    const d = vie.derniere;
    const dt = d ? Math.min(120, Math.max(1, (Date.now() - d.t) / 1000)) : 0;
    const proche = v => d && Math.abs(v - d[champ]) <= VITESSE_MAX * dt + 500;
    // Signe « - » perdu (ou en trop) : l'opposé de la lecture tombe pile sur la dernière position, pas la lecture elle-même.
    const signe = v => (d && !proche(v) && proche(-v)) ? -v : v;
    if (l.ok) return signe(l.valeur);
    if (!l.plausible || !d) return null;
    const v = signe(l.valeurPlausible);
    return proche(v) ? v : null;
  }

  // Les chiffres de référence viennent d'une autre capture : sur ton écran, un chiffre peut ressembler un peu moins (ex. le « 4 »).
  // Quand une coordonnée est acceptée mais lue moins nettement, on apprend ses chiffres sur ton écran (au plus toutes les 10 s),
  // pour que les lectures suivantes redeviennent nettes. Seulement si le texte lu est déjà au bon format, sans réparation.
  let dernierApprentissage = 0;
  function apprendreDeLEcran(r, acceptees) {
    if (!gabarits || !derniereLecture || Date.now() - dernierApprentissage < 10000) return;
    let appris = 0;
    for (const k of ['lat', 'long']) {
      const l = r[k], img = derniereLecture.images[k];
      if (!l || !img || l.pire < 0.04 || !/^-?\d{1,3}(,\d{3})*(\.\d{1,3})?$/.test(l.texte)) continue;
      if (Math.abs(parseFloat(l.texte.replace(/,/g, '')) - acceptees[k]) > 0.001) continue;   // signe corrigé : on n'apprend pas
      const a = IsleOCR.apprendre(img, l.texte);
      if (a.ok) { gabarits = gabarits.concat(a.gabarits); appris++; }
    }
    if (!appris) return;
    dernierApprentissage = Date.now();
    if (gabarits.length > 400) gabarits = gabarits.slice(0, 32).concat(gabarits.slice(-368));
    stock.ecrire('gabarits', gabarits);
  }

  function traiterAnalyse(r, ctx) {
    const lat = r.tab ? lectureAcceptee(r.lat, 'lat') : null, long = r.tab ? lectureAcceptee(r.long, 'long') : null;
    // TAB « confirmé » = au moins une coordonnée lue pour de bon. Un cadre cyan du jeu, ou une scène claire, peut ressembler
    // à l'onglet : sans cette confirmation, on lisait des « statuts » dans le décor (herbe, pluie…).
    const confirme = lat != null || long != null;
    $('etatTab').textContent = confirme ? 'TAB ouvert : lecture' : 'En attente du TAB';
    $('etatTab').className = 'pastille ' + (confirme ? 'ok' : 'attente');
    $('etatTab').title = confirme ? '' : 'TAB ouvert mais pas reconnu ? Clique ici pour montrer l’onglet au tracker.';
    imageRecue = true;
    $('perf').textContent = `${r.ms.toFixed(0)} ms`;
    rendreDiagnostic(r, ctx);
    rendreApercuTab(r, ctx);
    if (!r.tab) return;
    // Images des valeurs gardées quelques secondes : si l'utilisateur colle sa position, on apprend ses chiffres.
    if (r.zones) derniereLecture = { t: Date.now(), images: Object.fromEntries(['lat', 'long', 'alt'].filter(k => r.zones[k]).map(k => [k, IsleOCR.extraireRect(ctx, r.zones[k])])) };
    if (lat != null && long != null) {
      apprendreDeLEcran(r, { lat, long });
      proposerPosition({ lat, long, alt: r.alt && r.alt.ok ? r.alt.valeur : null, t: Date.now() });
    }
    if (!confirme) return;   // pas de TAB lisible : ni croissance ni statuts
    proposerCroissance(r.croissance);
    // Statuts seulement si le Status Report est vraiment affiché (bloc « Asset Location » trouvé).
    if (!r.zones || !(r.zones.lat || r.zones.long)) return;
    statuts.traiter(r.statuts || [], ctx, r.ancre, gabaritsLettres);
  }

  // ---------- Régime ----------
  // Ce que mange chaque espèce : js/regimes.js (evrimaquickguide.com).
  const REGIMES = window.IsleRegimes.ESPECES;
  const NOMS_REGIMES = { carnivore: 'Carnivore', herbivore: 'Herbivore', omnivore: 'Omnivore', piscivore: 'Piscivore' };

  // Régime et aliments viennent de l'espèce choisie dans la liste ; si l'espèce a des relevés à plusieurs croissances,
  // on prend celui le plus proche de la croissance lue (IsleRegimes.regime).
  const regimeActuel = () => window.IsleRegimes.regime(vie.espece, vie.croissance);
  function afficherRegime() {
    const r = regimeActuel(), plusieurs = r && REGIMES[vie.espece].autresReleves;
    $('regimeLu').textContent = r
      ? `${vie.espece} : ${NOMS_REGIMES[r.regime] || r.regime} · ${r.aliments.length} aliments${plusieurs ? ` (liste relevée à ${pct(r.croissance)})` : ''}`
      : 'Régime : choisis ton espèce dans la liste.';
  }

  // Appelé quand la croissance change : si un autre relevé devient le plus proche, la carte est refiltrée.
  let releveAffiche = null;
  function suivreRegime() {
    const r = regimeActuel();
    if (r === releveAffiche) return;
    releveAffiche = r;
    afficherRegime();
    rendreNutriments();
    if (calques && r) {
      calques.filtrerSurAliments(alimentsActifs(), true);
      alerte(`Régime de ton ${vie.espece} : liste relevée à ${pct(r.croissance)} (la plus proche de ta croissance). Carte refiltrée.`, 'info');
    }
  }

  function choisirEspece(esp) {
    vie.espece = reglages.espece = esp;
    $('espece').value = esp;
    sauver();
    rendreConditions();
    afficherRegime();
    rendreNutriments();
    releveAffiche = regimeActuel();
    if (calques && REGIMES[esp]) calques.filtrerSurAliments(alimentsActifs());
  }

  // ---------- Filtre α β γ (bas gauche de la carte) ----------
  // Chaque aliment de l'espèce remplit un nutriment : on n'affiche sur la carte que ceux des nutriments allumés.
  const NUTRIMENTS = window.IsleRegimes.NUTRIMENTS;
  const alimentsActifs = () => NUTRIMENTS.filter(n => reglages.nutriments[n.cle]).flatMap(n => regimeActuel()[n.cle]);
  function rendreNutriments() {
    const r = regimeActuel(), boite = $('nutriments');
    boite.hidden = !r;
    if (!r) return;
    boite.replaceChildren(...NUTRIMENTS.map(n => {
      const allume = reglages.nutriments[n.cle];
      // Certains aliments n'ont aucun emplacement sur la carte (proies jouées par des joueurs, Brazilnuts, Clam…) : on le dit.
      const liste = r[n.cle], { ALIMENTS } = window.IsleRegimes;
      const surCarte = liste.filter(a => ALIMENTS[a] && ALIMENTS[a].cle), ailleurs = liste.filter(a => !surCarte.includes(a));
      const b = el('button', { className: allume ? '' : 'eteint', title: [`${n.nom} (${n.lettre})`,
        `Sur la carte : ${surCarte.join(', ') || 'aucun'}`,
        ...(ailleurs.length ? [`Pas sur la carte : ${ailleurs.join(', ')}`] : []),
        `Clic : ${allume ? 'masquer' : 'afficher'} sur la carte.`].join('\n') },
        el('b', { textContent: n.lettre }), n.nom, el('span', { className: 'compte', textContent: `${surCarte.length}/${liste.length}` }));
      b.style.setProperty('--n', n.couleur);
      b.onclick = () => {
        reglages.nutriments[n.cle] = !allume;
        sauver();
        rendreNutriments();
        calques.filtrerSurAliments(alimentsActifs(), true);
      };
      return b;
    }));
  }

  // ---------- Dépannage : montrer l'onglet STATUS REPORT au tracker ----------
  // Si le TAB ouvert n'est pas reconnu (couleur d'interface inhabituelle, filtre, autre langue), on clique sur l'onglet dans
  // l'aperçu de la fenêtre partagée : le tracker apprend sa couleur et la largeur de son texte (IsleOCR.apprendreOnglet).
  // L'onglet appris est gardé dans ce navigateur ; il ne sert que si la détection automatique ne trouve rien.
  const CADRE_APERCU = { l: 0.5, h: 0.3 };   // partie de l'image montrée : moitié gauche, 30 % du haut (là où est l'onglet)
  let dernierApercu = 0, imageRecue = false;   // imageRecue : au moins une image du jeu analysée (fenêtre partagée)
  function rendreApercuTab(r, ctx) {
    if (!$('calibTab').open || Date.now() - dernierApercu < 300) return;
    dernierApercu = Date.now();
    const cv = $('apercuTab'), sw = Math.round(ctx.canvas.width * CADRE_APERCU.l), sh = Math.round(ctx.canvas.height * CADRE_APERCU.h);
    if (cv.width !== sw || cv.height !== sh) { cv.width = sw; cv.height = sh; }
    const g = cv.getContext('2d');
    g.drawImage(ctx.canvas, 0, 0, sw, sh, 0, 0, sw, sh);
    if (r.ancre) {
      const b = r.ancre.boite;
      g.strokeStyle = '#7be07b'; g.lineWidth = Math.max(3, sw / 250); g.strokeRect(b.x, b.y, b.w, b.h);
    }
    $('calibEtat').textContent = r.ancre ? 'Onglet reconnu : cadre vert dans l’image.' : 'Onglet non reconnu : clique dessus dans l’image (TAB ouvert).';
  }
  function rendreOngletAppris() {
    const o = IsleOCR.ongletAppris;
    $('calibAppris').textContent = o ? `Onglet appris : couleur ${o.couleur.join(', ')}, texte sur ${Math.round(o.texte * 100)} % de sa largeur.` : 'Aucun onglet appris : détection automatique seule.';
    $('btnOublierOnglet').hidden = !o;
  }
  function apprendreOngletMontre(e) {
    if (!imageRecue) { $('calibMessage').textContent = 'Partage d’abord la fenêtre du jeu (bouton en haut), TAB ouvert.'; return; }
    const cv = $('apercuTab'), x = e.offsetX * cv.width / cv.clientWidth, y = e.offsetY * cv.height / cv.clientHeight;
    const w = capture.toile.width, h = capture.toile.height, res = IsleOCR.apprendreOnglet(capture.ctx, w, h, x, y);
    if (!res.ok) { $('calibMessage').textContent = `Pas appris : ${res.message}. Clique au milieu de l’onglet STATUS REPORT, TAB ouvert.`; return; }
    const avant = IsleOCR.ongletAppris;
    IsleOCR.reglerOngletAppris(res.onglet);
    const r = IsleOCR.analyser(capture.ctx, w, h, gabarits);
    if (!r.tab) {
      IsleOCR.reglerOngletAppris(avant);
      $('calibMessage').textContent = 'Pas appris : l’onglet montré n’est pas retrouvé ensuite. Envoie une capture du TAB pour que je regarde.';
      return;
    }
    stock.ecrire('ongletAppris', res.onglet);
    rendreOngletAppris();
    const lu = r.lat && r.lat.ok && r.long && r.long.ok;
    $('calibMessage').textContent = 'Onglet appris : il est maintenant reconnu.' + (lu ? ' Position lue.'
      : ' Mais la position n’est pas encore lue : textes de l’interface trop peu contrastés ? Essaie une couleur d’interface plus claire, ou « Réapprendre les chiffres ».');
    dernierApercu = 0;
    traiterAnalyse(r, capture.ctx);
  }
  // Pastille « En attente du TAB » : ouvre ce dépannage (et le bloc Réglages s'il est replié).
  function ouvrirDepannageTab() {
    if (!$('etatTab').classList.contains('attente')) return;
    const bloc = $('calibTab').closest('section');
    if (bloc.classList.contains('replie')) bloc.querySelector('h2').click();
    $('calibTab').open = true;
    $('calibTab').scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  let dernierDiag = 0;
  function rendreDiagnostic(r, ctx) {
    if (!$('diag').open || Date.now() - dernierDiag < 500) return;
    dernierDiag = Date.now();
    const a = r.ancre, appris = IsleOCR.ongletAppris;
    $('debug').textContent = `image reçue : ${r.taille[0]}×${r.taille[1]}\n`
      + (a ? `onglet STATUS REPORT trouvé en ${a.boite.x},${a.boite.y} (échelle ${a.s.toFixed(3)}, couleur ${a.couleur})\n` : 'onglet STATUS REPORT introuvable (TAB fermé ou autre onglet ?)\n')
      + (appris ? `onglet appris : couleur ${appris.couleur}, texte ${Math.round(appris.texte * 100)} %\n` : '')
      + ['lat', 'long', 'alt'].map(k => `${k} : ${r[k] ? r[k].texte : '∅'} ${r[k] && r[k].ok ? '✓' : r[k] && r[k].plausible ? '≈ (moins nette : gardée si proche de ta dernière position)' : '✗'}${r[k] ? ` (écart ${r[k].pire.toFixed(3)})` : ''}`).join('\n')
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

  // ---------- Apprentissage (gabarits des chiffres et statuts de référence) ----------
  function charger(src) {
    return new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error(src)); i.src = src; });
  }
  const attendre = ms => new Promise(ok => setTimeout(ok, ms));

  // ---------- Carte : aperçu léger d'abord, carte complète ensuite ----------
  // La carte complète (6,7 Mo) part de chez l'hôte vers chaque ami : avec une petite connexion, elle met une minute ou plus,
  // et la page restait sur « Chargement de la carte… » sans rien dire. L'aperçu (1950 px, ~0,5 Mo, généré par
  // outils\generer-donnees.ps1) s'affiche en quelques secondes ; la carte complète le remplace dès qu'elle est arrivée.
  // largeur / hauteur : taille de la carte complète, pour étirer l'aperçu (corrigée toute seule si l'image change).
  const CARTE = { complete: 'donnees/GatewayMap.webp', apercu: 'donnees/GatewayMap-apercu.webp', largeur: 7800, hauteur: 7817 };
  const enMo = o => (o / 1e6).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // Télécharge une image en suivant la progression (surProgression(reçus, total)).
  // decoder : attendre aussi que l'image soit décodée (vérifie qu'elle n'est pas trop lourde pour ce navigateur). Le navigateur
  // ne décode qu'une page affichée : dans un onglet en arrière-plan, cette attente dure jusqu'au retour sur l'onglet. On ne
  // l'utilise donc que pour la carte complète, chargée en arrière-plan sans rien bloquer.
  // En file:// (double-clic sur index.html), fetch n'est pas permis : chargement direct de l'image.
  async function telechargerImage(src, surProgression, decoder) {
    if (location.protocol === 'file:') return charger(src);
    let blob;
    try {
      const r = await fetch(src);
      if (!r.ok) { const err = new Error(`erreur ${r.status} chez l’hôte`); err.http = r.status; throw err; }
      const total = Number(r.headers.get('Content-Length')) || 0;
      if (r.body && r.body.getReader) {
        const lecteur = r.body.getReader(), morceaux = [];
        let recus = 0;
        for (;;) {
          const { done, value } = await lecteur.read();
          if (done) break;
          morceaux.push(value);
          recus += value.length;
          surProgression(recus, total);
        }
        if (total && recus < total) throw new Error('incomplet');
        blob = new Blob(morceaux, { type: 'image/webp' });
      } else blob = await r.blob();
    } catch (e) {
      throw e.http ? e : new Error('connexion coupée');
    }
    try {
      const img = await charger(URL.createObjectURL(blob));   // adresse gardée : le navigateur peut avoir à redécoder l'image
      if (decoder && img.decode) await img.decode();
      return img;
    } catch (e) {
      const err = new Error('image impossible à décoder');
      err.decodage = true;   // reçue en entier mais trop lourde pour ce navigateur : inutile de la retélécharger
      throw err;
    }
  }

  // Aperçu : 3 essais, sinon null (on attend alors la carte complète).
  async function chargerApercu() {
    for (let essai = 1; essai <= 3; essai++) {
      try {
        return await telechargerImage(CARTE.apercu, (recus, total) => {
          $('chargement').textContent = `Chargement de la carte… ${total ? Math.floor(recus * 100 / total) + ' %' : enMo(recus) + ' Mo'}`;
        });
      } catch (e) {
        if (e.http === 404) break;   // pas d'aperçu chez l'hôte (ancienne version) : inutile d'insister
        if (essai < 3) { $('chargement').textContent = `Chargement de la carte… (${e.message}, nouvel essai)`; await attendre(2000 * essai); }
      }
    }
    return null;
  }

  // Carte complète : progression affichée par afficher(texte), nouvel essai si le tunnel de l'hôte coupe le téléchargement.
  async function chargerCarteComplete(afficher, decoder) {
    for (let essai = 1; essai <= 8; essai++) {
      try {
        return await telechargerImage(CARTE.complete, (recus, total) => afficher(total
          ? `Carte détaillée : ${Math.floor(recus * 100 / total)} % (${enMo(recus)} / ${enMo(total)} Mo)`
          : `Carte détaillée : ${enMo(recus)} Mo reçus`), decoder);
      } catch (e) {
        if (e.decodage) throw e;
        const attente = 5 * essai;
        afficher(`Carte détaillée : ${e.message}, nouvel essai dans ${attente} s`);
        await attendre(attente * 1000);
      }
    }
    throw new Error('carte injoignable chez l’hôte (recharge la page pour réessayer)');
  }

  function apprendreDepuis(ctx, w, h, valeurs) {
    const a = IsleOCR.localiser(ctx, w, h);
    if (!a) return { ok: false, message: 'onglet STATUS REPORT introuvable : ouvre le TAB.' };
    const rects = IsleOCR.zonesValeurs(ctx, a);
    if (!rects) return { ok: false, message: 'titre « Asset Location » introuvable.' };
    let g = [];
    for (const k of ['lat', 'long', 'alt']) {
      if (!valeurs[k]) continue;
      if (!rects[k]) return { ok: false, message: `valeur « ${k} » introuvable dans le TAB.` };
      const r = IsleOCR.apprendre(IsleOCR.extraireRect(ctx, rects[k]), valeurs[k]);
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
    statuts.initialiser(an.statuts.map((l, i) => ({ nom: REFERENCE.statuts[i] || 'Statut ' + (i + 1), categorie: 'neutre', f: l.f })));
    // Lettres : statuts, aliments (sans l'icône α/β/γ, d'où le départ décalé) et ligne du profil.
    const a = an.ancre, ecart = IsleStatuts.ecartMots(a), lire = (x, y, w, h) => ctx.getImageData(x, y, w, h);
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
    if (!capture.actif || !capture.toile.width) { alerte('Partage d’abord la fenêtre du jeu, TAB ouvert.', 'info'); return; }
    const c = lireCoordonnees($('calCoords').value);
    if (!c) { alerte('Colle les coordonnées copiées en jeu (Lat, Long, Alt).', 'info'); return; }
    // On réapprend à partir du texte exact collé (mêmes séparateurs que l'affichage du TAB).
    const morceaux = $('calCoords').value.trim().split(/,\s+/);
    const r = apprendreDepuis(capture.ctx, capture.toile.width, capture.toile.height, { lat: morceaux[0], long: morceaux[1], alt: morceaux[2] });
    if (!r.ok) { alerte('Échec : ' + r.message, 'attention'); return; }
    gabarits = r.gabarits;
    stock.ecrire('gabarits', gabarits);
    alerte('Chiffres réappris sur ton écran.', 'succes');
  }

  // ---------- Rendu du panneau et de la carte ----------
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

  function majCarte(deplacement) {
    if (!carte) return;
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

  // Clic sur la carte : coordonnées et zones sous le curseur (rien n'est enregistré).
  function panneauClic(n) {
    const c = depuisNorm(n), ici = zonesEn(n), box = $('clic');
    box.replaceChildren(`Lat ${fmt(Math.round(c.lat))} · Long ${fmt(Math.round(c.long))}` + (ici.length ? ' · ' + ici.map(z => `${NOMS_TYPES[z.kind]} ${z.nom}`).join(', ') : ''));
  }

  // Clic droit près d'un point de mon trajet ou de celui d'un ami : le point (mal lu) est supprimé, pour toute la room.
  function supprimerPoint(x, y) {
    const rayon = 14 * carte.dpr;
    let meilleur = -1, dMin = rayon;
    if (carte.calques.trace) vie.trace.forEach((p, i) => {
      const [ex, ey] = carte.versEcran(versNorm(p.lat, p.long));
      const dist = Math.hypot(ex - x, ey - y);
      if (dist < dMin) { dMin = dist; meilleur = i; }
    });
    const ami = carte.calques.tracesAmis ? IsleRooms.pointAmiProche(x, y, rayon) : null;
    if (ami && ami.dist < dMin) {
      IsleRooms.retirerPointAmi(ami);
      return alerte('Point supprimé du trajet de ton ami.', 'info');
    }
    if (meilleur < 0) return alerte('Clic droit sur un point d’un trajet pour le supprimer.', 'info');
    const p = vie.trace[meilleur];
    retirerDeMonTrajet([p]);
    IsleRooms.retirerPoint(p);
    alerte('Point supprimé du trajet.', 'info');
  }

  // Retire des points de mon trajet (clic droit chez moi, ou chez un ami de la room qui a supprimé un de mes points).
  function retirerDeMonTrajet(liste) {
    const proche = (a, b) => Math.hypot(a.lat - b.lat, a.long - b.long) <= 5;
    const avant = vie.trace.length;
    vie.trace = vie.trace.filter(p => !liste.some(r => proche(p, r)));
    // Si c'était ma position actuelle, je reviens au point précédent du trajet.
    if (vie.derniere && liste.some(r => proche(vie.derniere, r))) {
      const der = vie.trace[vie.trace.length - 1];
      vie.derniere = der ? { ...der } : null;
    } else if (vie.trace.length === avant) return;
    precedent = null;
    sauver();
    majCarte(false);
    rendrePosition();
  }

  // ---------- Démarrage ----------
  async function init() {
    // Carte, icônes et données : fichiers locaux de tracker/donnees/ (usage personnel). Aucun appel réseau.
    couches = window.GATEWAY_COUCHES;
    if (!couches) throw new Error('données de carte absentes (tracker/donnees). Lance outils\\telecharger-sources.ps1 puis outils\\generer-donnees.ps1.');
    // myislemap contient des entrées sans vraie position, rangées pile dans le coin de la carte (1000, 1003) : une Papaya et une
    // Wild Potato. On écarte tout point collé au bord, ce ne sont jamais de vraies ressources.
    const surCarte = p => p.left > 0.005 && p.left < 0.995 && p.top > 0.005 && p.top < 0.995;
    couches.resources = couches.resources.filter(r => surCarte(r.point));
    zones = IsleZones.preparer(couches);
    $('espece').append(...[''].concat(ESPECES).map(e => el('option', { value: e, textContent: e || '— choisir —' })));
    $('espece').value = vie.espece || '';
    afficherRegime();
    rendreNutriments();
    releveAffiche = regimeActuel();   // filtres de la carte déjà sauvés pour ce relevé
    $('espece').onchange = () => choisirEspece($('espece').value);

    // Blocs du panneau pliables : un clic sur le titre replie ou déplie (gardé le temps de l'onglet).
    // Nouvel onglet : le bloc Position est replié (la position se voit sur la carte).
    const plies = new Set(session.lire('plies', ['Position']));
    for (const bloc of document.querySelectorAll('aside > section')) {
      const titre = bloc.querySelector('h2'), cle = titre.firstChild.textContent.trim();
      bloc.classList.toggle('replie', plies.has(cle));
      titre.addEventListener('click', () => {
        if (bloc.classList.toggle('replie')) plies.add(cle); else plies.delete(cle);
        session.ecrire('plies', [...plies]);
      });
    }

    // Un seul écouteur sur la liste des conditions, lu au moment du clic : pas de référence à une ancienne ligne.
    $('conditions').addEventListener('click', e => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      IslePrime.basculer(vie, li.dataset.id);
      sauver(); rendreConditions();
    });
    $('btnCapture').onclick = () => (capture.actif ? capture.arreter() : capture.demarrer());
    const recommencer = () => { vie = nouvelleVie(); IsleRooms.nouvelleTrace(); sauver(); precedent = null; tamponCroissance.length = 0; majCarte(false); rendrePosition(); rendreCroissance(); suivreRegime(); };
    $('btnResetPrime').onclick = () => { IslePrime.annulerCorrections(vie); sauver(); rendreConditions(); };
    $('btnVie').onclick = () => { if (confirm('Nettoyer la map ? Ton trajet, les zones visitées et les conditions Prime seront remis à zéro.')) recommencer(); };
    $('btnRecal').onclick = recalibrer;
    // Dépannage du TAB non reconnu : clic sur l'onglet dans l'aperçu, oubli de l'onglet appris, accès par la pastille.
    $('apercuTab').onclick = apprendreOngletMontre;
    $('btnOublierOnglet').onclick = () => {
      stock.ecrire('ongletAppris', null);
      IsleOCR.reglerOngletAppris(null);
      $('calibMessage').textContent = 'Onglet appris oublié : détection automatique seule.';
      rendreOngletAppris();
    };
    $('etatTab').onclick = ouvrirDepannageTab;
    $('calibTab').addEventListener('toggle', () => {
      if ($('calibTab').open && !imageRecue) $('calibEtat').textContent = 'Partage la fenêtre du jeu (bouton en haut) pour voir l’image ici.';
    });
    rendreOngletAppris();
    $('btnReinit').onclick = async () => {
      gabarits = null;
      stock.ecrire('gabarits', null);
      statuts.oublier();
      await apprendreReference(); statuts.rendreAppris();
      alerte('Gabarits et statuts d’origine restaurés.', 'info');
    };
    $('pic').value = reglages.pic;
    $('pic').onchange = () => { const v = Number($('pic').value); if (v > 75 && v < 100) { reglages.pic = v; sauver(); rendreCroissance(); } };
    // Style disparu (anciennes versions) : retour au style par défaut.
    if (reglages.boussole !== 'aucune' && !IsleBoussole.MODELES.includes(reglages.boussole)) reglages.boussole = IsleBoussole.PAR_DEFAUT;
    $('choixBoussole').value = reglages.boussole;
    IsleBoussole.afficher($('boussole'), reglages.boussole);
    $('choixBoussole').onchange = () => { reglages.boussole = $('choixBoussole').value; sauver(); IsleBoussole.afficher($('boussole'), reglages.boussole); };
    // « Suivre » (moi) et le suivi d'un ami (clic sur son pseudo dans la room) s'excluent.
    const reglerSuivre = actif => { reglages.suivre = actif; $('suivre').checked = actif; sauver(); if (actif) majCarte(true); };
    $('suivre').checked = reglages.suivre;
    $('suivre').onchange = () => { reglerSuivre($('suivre').checked); if (reglages.suivre) IsleRooms.arreterSuivi(); };
    $('btnCentrer').onclick = () => { IsleRooms.arreterSuivi(); if (carte.joueur) carte.centrerSur(carte.joueur); else carte.cadrer(); };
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

    // L'aperçu de la carte se télécharge pendant l'apprentissage des chiffres (calcul local).
    const apercu = chargerApercu();
    try { await apprendreReference(); } catch (e) { alerte('Données de référence absentes : lance outils\\generer-donnees.ps1, puis réapprends dans Réglages.', 'attention'); gabarits = gabarits || []; statuts.secours(); }
    statuts.rendreAppris();

    // Pas d'aperçu (absent chez l'hôte, ou 3 échecs) : on attend directement la carte complète, progression à l'écran.
    let img = await apercu;
    const complete = !img;
    if (complete) img = await chargerCarteComplete(t => { $('chargement').textContent = t; }, false);
    const cles = new Set(couches.resources.map(r => r.iconKey).concat(couches.icons.map(i => i.key)));
    const icones = new Map();
    // Icônes prises dans donnees/icones.js (un seul fichier) ; le .png séparé ne sert qu'en secours.
    const sourceIcone = k => (window.GATEWAY_ICONES || {})[k] || `donnees/icones/${k}.png`;
    await Promise.all([...cles].map(k => charger(sourceIcone(k)).then(i => icones.set(k, i), () => {})));
    carte = new CarteGateway($('carte'), img, couches, icones, CARTE);
    if (complete) carte.changerImage(img);   // corrige la taille si la carte complète n'a pas celle de CARTE
    else {
      // Carte complète en arrière-plan, après l'aperçu (sinon les deux se partagent la connexion de l'hôte).
      const etat = $('etatCarte');
      etat.textContent = 'Carte détaillée : chargement…';
      etat.hidden = false;
      chargerCarteComplete(t => { etat.textContent = t; }, true).then(i => { carte.changerImage(i); etat.hidden = true; },
        e => { etat.textContent = e.decodage ? 'Carte détaillée trop lourde pour ce navigateur : carte allégée gardée.' : 'Carte détaillée injoignable : carte allégée gardée (recharge la page pour réessayer).'; });
    }
    carte.onDeplacementManuel = () => { if (reglages.suivre) reglerSuivre(false); IsleRooms.arreterSuivi(); };
    carte.onClic = panneauClic;
    carte.onClicDroit = supprimerPoint;
    calques = IsleCalques.creer({ carte, couches, reglages, sauver });
    calques.rendre();
    IsleRooms.init({ carte, versNorm, suivreMoi: reglerSuivre, retirerDeMonTrajet, vieId: () => vie.debut });
    majCarte(true);
    rendrePosition(); rendreCroissance(); statuts.rendreInconnus();
    setInterval(rendrePosition, 1000);
    $('chargement').hidden = true;

    // Accès pour le banc de test
    window.IslePlus = { carte: () => carte, capture, traiterAnalyse, lireCoordonnees, placerManuel, proposerPosition, proposerCroissance,
      classerTexte: IsleStatuts.classerTexte, nomConnu: IsleStatuts.nomConnu, nomDepuisTexte: IsleStatuts.nomDepuisTexte, fautes: IsleStatuts.fautes,
      filtrerSurAliments: noms => calques.filtrerSurAliments(noms), distanceBord: IsleZones.distanceBord, zones: () => zones, versNorm, zonesEn,
      evaluer: () => IslePrime.evaluer(vie),
      get vie() { return vie; }, get gabarits() { return gabarits; }, get gabaritsLettres() { return gabaritsLettres; },
      get statutsConnus() { return statuts.connus; }, get inconnus() { return statuts.inconnus; } };
  }

  init().catch(e => { $('chargement').textContent = 'Erreur au chargement : ' + e.message; });
})();
