/* Panneau « Calques » : zones, points d'eau, routes, trajets, et filtres par espèce (animaux, plantes, sel…). */
(function (global) {
  'use strict';
  const { $, el, alerte } = global.IsleOutils;

  // Noms affichés : ceux du jeu (en anglais, aliments jamais traduits). Plantes : noms du TAB (js/regimes.js).
  const NOMS_JEU = {
    boar: 'Boar', chicken: 'Chicken', crab: 'Crab', deer: 'Deer', deino: 'Deinosuchus (IA)', dryo: 'Dryosaurus (IA)', fish: 'Schooling / Elite Fish',
    frog: 'Bullfrog', galli: 'Gallimimus (IA)', goat: 'Goat', rabbit: 'Rabbit', taco: 'Psittacosaurus (IA)', turtle: 'Sea Turtle',
    gastro: 'Gastrolith', mudwallow: 'Mud Wallow', saltrock: 'Salt Lick',
  };
  // Affichés dès l'ouverture d'un nouvel onglet (on peut toujours les décocher dans Calques).
  const VISIBLES_PAR_DEFAUT = ['earth:mudwallow'];

  function nomJeu(k, defaut) {
    if (NOMS_JEU[k]) return NOMS_JEU[k];
    const noms = Object.entries(global.IsleRegimes.ALIMENTS).filter(([, v]) => v.cle === k).map(([n]) => n);
    return noms.length ? noms.join(' / ') : (defaut || k);
  }

  // reglages.calques / reglages.filtres gardent l'état des cases ; sauver() l'enregistre.
  function creer({ carte, couches, reglages, sauver }) {
    // Une catégorie (Animaux, Plantes…) est la case maîtresse de ses espèces : elle est cochée si au moins
    // une espèce l'est (partielle si certaines seulement), et la cocher / décocher règle toutes les espèces.
    const especesParCategorie = {};
    const synchros = [];
    const clesCategorie = cat => especesParCategorie[cat] || [];
    function memoriser() {
      reglages.calques = Object.assign({}, carte.calques);
      reglages.filtres = Object.assign({}, carte.filtres);
      carte.sale = true;
      sauver();
    }
    function synchroniser() { synchros.forEach(f => f()); memoriser(); }

    function rendre() {
      if (reglages.calques) { delete reglages.calques.reperes; Object.assign(carte.calques, reglages.calques); }
      Object.assign(carte.filtres, reglages.filtres);
      const caseCalque = (k, nom, couleur) => {
        const cb = el('input', { type: 'checkbox', checked: !!carte.calques[k] });
        cb.onchange = () => { carte.calques[k] = cb.checked; memoriser(); };
        return el('label', {}, cb, ' ', ...(couleur ? [el('span', { textContent: '■', style: `color:${couleur}` }), ' '] : []), nom);
      };
      const groupe = (titre, cat, elements, aide) => {
        especesParCategorie[cat] = elements.map(e => e[0]);
        const cle = k => cat + ':' + k;
        // Espèce jamais réglée : elle suit l'état de sa catégorie (éteinte par défaut), sauf celles visibles d'office (boue).
        for (const [k] of elements) if (!(cle(k) in carte.filtres)) carte.filtres[cle(k)] = VISIBLES_PAR_DEFAUT.includes(cle(k)) || !!carte.calques[cat];
        const etiquette = caseCalque(cat, titre), maitre = etiquette.querySelector('input');
        const liste = el('div', { className: 'filtres' });
        const cases = elements.map(([k, nom, icone, n]) => {
          const cb = el('input', { type: 'checkbox' });
          cb.onchange = () => { carte.filtres[cle(k)] = cb.checked; synchroniser(); };
          liste.append(el('label', {}, cb, el('img', { src: (global.GATEWAY_ICONES || {})[icone] || `donnees/icones/${icone}.png`, alt: '', onerror() { this.remove(); } }), ` ${nom} `, el('span', { className: 'petit', textContent: n })));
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
        const regler = v => { for (const [k] of elements) carte.filtres[cle(k)] = v; synchroniser(); };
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
          const e = m.get(r.key) || { cle: r.key, nom: nomJeu(r.key, r.name), icone: r.iconKey, points: 0, zones: 0 };
          e.points++; m.set(r.key, e);
        }
        if (cat === 'animals') {
          for (const z of couches.aiSpawnZones) for (const k of new Set(z.speciesKeys.map(global.CarteGateway.especeIA))) {
            const e = m.get(k) || { cle: k, nom: nomJeu(k), icone: global.CarteGateway.ICONE_IA[k] || k, points: 0, zones: 0 };
            e.zones++; m.set(k, e);
          }
        }
        return [...m.values()].sort((a, b) => a.nom.localeCompare(b.nom))
          .map(e => [e.cle, e.nom, e.icone, e.zones ? `${e.points} + ${e.zones} zones` : String(e.points)]);
      };
      $('calques').replaceChildren(
        caseCalque('migration', 'Migrations', '#2ee66b'), caseCalque('patrol', 'Patrouilles', '#ffe83a'), caseCalque('sanctuary', 'Sanctuaires', '#ff9a1f'),
        caseCalque('noms', 'Noms des zones'), caseCalque('water', 'Points d’eau'), caseCalque('routes', 'Routes'),
        caseCalque('trace', 'Mon trajet'), caseCalque('tracesAmis', 'Trajets des amis'),
        groupe('Animaux', 'animals', parCle('animals'), 'Points : emplacements repérés. Zones pointillées : zones où le jeu fait réapparaître l’animal (max et délai en zoomant).'),
        groupe('Plantes', 'plants', parCle('plants')),
        groupe('Sel, gastrolithes, boue', 'earth', parCle('earth')));
    }

    // Affiche sur la carte tout ce que mange l'espèce choisie (selon les nutriments α β γ allumés). Une catégorie sans aliment est éteinte.
    function filtrerSurAliments(noms, silencieux) {
      const { ALIMENTS } = global.IsleRegimes;
      const surCarte = [...new Set(noms)].map(n => ALIMENTS[n]).filter(v => v && v.cle);
      for (const cat of ['animals', 'plants']) {
        const cles = surCarte.filter(v => v.cat === cat).map(v => v.cle);
        for (const k of clesCategorie(cat)) carte.filtres[cat + ':' + k] = cles.includes(k);
      }
      synchroniser();
      const vus = [...new Set(surCarte.map(v => v.cle))];
      if (vus.length && !silencieux) alerte(`Carte filtrée sur ce que mange ton dino (${vus.length} types) : ${vus.map(k => nomJeu(k)).join(', ')}`, 'info');
    }

    return { rendre, filtrerSurAliments };
  }

  global.IsleCalques = { creer, nomJeu };
})(window);
