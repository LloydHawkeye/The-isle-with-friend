/* Zones de quête (migrations, patrouilles, sanctuaires) et conversion entre coordonnées du jeu et carte.
 * Positions normalisées : { left, top } entre 0 et 1 sur l'image de la carte. */
(function (global) {
  'use strict';

  // Conversion coordonnées du TAB -> carte normalisée (ajustée exactement sur 279 points, voir outils/calibrer-carte.ps1)
  const CONV = { a: 0.45413669081215, kx: 8.99280575581369e-7, b: 0.543906810256823, ky: 8.96057347886689e-7 };
  const versNorm = (lat, long) => ({ left: CONV.a + long * CONV.kx, top: CONV.b + lat * CONV.ky });
  const depuisNorm = p => ({ lat: (p.top - CONV.b) / CONV.ky, long: (p.left - CONV.a) / CONV.kx });

  const NOMS_TYPES = { migration: 'Migration', patrol: 'Patrouille', sanctuary: 'Sanctuaire' };

  function dansPolygone(p, pts) {
    let dedans = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.top > p.top) !== (b.top > p.top) && p.left < (b.left - a.left) * (p.top - a.top) / (b.top - a.top) + a.left) dedans = !dedans;
    }
    return dedans;
  }

  // Zones prêtes pour les tests de position : boîte englobante, contour en coordonnées du jeu et rayon équivalent.
  function preparer(couches) {
    return couches.zones.map(z => {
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

  const zonesEn = (zones, p) => zones.filter(z => p.left >= z.l0 && p.left <= z.l1 && p.top >= z.t0 && p.top <= z.t1 && dansPolygone(p, z.points));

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

  global.IsleZones = { CONV, versNorm, depuisNorm, NOMS_TYPES, preparer, zonesEn, distanceBord, margeZone };
})(window);
