/* Petits outils partagés par les scripts du tracker : accès à la page, formats d'affichage, stockage local, journal. */
(function (global) {
  'use strict';

  const $ = id => document.getElementById(id);
  const el = (tag, props, ...enfants) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...enfants); return e; };
  const fmt = v => v == null || Number.isNaN(v) ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 3 });
  const pct = v => v == null ? '—' : (v * 100).toFixed(1) + ' %';

  // Stockage du navigateur, clés préfixées « isleplus. » (nom historique).
  // stock : gardé d'une session à l'autre (pseudo, couleur, apprentissage du lecteur).
  // session : seulement le temps de l'onglet ; survit à un rechargement, mais chaque lancement repart de zéro.
  const magasin = espace => ({
    lire(k, d) { try { const v = espace().getItem('isleplus.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    ecrire(k, v) { try { espace().setItem('isleplus.' + k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } },
    effacer(k) { try { espace().removeItem('isleplus.' + k); } catch (e) { /* stockage indisponible */ } },
  });
  const stock = magasin(() => localStorage), session = magasin(() => sessionStorage);

  // Plus de popup : les messages sont journalisés dans la console (l'état Prime reste visible dans la liste).
  function alerte(texte, niveau) {
    (niveau === 'danger' || niveau === 'attention' ? console.warn : console.info)(texte);
  }

  global.IsleOutils = { $, el, fmt, pct, stock, session, alerte };
})(window);
