/* Rooms privées : partage de position entre amis (serveur : outils/serveur-rooms.py).
 * Le code de la room est le secret d'accès. Seules la position, le pseudo et la couleur sont envoyés. */
(function (global) {
  'use strict';

  const COULEURS = ['#ff7ad9', '#ffd54a', '#7be07b', '#ff9a4d', '#b26bff', '#4da3ff', '#ff6b6b', '#3fe0c5'];
  const VIEUX_MS = 20000;        // au-delà : membre affiché en pâle
  const OUBLI_MS = 300000;       // au-delà : position plus affichée sur la carte
  const INTERVALLE_ENVOI = 1000;
  const CLE = 'isleplus.room';
  const $ = id => document.getElementById(id);
  const el = (tag, props, ...enfants) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...enfants); return e; };
  const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
  const fmt = v => Math.round(v).toLocaleString('en-US');

  function lire() { try { return JSON.parse(localStorage.getItem(CLE)); } catch (e) { return null; } }
  function ecrire(v) { try { localStorage.setItem(CLE, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } }

  // Profil (identité stable sur cet appareil) et room en cours.
  const profil = Object.assign({ id: hex(8), token: hex(16), nom: '', couleur: COULEURS[Math.floor(Math.random() * COULEURS.length)], code: null, partage: true }, lire());
  const membres = new Map();   // id -> { nom, couleur, lat, long, alt, manuel, recu }
  let ctx = null, controleur = null, connecte = false, boucle = 0, derniere = null, dernierEnvoi = 0;

  const normaliser = c => String(c || '').replace(/[\s-]/g, '').toUpperCase();
  const formater = c => c.slice(0, 4) + '-' + c.slice(4);
  const sauver = () => ecrire(profil);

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
  }

  function ajouter(m) {
    if (!m || typeof m.id !== 'string') return;
    membres.set(m.id, { ...m, recu: Date.now() - (m.age || 0) });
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
    }
    const maintenant = Date.now();
    const liste = [...membres.entries()].sort((a, b) => (a[0] === profil.id ? -1 : b[0] === profil.id ? 1 : a[1].nom.localeCompare(b[1].nom)));
    $('roomMembres').replaceChildren(...liste.map(([id, m]) => {
      const moi = id === profil.id, age = maintenant - m.recu, a = m.lat != null;
      const ligne = el('li', { className: 'membre' + (a ? ' cliquable' : '') + (a && age > VIEUX_MS ? ' vieux' : '') },
        el('span', { className: 'pastille-couleur' }),
        el('span', { className: 'nom', textContent: m.nom + (moi ? ' (moi)' : '') }),
        el('span', { className: 'info', textContent: a ? `${fmt(m.lat)}, ${fmt(m.long)} · ${agePhrase(age)}` : (moi && !profil.partage ? 'position masquée' : 'pas de position') }));
      ligne.firstChild.style.background = couleurSure(m.couleur);
      if (a) ligne.onclick = () => centrerSur(m);
      return ligne;
    }));
    majCarte();
  }

  function pointDe(m) { return ctx.versNorm(m.lat, m.long); }
  function centrerSur(m) {
    if (!ctx || m.lat == null) return;
    if (ctx.carte.onDeplacementManuel) ctx.carte.onDeplacementManuel();   // coupe « Suivre »
    ctx.carte.centrerSur(pointDe(m));
  }

  function majCarte() {
    if (!ctx) return;
    const maintenant = Date.now();
    ctx.carte.amis = [...membres.entries()]
      .filter(([id, m]) => id !== profil.id && m.lat != null && maintenant - m.recu < OUBLI_MS)
      .map(([, m]) => ({ nom: m.nom, couleur: couleurSure(m.couleur), point: pointDe(m), vieux: maintenant - m.recu > VIEUX_MS,
        info: `${m.nom} · Lat ${fmt(m.lat)} · Long ${fmt(m.long)} · ${agePhrase(maintenant - m.recu)}` }));
    ctx.carte.sale = true;
  }

  function lienInvitation() { return `${location.origin}${location.pathname}?room=${formater(profil.code)}`; }

  async function copier(texte, bouton) {
    try { await navigator.clipboard.writeText(texte); bouton.textContent = 'Copié !'; }
    catch (e) { prompt('Copie ce lien :', texte); }
    setTimeout(() => { bouton.textContent = 'Copier le lien'; }, 1500);
  }

  // ---------- Démarrage ----------
  function init(options) {
    ctx = options;
    $('roomNom').value = profil.nom;
    $('roomCouleur').value = profil.couleur;
    $('btnRoomCreer').onclick = creer;
    $('btnRoomRejoindre').onclick = () => entrer($('roomCode').value);
    $('roomCode').onkeydown = e => { if (e.key === 'Enter') $('btnRoomRejoindre').click(); };
    $('btnRoomQuitter').onclick = quitter;
    $('btnRoomCopier').onclick = e => copier(lienInvitation(), e.currentTarget);
    $('roomPartage').onchange = () => {
      profil.partage = $('roomPartage').checked;
      sauver();
      // Arrêter de partager : la dernière position connue disparaît aussi chez les autres.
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
    if (profil.code && !(lien && normaliser(lien) !== profil.code)) {
      // Reprise de la room précédente (si le serveur la connaît toujours).
      api(`/${profil.code}/membre`, { ...identite(), nom: profil.nom, couleur: profil.couleur }).then(r => {
        if (r.ok) connecter();
        else { profil.code = null; sauver(); rendre(); if (r.statut === 404) message('La room précédente n’existe plus.', true); }
      });
    }
    setInterval(rendre, 2000);   // vieillissement des positions
    rendre();
  }

  global.IsleRooms = { init, publier };
})(window);
