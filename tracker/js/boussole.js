/* Boussole décorative en bas à droite de la carte (la carte a toujours le nord en haut).
 * Styles au choix dans les Réglages : troodon (par défaut), raptor, The Isle, T-Rex, Mikasa. Dessins SVG faits main
 * (clins d'œil, pas les logos officiels du jeu ou du film). */
(function (global) {
  'use strict';

  // Lettres des points cardinaux (O = ouest), avec un contour sombre pour rester lisibles sur la carte.
  const lettres = (couleur, nord) => [['N', 50, 13, nord], ['E', 88, 53, couleur], ['S', 50, 93, couleur], ['O', 12, 53, couleur]]
    .map(([t, x, y, c]) => `<text x="${x}" y="${y}" fill="${c}" stroke="#071014" stroke-width="2.5" paint-order="stroke"
      font-family="system-ui, sans-serif" font-size="11" font-weight="800" text-anchor="middle">${t}</text>`).join('');
  const graduations = (couleur, r1, r2, n) => Array.from({ length: n }, (_, i) => {
    const a = i * 2 * Math.PI / n, c = Math.cos(a), s = Math.sin(a);
    return `<line x1="${50 + r1 * s}" y1="${50 - r1 * c}" x2="${50 + r2 * s}" y2="${50 - r2 * c}" stroke="${couleur}" stroke-width="1"/>`;
  }).join('');
  const fond = '<circle cx="50" cy="50" r="47" fill="rgba(7, 16, 20, 0.78)"/>';

  // Rose des vents à 4 branches (nord coloré), en filigrane derrière le médaillon.
  const rose = (couleur, nord, b) => {
    const l = b * 0.22, branche = c => `<polygon points="50,${50 - b} ${50 + l},50 50,50" fill="${c}"/><polygon points="50,${50 - b} ${50 - l},50 50,50" fill="${c}" opacity="0.6"/>`;
    return branche(nord) + [90, 180, 270].map(r => `<g transform="rotate(${r} 50 50)">${branche(couleur)}</g>`).join('');
  };

  // Boussole « médaillon » : anneau, graduations, rose en filigrane, disque central avec un dessin.
  const medaillon = ({ anneau, nord, disque, centre }) => fond
    + `<circle cx="50" cy="50" r="40" fill="none" stroke="${anneau}" stroke-width="1.5"/>`
    + graduations(anneau, 37, 40, 36) + `<g opacity="0.45">${rose(anneau, nord, 34)}</g>`
    + `<circle cx="50" cy="50" r="22" fill="rgba(7, 16, 20, 0.85)" stroke="${disque}" stroke-width="1"/>`
    + centre + lettres('#d6eef5', nord);

  // ---------- Silhouettes (de profil, tournées vers la droite) ----------
  // Troodon : corps fin, longue queue, gros œil.
  const troodon = (couleur, oeil) => `<g transform="translate(26 33) scale(0.9)" fill="${couleur}">`
    + '<path d="M2,17 Q14,15 24,15 Q30,13 36,15 Q40,12 42,8 Q44,5 48,6 L54,8 Q55,10 52,11 L47,11 Q45,13 44,16 Q41,21 36,24 Q30,26 24,23 Q14,20 2,18 Z"/>'
    + '<path d="M29,24 L27,31 L28,37 L33,37 L31,36 L30,31 L32,25 Z"/>'
    + '<path d="M34,23 L37,30 L36,36 L41,36 L39,35 L39,30 L36,23 Z"/>'
    + '<path d="M38,18 L41,22 L40,24 L37,20 Z"/>'
    + `<circle cx="49" cy="8" r="1" fill="${oeil}"/></g>`;
  // Raptor : plus trapu, mâchoire ouverte, bras griffus et griffe en faucille.
  const raptor = (couleur, oeil, griffe) => `<g transform="translate(24 31) scale(0.9)" fill="${couleur}">`
    + '<path d="M2,20 Q14,16 24,16 Q30,13 37,14 Q41,10 44,7 Q47,4 52,5 L58,7 Q59,9 56,10 L52,11 L55,13 L50,13 Q47,14 46,17 Q42,23 36,25 Q30,27 23,24 Q13,21 2,21 Z"/>'
    + '<path d="M28,24 L25,31 L27,37 L33,37 L30,35 L30,31 L33,25 Z"/>'
    + '<path d="M35,23 L39,30 L37,36 L43,36 L40,34 L41,30 L38,22 Z"/>'
    + '<path d="M39,17 L44,21 L46,25 L43,23 L38,19 Z"/>'
    + `<path d="M32,36 Q36,31 34,28 Q33,32 30,35 Z" fill="${griffe}"/>`
    + `<circle cx="51" cy="8" r="1" fill="${oeil}"/></g>`;
  // T-Rex : grosse tête, bras minuscules, pattes massives.
  const trex = (couleur, oeil) => `<g transform="translate(22 29) scale(0.95)" fill="${couleur}">`
    + '<path d="M2,22 Q15,17 26,16 Q34,12 40,10 L46,8 Q52,6 57,9 L58,13 L52,14 L56,16 L50,17 Q45,18 43,21 Q40,27 34,29 Q27,31 22,27 Q12,23 2,23 Z"/>'
    + '<path d="M42,21 L45,24 L44,25 L41,22 Z"/>'
    + '<path d="M24,27 L22,34 L25,41 L32,41 L29,39 L29,34 L31,28 Z"/>'
    + '<path d="M31,28 L35,35 L33,40 L40,40 L37,38 L38,34 L35,27 Z"/>'
    + `<circle cx="50" cy="10.5" r="1.1" fill="${oeil}"/></g>`;
  // Petite île (plage, volcan, palmier) sur l'eau.
  const ile = () => '<g>'
    + '<path d="M33,56 Q50,51 67,56 Q50,61 33,56 Z" fill="#2b6f8a"/>'
    + '<path d="M36,55 Q42,46 47,47 L50,40 L53,47 Q58,46 64,55 Q50,52 36,55 Z" fill="#5c7a3e"/>'
    + '<path d="M48.5,41.5 L50,40 L51.5,41.5 Z" fill="#ff7a3d"/>'
    + '<path d="M57,52 Q58,46 57,42" stroke="#c9a46a" stroke-width="1" fill="none"/>'
    + '<path d="M57,42 Q53,40 51,42 M57,42 Q61,39 63,41 M57,42 Q55,38 54,37 M57,42 Q60,38 61,37" stroke="#7be07b" stroke-width="1.2" fill="none"/>'
    + '</g>';

  const MODELES = {
    troodon: () => medaillon({ anneau: '#5fe3ff', nord: '#ff5c5c', disque: '#5fe3ff', centre: troodon('#d6eef5', '#071014') }),
    raptor: () => medaillon({ anneau: '#ffb347', nord: '#ff5c5c', disque: '#ffb347', centre: raptor('#f0e2c8', '#071014', '#ff5c5c') }),
    // Le nom du jeu en arc sous une petite île (clin d'œil, pas le logo officiel).
    theisle: () => fond
      + '<circle cx="50" cy="50" r="40" fill="none" stroke="#e8dcc0" stroke-width="1.5"/>' + graduations('#e8dcc0', 37, 40, 36)
      + '<g opacity="0.35">' + rose('#e8dcc0', '#ff5c5c', 34) + '</g>'
      + '<circle cx="50" cy="50" r="27" fill="rgba(7, 16, 20, 0.88)" stroke="#e8dcc0" stroke-width="1"/>'
      + '<defs><path id="arcIsle" d="M28,52 A22,22 0 0 0 72,52"/></defs>'
      + '<text font-family="Georgia, serif" font-size="8.5" font-weight="700" letter-spacing="1.5" fill="#e8dcc0" text-anchor="middle">'
      + '<textPath href="#arcIsle" startOffset="50%">THE ISLE</textPath></text>'
      + ile() + lettres('#e8dcc0', '#ff5c5c'),
    // Anneau rouge et silhouette claire, façon Jurassic Park (clin d'œil, pas le logo du film).
    trex: () => fond
      + '<circle cx="50" cy="50" r="40" fill="none" stroke="#c8102e" stroke-width="3"/>' + graduations('#c8102e', 35, 38, 36)
      + '<g opacity="0.4">' + rose('#c8102e', '#ffffff', 34) + '</g>'
      + '<circle cx="50" cy="50" r="24" fill="#120707" stroke="#c8102e" stroke-width="1.5"/>'
      + trex('#f2ede4', '#c8102e') + lettres('#f2ede4', '#ff5c5c'),
    // Mikasa, le chat de la maison : sa photo détourée avec un contour clair (images/mikasa.webp), posée sur la rose.
    mikasa: () => fond
      + '<circle cx="50" cy="50" r="40" fill="none" stroke="#ff8fb1" stroke-width="2"/>' + graduations('#ff8fb1', 37, 40, 36)
      + '<g opacity="0.35">' + rose('#ff8fb1', '#ff5c5c', 34) + '</g>'
      + '<image href="images/mikasa.webp" x="17.6" y="16.6" width="66" height="66"/>'   // silhouette centrée sur (50, 50)
      + lettres('#ffe1ea', '#ff5c5c'),
  };
  const PAR_DEFAUT = 'troodon';

  function afficher(conteneur, modele) {
    const dessin = MODELES[modele];
    conteneur.hidden = !dessin;
    conteneur.innerHTML = dessin ? `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">${dessin()}</svg>` : '';
  }

  global.IsleBoussole = { afficher, MODELES: Object.keys(MODELES), PAR_DEFAUT };
})(window);
