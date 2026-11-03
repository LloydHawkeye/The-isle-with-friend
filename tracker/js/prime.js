/* Conditions Prime : liste, évaluation d'après la vie en cours, corrections à la main et affichage de la liste. */
(function (global) {
  'use strict';
  const { $, el, pct } = global.IsleOutils;

  const PETITES = ['Hypsilophodon', 'Troodon', 'Beipiaosaurus', 'Dryosaurus', 'Deinosuchus'];

  // Conditions Prime : 8 ou 10 selon les sources.
  // « À faire » (type auto / statut / manuel) puis « à ne pas perdre » (type passif : acquises par défaut).
  const CONDITIONS = [
    { id: 'sanctuaire', nom: 'Visiter un sanctuaire', type: 'auto' },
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

  const avantLimite = x => x.croissance == null || x.croissance < LIMITE_PRIME;
  const requis = vie => PETITES.includes(vie.espece) ? 4 : 5;

  function evaluer(vie) {
    const visites = Object.values(vie.zones).filter(avantLimite);
    const nb = k => visites.filter(z => z.kind === k).length;
    const detail = {
      sanctuaire: [nb('sanctuary') >= 1, `${nb('sanctuary')}/1`],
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

  // Détection automatique (statut lu dans le TAB). Renvoie true si l'état a changé.
  function marquer(vie, id, etat, auto) {
    const e = vie.conditions[id];
    // Une correction manuelle gagne sur la détection : elle ne se réécrit pas tant qu'on ne la réinitialise pas.
    if (e && (e.manuel || e.etat === etat)) return false;
    vie.conditions[id] = { etat, t: Date.now(), croissance: vie.croissance, auto: !!auto };
    return true;
  }

  // Clic sur une condition : correction à la main.
  function basculer(vie, id) {
    const x = evaluer(vie).find(v => v.c.id === id);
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
  }

  // « Revenir à la détection automatique » : les corrections à la main sont oubliées.
  function annulerCorrections(vie) {
    for (const [id, e] of Object.entries(vie.conditions)) if (e.manuel) delete vie.conditions[id];
  }

  let cleListe = '';
  function rendre(vie) {
    const ev = evaluer(vie);
    const seuil = requis(vie);
    const faits = ev.filter(x => x.etat === 'ok').length;
    const verrou = vie.croissance != null && vie.croissance >= LIMITE_PRIME;
    $('primeCompteur').textContent = `${faits} / ${seuil}`;
    $('primeCompteur').className = faits >= seuil ? 'ok' : (verrou ? 'echec' : '');
    $('primeResume').textContent = verrou
      ? (faits >= seuil ? 'Verrouillé : Prime probable. Vérifie le 4e slot.' : 'Verrouillé : Frail probable.')
      : (faits >= seuil ? 'Seuil atteint : ne perds pas les conditions passives !' : `Encore ${seuil - faits} condition(s) avant 75 %.`);
    const visites = Object.values(vie.zones);
    $('zonesVisitees').textContent = visites.length
      ? visites.map(z => `${global.IsleZones.NOMS_TYPES[z.kind]} ${z.nom} (${pct(z.croissance)})`).join(' · ')
      : 'aucune pour cette vie';
    // Liste reconstruite seulement si son contenu change : elle est mise à jour à chaque analyse du TAB,
    // et un remplacement entre le clic et son relâchement faisait perdre le clic.
    const cle = ev.map(x => `${x.c.id}|${x.etat}|${x.info}`).join('§');
    if (cle === cleListe) return;
    cleListe = cle;
    const icones = { ok: '✔', echec: '✖', attente: '○', tard: '⏱', info: 'ℹ' };
    const titre = t => el('li', { className: 'cond-titre', textContent: t });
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
    const lignesSeuil = lignes.filter((l, i) => ev[i].c.type === 'seuil');
    const aFaire = lignes.filter((l, i) => ev[i].c.type !== 'passif' && ev[i].c.type !== 'seuil'), aGarder = lignes.filter((l, i) => ev[i].c.type === 'passif');
    $('conditions').replaceChildren(...lignesSeuil, titre('À faire'), ...aFaire, titre('À ne pas perdre (comptent dans le total tant qu’elles sont intactes)'), ...aGarder);
  }

  global.IslePrime = { CONDITIONS, LIMITE_PRIME, avantLimite, requis, evaluer, marquer, basculer, annulerCorrections, rendre };
})(window);
