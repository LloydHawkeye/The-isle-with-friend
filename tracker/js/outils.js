/* Petits outils partagés par les scripts du tracker : accès à la page, formats d'affichage, stockage local, journal. */
(function (global) {
  'use strict';

  const $ = id => document.getElementById(id);
  const el = (tag, props, ...enfants) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...enfants); return e; };
  const fmt = v => v == null || Number.isNaN(v) ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 3 });
  const pct = v => v == null ? '—' : (v * 100).toFixed(1) + ' %';

  // Stockage local (navigateur). Le préfixe historique « isleplus. » est gardé : le changer ferait perdre les données existantes.
  const stock = {
    lire(k, d) { try { const v = localStorage.getItem('isleplus.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    ecrire(k, v) { try { localStorage.setItem('isleplus.' + k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } },
  };

  // Plus de popup : les messages sont journalisés dans la console (l'état Prime reste visible dans la liste).
  function alerte(texte, niveau) {
    (niveau === 'danger' || niveau === 'attention' ? console.warn : console.info)(texte);
  }

  global.IsleOutils = { $, el, fmt, pct, stock, alerte };
})(window);
