/* Rooms privées : partage de position et de trajet entre amis (serveur : outils/serveur-rooms.py).
 * Le code de la room est le secret d'accès. Seuls la position, le trajet récent, le pseudo et la couleur sont envoyés. */
(function (global) {
  'use strict';

  const COULEURS = ['#ff7ad9', '#ffd54a', '#7be07b', '#ff9a4d', '#b26bff', '#ff6b6b', '#ffffff', '#c0ff3e'];
  // Couleurs de remplacement : chez moi, un ami dont la couleur est trop proche de la mienne (ou d'un autre ami)
  // est affiché dans l'une d'elles. Sa vraie couleur ne change pas (chez lui comme chez les autres).
  const REMPLACEMENTS = COULEURS.concat(['#5fe3ff', '#4da3ff', '#3fe0c5', '#ff3d8b', '#ffb347', '#9bff9b']);
  const ecart = (a, b) => Math.hypot(...[1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
  const TROP_PROCHE = 60;   // seulement les couleurs presque identiques : les tirets distinguent déjà mon trajet
  const VIEUX_MS = 120000;       // au-delà : membre affiché en pâle (il reste sur la carte, à sa dernière position connue ; jamais pâle pendant qu'on le suit)
  const INTERVALLE_ENVOI = 1000;
  const { $, el, stock, session } = IsleOutils;
  const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
  const fmt = v => Math.round(v).toLocaleString('en-US');

  // Pseudo et couleur : gardés d'une session à l'autre. Identité et room en cours : le temps de l'onglet seulement
  // (les rooms disparaissent quand le serveur s'arrête, inutile de s'en souvenir plus longtemps).
  // Identité (id + jeton), pseudo et couleur : gardés pour ce navigateur. Plusieurs onglets ou une reconnexion
  // restent ainsi un seul membre (une identité par onglet créait des doublons dans la liste).
  const garde = stock.lire('room', null) || {}, onglet = session.lire('room', null) || {};
  const profil = {
    id: garde.id && garde.token ? garde.id : hex(8), token: garde.id && garde.token ? garde.token : hex(16),
    nom: garde.nom || '', couleur: garde.couleur || COULEURS[Math.floor(Math.random() * COULEURS.length)],
    code: onglet.code || null, partage: onglet.partage !== false,
  };
  // Ancienne version : l'identité était propre à l'onglet. Elle est retirée de la room pour ne pas laisser de doublon.
  const ancienneIdentite = onglet.id && onglet.token && onglet.id !== profil.id && onglet.code ? { id: onglet.id, token: onglet.token } : null;
  const membres = new Map();   // id -> { nom, couleur, lat, long, alt, manuel, n, g, recu }
  const traces = new Map();    // id -> { g, fin, pts: [[lat, long]…], enCours } : trajet des amis, téléchargé par morceaux
  const MAX_TRACE_AMI = 1500;
  let urlPublique = null;      // adresse du tunnel, donnée par le serveur : le lien d'invitation l'utilise même depuis localhost
  let suivi = null, dernierCentre = '';   // ami suivi par la carte (id) et dernière position sur laquelle on a centré
  let ctx = null, controleur = null, connecte = false, boucle = 0, derniere = null, dernierEnvoi = 0;

  const normaliser = c => String(c || '').replace(/[\s-]/g, '').toUpperCase();
  const formater = c => c.slice(0, 4) + '-' + c.slice(4);
  const sauver = () => {
    stock.ecrire('room', { id: profil.id, token: profil.token, nom: profil.nom, couleur: profil.couleur });
    session.ecrire('room', { code: profil.code, partage: profil.partage });
  };

  function message(texte, erreur) {
    $('roomMessage').textContent = texte || '';
    $('roomMessage').style.color = erreur ? 'var(--rouge)' : '';
  }

  async function api(chemin, corps) {
    try {
      const r = await fetch('/api/rooms' + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps || {}) });
      let donnees = {};
      try { donnees = await r.json(); } catch (e) { /* corps vide */ }
      return { ok: r.ok, statut: r.status, donnees };
    } catch (e) {
      return { ok: false, statut: 0, donnees: { erreur: 'Serveur de rooms injoignable.' } };
    }
  }
  const identite = () => ({ id: profil.id, token: profil.token });

  // ---------- Connexion ----------
  async function entrer(code) {
    code = normaliser(code);
    const nom = $('roomNom').value.trim();
    if (!nom) { message('Choisis un pseudo.', true); return false; }
    profil.nom = nom; profil.couleur = $('roomCouleur').value;
    const r = await api(`/${code}/membre`, { ...identite(), nom: profil.nom, couleur: profil.couleur });
    if (!r.ok) {
      message(r.statut === 404 ? 'Room introuvable : vérifie le code (ou le serveur a redémarré).' : (r.donnees.erreur || 'Échec.'), true);
      return false;
    }
    profil.code = code;
    sauver();
    message('');
    connecter();
    if (derniere) envoyer(derniere, true);
    return true;
  }

  async function creer() {
    if (!$('roomNom').value.trim()) { message('Choisis un pseudo.', true); return; }
    const r = await api('', {});
    if (!r.ok) { message(r.donnees.erreur || 'Création impossible.', true); return; }
    await entrer(r.donnees.code);
  }

  async function quitter() {
    if (profil.code) await api(`/${profil.code}/quitter`, identite());
    deconnecter();
    profil.code = null;
    sauver();
    rendre();
  }

  // Longue interrogation : le serveur répond dès que la room change (ou après 20 s sans changement).
  // Pas de flux continu : ça passe derrière les tunnels qui ne gèrent pas les Server-Sent Events.
  function connecter() {
    deconnecter();
    suivre(boucle);
    rendre();
  }

  const attendre = ms => new Promise(ok => setTimeout(ok, ms));
  async function suivre(num) {
    let version = -1, echecs = 0;
    while (num === boucle && profil.code) {
      controleur = new AbortController();
      try {
        const r = await fetch(`/api/rooms/${profil.code}/etat?depuis=${version}&id=${profil.id}`, { signal: controleur.signal, cache: 'no-store' });
        if (num !== boucle) return;
        if (r.status === 404) { deconnecter(); profil.code = null; sauver(); rendre(); message('La room n’existe plus (serveur redémarré ?).', true); return; }
        if (!r.ok) throw new Error(String(r.status));
        const d = await r.json();
        if (num !== boucle) return;
        version = d.version; echecs = 0; connecte = true;
        membres.clear();
        for (const m of d.membres) ajouter(m);
        synchroniserTraces();
        // Retiré par le serveur (longue absence) : on se réinscrit avec la dernière position.
        if (!membres.has(profil.id)) {
          await api(`/${profil.code}/membre`, { ...identite(), nom: profil.nom, couleur: profil.couleur });
          if (derniere) envoyer(derniere, true);
        }
        message('');
        rendre();
      } catch (e) {
        if (num !== boucle) return;
        connecte = false;
        message('Connexion perdue, nouvelle tentative…', true);
        rendre();
        await attendre(Math.min(10000, 1000 * ++echecs));
      }
    }
  }

  function deconnecter() {
    boucle++;
    connecte = false;
    if (controleur) { controleur.abort(); controleur = null; }
    membres.clear();
    traces.clear();
  }

  function ajouter(m) {
    if (!m || typeof m.id !== 'string') return;
    membres.set(m.id, { ...m, recu: Date.now() - (m.age || 0) });
  }

  // ---------- Trajets des amis ----------
  // Le serveur annonce pour chaque membre le nombre de points (n) et une génération (g, change quand le trajet est vidé) :
  // on ne télécharge que les points qui manquent.
  function synchroniserTraces() {
    for (const id of [...traces.keys()]) if (!membres.has(id)) traces.delete(id);
    for (const [id, m] of membres) if (id !== profil.id && typeof m.n === 'number') chargerTrace(id, m);
  }

  async function chargerTrace(id, m) {
    let t = traces.get(id);
    if (!t || t.g !== m.g) { t = { g: m.g, fin: 0, pts: [], enCours: false }; traces.set(id, t); }
    if (t.fin === m.n || t.enCours) return;
    t.enCours = true;
    try {
      const r = await fetch(`/api/rooms/${profil.code}/trace?membre=${id}&apres=${t.fin}`, { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        if (d.g !== t.g || traces.get(id) !== t) traces.delete(id);   // trajet vidé entre-temps : on repart de zéro au prochain état
        else {
          t.pts = (d.debut > t.fin ? [] : t.pts).concat(d.points).slice(-MAX_TRACE_AMI);
          t.fin = d.debut + d.points.length;
          majCarte();
          const dernier = membres.get(id);
          if (d.points.length && dernier && dernier.g === t.g && t.fin < dernier.n) { t.enCours = false; return chargerTrace(id, dernier); }   // des points sont arrivés pendant le téléchargement
        }
      }
    } catch (e) { /* réessayé au prochain état de la room */ }
    t.enCours = false;
  }

  // ---------- Envoi de ma position ----------
  function envoyer(p, force) {
    if (!profil.code || !profil.partage || !p) return;
    const maintenant = Date.now();
    if (!force && maintenant - dernierEnvoi < INTERVALLE_ENVOI) return;
    dernierEnvoi = maintenant;
    api(`/${profil.code}/pos`, { ...identite(), lat: p.lat, long: p.long, alt: p.alt == null ? null : p.alt, manuel: !!p.manuel, age: Math.max(0, maintenant - (p.t || maintenant)) });
  }
  function publier(p) { derniere = p; envoyer(p, false); }
  // « Nettoyer map » : mon trajet est vidé chez les amis aussi.
  function nouvelleTrace() { if (profil.code && profil.partage) api(`/${profil.code}/pos`, { ...identite(), nouvelle_trace: true }); }

  // ---------- Affichage ----------
  const couleurSure = c => /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#8fb3bf';
  const agePhrase = ms => ms < 5000 ? 'à l’instant' : ms < 90000 ? `il y a ${Math.round(ms / 1000)} s` : `il y a ${Math.round(ms / 60000)} min`;

  // Couleur affichée de chaque ami : la sienne, sauf si elle est trop proche de la mienne ou d'un ami déjà placé ;
  // on prend alors la couleur de remplacement la plus éloignée de toutes celles déjà utilisées.
  function couleursAffichees() {
    const prises = [couleurSure(profil.couleur)], res = new Map();
    for (const [id, m] of [...membres.entries()].filter(([id]) => id !== profil.id).sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
      let c = couleurSure(m.couleur);
      const distance = x => Math.min(...prises.map(p => ecart(x, p)));
      if (distance(c) < TROP_PROCHE) c = REMPLACEMENTS.reduce((best, x) => (distance(x) > distance(best) ? x : best), REMPLACEMENTS[0]);
      prises.push(c); res.set(id, c);
    }
    return res;
  }

  function rendre() {
    const dedans = !!profil.code;
    $('roomHors').hidden = dedans;
    $('roomDedans').hidden = !dedans;
    $('etatRoom').textContent = dedans ? (connecte ? 'Connecté' : 'Connexion…') : 'Hors room';
    $('etatRoom').className = 'pastille' + (dedans && connecte ? ' ok' : dedans ? ' attente' : '');
    if (dedans) {
      $('roomCodeAffiche').textContent = formater(profil.code);
      $('roomPartage').checked = profil.partage;
    }
    const maintenant = Date.now(), affichees = couleursAffichees();
    const liste = [...membres.entries()].sort((a, b) => (a[0] === profil.id ? -1 : b[0] === profil.id ? 1 : a[1].nom.localeCompare(b[1].nom)));
    $('roomMembres').replaceChildren(...liste.map(([id, m]) => {
      const moi = id === profil.id, age = maintenant - m.recu, a = m.lat != null;
      const ligne = el('li', { className: 'membre' + (a ? ' cliquable' : '') + (a && age > VIEUX_MS && id !== suivi ? ' vieux' : '') + (id === suivi ? ' suivi' : ''),
        title: !a ? '' : moi ? 'Cliquer pour suivre ma position' : id === suivi ? 'Cliquer pour arrêter de le suivre' : 'Cliquer pour suivre sur la carte' },
        el('span', { className: 'pastille-couleur' }),
        el('span', { className: 'nom', textContent: m.nom + (moi ? ' (moi)' : id === suivi ? ' (suivi)' : '') }),
        el('span', { className: 'info', textContent: a ? `${fmt(m.lat)}, ${fmt(m.long)} · ${agePhrase(age)}` : (moi && !profil.partage ? 'position masquée' : 'pas de position') }));
      ligne.firstChild.style.background = moi ? couleurSure(profil.couleur) : affichees.get(id);
      if (a) ligne.onclick = () => basculerSuivi(id);
      return ligne;
    }));
    majCarte();
  }

  function pointDe(m) { return ctx.versNorm(m.lat, m.long); }
  // Clic sur un membre : la carte suit cet ami (recentrée à chaque fois qu'il bouge), comme « Suivre » pour soi-même.
  // Un 2e clic, un déplacement de la carte à la main ou « Suivre » (moi) arrêtent le suivi. Clic sur moi = « Suivre » (moi).
  function basculerSuivi(id) {
    if (!ctx) return;
    if (id === profil.id) { arreterSuivi(); ctx.suivreMoi(true); return; }
    if (suivi === id) { arreterSuivi(); return; }
    suivi = id; dernierCentre = '';
    ctx.suivreMoi(false);
    rendre();
  }
  function arreterSuivi() {
    if (!suivi) return;
    suivi = null;
    rendre();
  }

  function majCarte() {
    if (!ctx) return;
    const maintenant = Date.now(), affichees = couleursAffichees();
    ctx.carte.couleurMoi = couleurSure(profil.couleur);
    ctx.carte.amis = [...membres.entries()]
      .filter(([id, m]) => id !== profil.id && m.lat != null)
      .map(([id, m]) => ({ nom: m.nom, couleur: affichees.get(id), point: pointDe(m), vieux: id !== suivi && maintenant - m.recu > VIEUX_MS,
        trace: traces.has(id) ? traces.get(id).pts.map(([la, lo]) => ctx.versNorm(la, lo)).concat([pointDe(m)]) : [],
        info: `${m.nom} · Lat ${fmt(m.lat)} · Long ${fmt(m.long)} · ${agePhrase(maintenant - m.recu)}` }));
    if (suivi) {
      const m = membres.get(suivi);
      if (!m || m.lat == null) suivi = null;   // parti de la room ou position masquée
      else if (`${m.lat},${m.long}` !== dernierCentre) { dernierCentre = `${m.lat},${m.long}`; ctx.carte.centrerSur(pointDe(m)); }
    }
    ctx.carte.sale = true;
  }

  function lienInvitation() { return `${urlPublique || location.origin}${location.pathname}?room=${formater(profil.code)}`; }

  async function copier(texte, bouton) {
    try { await navigator.clipboard.writeText(texte); bouton.textContent = 'Copié !'; }
    catch (e) { prompt('Copie ce lien :', texte); }
    setTimeout(() => { bouton.textContent = 'Copier le lien'; }, 1500);
  }

  // ---------- Démarrage ----------
  function init(options) {
    ctx = options;
    fetch('/api/config', { cache: 'no-store' }).then(r => r.json()).then(c => { urlPublique = c.urlPublique || null; }).catch(() => {});
    $('roomNom').value = profil.nom;
    $('roomCouleur').value = profil.couleur;
    // Ma couleur sur la carte suit le choix, même avant d'entrer dans une room.
    ctx.carte.couleurMoi = couleurSure(profil.couleur);
    $('roomCouleur').addEventListener('input', () => { profil.couleur = $('roomCouleur').value; ctx.carte.couleurMoi = couleurSure(profil.couleur); ctx.carte.sale = true; });
    $('btnRoomCreer').onclick = creer;
    $('btnRoomRejoindre').onclick = () => entrer($('roomCode').value);
    $('roomCode').onkeydown = e => { if (e.key === 'Enter') $('btnRoomRejoindre').click(); };
    $('btnRoomQuitter').onclick = quitter;
    $('btnRoomCopier').onclick = e => copier(lienInvitation(), e.currentTarget);
    $('roomPartage').onchange = () => {
      profil.partage = $('roomPartage').checked;
      sauver();
      // Arrêter de partager : la dernière position connue et le trajet disparaissent aussi chez les autres.
      if (!profil.partage && profil.code) api(`/${profil.code}/pos`, { ...identite(), efface: true });
      else if (derniere) envoyer(derniere, true);
      rendre();
    };
    // Lien d'invitation ?room=CODE : le code est pré-rempli, il reste à choisir un pseudo et à valider.
    const lien = new URLSearchParams(location.search).get('room');
    if (lien) {
      $('roomCode').value = lien;
      history.replaceState(null, '', location.pathname);
      if (profil.code && normaliser(lien) !== profil.code) quitter();
      message(profil.nom ? 'Lien d’invitation reçu : clique sur « Rejoindre ».' : 'Lien d’invitation reçu : choisis un pseudo puis « Rejoindre ».');
    }
    if (ancienneIdentite) api(`/${profil.code}/quitter`, ancienneIdentite);
    sauver();
    if (profil.code && !(lien && normaliser(lien) !== profil.code)) {
      // Reprise de la room précédente (si le serveur la connaît toujours).
      api(`/${profil.code}/membre`, { ...identite(), nom: profil.nom, couleur: profil.couleur }).then(r => {
        if (r.ok) connecter();
        else { profil.code = null; sauver(); rendre(); }
      });
    }
    setInterval(rendre, 2000);   // vieillissement des positions
    rendre();
  }

  global.IsleRooms = { init, publier, nouvelleTrace, arreterSuivi };
})(window);
