/* Rooms privées : partage de position et de trajet entre amis (serveur : outils/serveur-rooms.py).
 * Le code de la room est le secret d'accès. Seuls la position, le trajet récent, le pseudo et la couleur sont envoyés. */
(function (global) {
  'use strict';

  const COULEURS = ['#ff7ad9', '#ffd54a', '#7be07b', '#ff9a4d', '#b26bff', '#ff6b6b', '#ffffff', '#c0ff3e'];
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
        appliquerRetraits();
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
    api(`/${profil.code}/pos`, { ...identite(), lat: p.lat, long: p.long, alt: p.alt == null ? null : p.alt, manuel: !!p.manuel,
      age: Math.max(0, maintenant - (p.t || maintenant)), vie: vieId() });
  }
  function publier(p) { derniere = p; envoyer(p, false); }
  // Identifiant de ma vie en cours, joint à chaque position : quand il change, le serveur vide mon trajet chez les amis,
  // même si le message de « Nettoyer map » s'est perdu ou a été fait hors de la room.
  const vieId = () => (ctx && ctx.vieId ? ctx.vieId() : null);
  // « Nettoyer map » : mon trajet est vidé chez les amis aussi (réessayé si le tunnel rate la requête).
  async function nouvelleTrace() {
    derniere = null;   // l'ancienne position n'est pas renvoyée en rejoignant la room
    for (let essai = 1; essai <= 4 && profil.code && profil.partage; essai++) {
      const r = await api(`/${profil.code}/pos`, { ...identite(), nouvelle_trace: true, vie: vieId() });
      if (r.ok || (r.statut >= 400 && r.statut < 500)) return;
      await attendre(1500 * essai);
    }
  }
  // Point mal lu supprimé à la main (clic droit) : retiré de mon trajet chez les amis aussi.
  function retirerPoint(p) { if (profil.code && profil.partage) api(`/${profil.code}/pos`, { ...identite(), retirer: true, lat: p.lat, long: p.long }); }

  // Points de mon trajet retirés à la main (par moi ou par un ami) : je les retire aussi de ma carte.
  let derniersRetraits = '';
  function appliquerRetraits() {
    const moi = membres.get(profil.id), liste = moi && Array.isArray(moi.ret) ? moi.ret : [];
    const cle = JSON.stringify(liste);
    if (cle === derniersRetraits) return;
    derniersRetraits = cle;
    if (liste.length && ctx.retirerDeMonTrajet) ctx.retirerDeMonTrajet(liste.map(([lat, long]) => ({ lat, long })));
  }

  // Point du trajet d'un ami le plus proche de (x, y) en pixels du canvas, à moins de `rayon` : { id, lat, long, dist } ou null.
  function pointAmiProche(x, y, rayon) {
    let meilleur = null;
    for (const [id, t] of traces) {
      // Points du trajet, plus sa position actuelle (le point mal lu est souvent la dernière lecture).
      const m = membres.get(id), pts = m && m.lat != null ? t.pts.concat([[m.lat, m.long]]) : t.pts;
      for (const [lat, long] of pts) {
        const [ex, ey] = ctx.carte.versEcran(ctx.versNorm(lat, long));
        const dist = Math.hypot(ex - x, ey - y);
        if (dist < rayon && (!meilleur || dist < meilleur.dist)) meilleur = { id, lat, long, dist };
      }
    }
    return meilleur;
  }
  // Point mal lu sur le trajet d'un ami : retiré tout de suite chez moi, et pour toute la room via le serveur.
  function retirerPointAmi(p) {
    const t = traces.get(p.id), m = membres.get(p.id);
    if (t) t.pts = t.pts.filter(([la, lo]) => Math.hypot(la - p.lat, lo - p.long) > 5);
    // Sa position actuelle était ce point : en attendant la réponse du serveur, on la ramène au dernier point du trajet.
    if (m && m.lat != null && Math.hypot(m.lat - p.lat, m.long - p.long) <= 5) {
      const der = t && t.pts[t.pts.length - 1];
      if (der) { m.lat = der[0]; m.long = der[1]; } else { m.lat = m.long = null; }
    }
    majCarte();
    if (profil.code) api(`/${profil.code}/pos`, { ...identite(), retirer: true, membre: p.id, lat: p.lat, long: p.long });
  }

  // ---------- Affichage ----------
  const couleurSure = c => /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#8fb3bf';
  const agePhrase = ms => ms < 5000 ? 'à l’instant' : ms < 90000 ? `il y a ${Math.round(ms / 1000)} s` : `il y a ${Math.round(ms / 60000)} min`;

  function rendre() {
    const dedans = !!profil.code;
    $('roomHors').hidden = dedans;
    $('roomDedans').hidden = !dedans;
    $('etatRoom').textContent = dedans ? (connecte ? 'Connecté' : 'Connexion…') : 'Hors room';
    $('etatRoom').className = 'pastille' + (dedans && connecte ? ' ok' : dedans ? ' attente' : '');
    if (dedans) {
      $('roomCodeAffiche').textContent = formater(profil.code);
      $('roomPartage').checked = profil.partage;
      const lien = lienInvitation();
      if ($('roomLien').textContent !== lien) { $('roomLien').href = lien; $('roomLien').textContent = lien; }
    }
    const maintenant = Date.now();
    const liste = [...membres.entries()].sort((a, b) => (a[0] === profil.id ? -1 : b[0] === profil.id ? 1 : a[1].nom.localeCompare(b[1].nom)));
    $('roomMembres').replaceChildren(...liste.map(([id, m]) => {
      const moi = id === profil.id, age = maintenant - m.recu, a = m.lat != null;
      const ligne = el('li', { className: 'membre' + (a ? ' cliquable' : '') + (a && age > VIEUX_MS && id !== suivi ? ' vieux' : '') + (id === suivi ? ' suivi' : ''),
        title: !a ? '' : moi ? 'Cliquer pour suivre ma position' : id === suivi ? 'Cliquer pour arrêter de le suivre' : 'Cliquer pour suivre sur la carte' },
        el('span', { className: 'pastille-couleur' }),
        el('span', { className: 'nom', textContent: m.nom + (moi ? ' (moi)' : id === suivi ? ' (suivi)' : '') }),
        el('span', { className: 'info', textContent: a ? `${fmt(m.lat)}, ${fmt(m.long)} · ${agePhrase(age)}` : (moi && !profil.partage ? 'position masquée' : 'pas de position') }));
      ligne.firstChild.style.background = couleurSure(m.couleur);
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
    const maintenant = Date.now();
    ctx.carte.couleurMoi = couleurSure(profil.couleur);
    ctx.carte.amis = [...membres.entries()]
      .filter(([id, m]) => id !== profil.id && m.lat != null)
      .map(([id, m]) => ({ nom: m.nom, couleur: couleurSure(m.couleur), point: pointDe(m), vieux: id !== suivi && maintenant - m.recu > VIEUX_MS,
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

  // Ancienne méthode de copie : seule possible en http:// sur le réseau local (pas d'API presse-papier hors HTTPS).
  function copierImmediat(texte) {
    const zone = el('textarea', { value: texte, readOnly: true });
    zone.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.append(zone);
    zone.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    zone.remove();
    return ok;
  }
  function selectionnerLien() {
    const r = document.createRange(), s = getSelection();
    r.selectNodeContents($('roomLien'));
    s.removeAllRanges();
    s.addRange(r);
  }
  // Windows fait attendre toute copie tant que le programme qui a copié en dernier n'a pas répondu (jusqu'à ~5 s), et
  // Firefox reste figé pendant ce temps, avec l'API asynchrone comme avec execCommand. C'était le cas à chaque lancement :
  // la console de Lancer rooms.bat copiait l'adresse puis attendait Entrée sans répondre (corrigé dans lancer-rooms.ps1).
  // L'API asynchrone dit quand la copie est vraiment faite : au-delà de 0,7 s, on prévient (un autre programme peut le faire).
  let copieEnCours = false;
  async function copier(texte, bouton) {
    if (copieEnCours) return;
    copieEnCours = true;
    const lente = setTimeout(() => {
      $('roomCopie').textContent = 'Copie en attente : Windows attend que le programme qui a copié en dernier réponde (quelques secondes). '
        + 'Pour éviter l’attente, glisse le lien ci-dessus dans Discord.';
    }, 700);
    let ok = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(texte); ok = true; } catch (e) { ok = copierImmediat(texte); }
    } else ok = copierImmediat(texte);
    clearTimeout(lente);
    copieEnCours = false;
    if (ok) { bouton.textContent = 'Copié !'; $('roomCopie').textContent = ''; }
    else { selectionnerLien(); $('roomCopie').textContent = 'Copie refusée par le navigateur : le lien est sélectionné, fais Ctrl+C.'; }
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
    // Le lien affiché se glisse dans Discord ; un clic le sélectionne (pour Ctrl+C) au lieu d'ouvrir un 2e tracker.
    $('roomLien').onclick = e => { e.preventDefault(); selectionnerLien(); };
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

  global.IsleRooms = { init, publier, nouvelleTrace, retirerPoint, pointAmiProche, retirerPointAmi, arreterSuivi };
})(window);
