/* Carte Gateway : affichage, zoom et déplacement, couches, icônes filtrables, infobulle au survol, position et trace.
 * Toutes les positions sont normalisées : { left, top } entre 0 et 1 sur l'image. */
(function (global) {
  'use strict';

  // Couleurs franches et bien distinctes (vert / jaune / orange) : lisibles sur la texture sombre de la carte.
  const STYLES = {
    migration: { fond: 'rgba(46, 230, 107, 0.30)', trait: '#2ee66b', epaisseur: 2.5, nom: 15 },
    patrol: { fond: 'rgba(255, 232, 58, 0.28)', trait: '#ffe83a', epaisseur: 2.5, nom: 12 },
    sanctuary: { fond: 'rgba(255, 154, 31, 0.38)', trait: '#ff9a1f', epaisseur: 3, nom: 13 },
  };
  const COULEURS_RESSOURCES = { animals: '#ff7070', plants: '#7be07b', earth: '#d2b48c', ia: '#ff6060' };

  // Espèces des zones de spawn IA ramenées à une clé commune (et à une icône).
  const ESPECE_IA = { chickens: 'chicken', turtles: 'turtle', 'gallimimus-highlands': 'galli', 'taco-plains': 'taco', 'taco-coastal': 'taco', 'taco-highlands': 'taco' };
  const especeIA = k => ESPECE_IA[k] || k;
  const ICONE_IA = { taco: 'mongoose' };

  // Couleur « #rrggbb » avec une transparence.
  const rgba = (c, a) => `rgba(${parseInt(c.slice(1, 3), 16)}, ${parseInt(c.slice(3, 5), 16)}, ${parseInt(c.slice(5, 7), 16)}, ${a})`;

  function centre(points) {
    let l = 0, t = 0;
    for (const p of points) { l += p.left; t += p.top; }
    return { left: l / points.length, top: t / points.length };
  }

  class Carte {
    // taille : dimensions de la carte complète. La carte peut d'abord s'afficher à partir d'un aperçu plus petit,
    // étiré à cette taille : zoom, positions et calques restent les mêmes quand la carte complète le remplace.
    constructor(canvas, image, couches, icones, taille) {
      this.cv = canvas;
      this.ctx = canvas.getContext('2d');
      this.img = image;
      this.couches = couches;
      this.icones = icones || new Map();
      this.IW = taille ? taille.largeur : image.naturalWidth;
      this.IH = taille ? taille.hauteur : image.naturalHeight;
      this.s = 0.1; this.ox = 0; this.oy = 0; this.dpr = 1;
      this.calques = { migration: true, patrol: true, sanctuary: true, noms: true, water: true, routes: true,
        trace: true, tracesAmis: true, animals: false, plants: false, earth: false };
      this.filtres = {};     // 'animals:boar' -> false pour masquer une espèce
      this.joueur = null;
      this.cap = null;
      this.trace = [];
      this.amis = [];        // membres de la room : { nom, couleur, point, trace, vieux, info }
      this.couleurMoi = '#5fe3ff';   // ma couleur de room : marqueur, halo, « Moi » et mon trajet
      this.onClic = null;
      this.onClicDroit = null;   // (x, y) en pixels du canvas
      // Infobulle au survol d'une icône : petit cadre fixé à la souris, masqué quand il n'y a rien dessous.
      this.bulle = document.createElement('div');
      this.bulle.className = 'infobulle';
      document.body.append(this.bulle);
      this.onDeplacementManuel = null;
      this.centres = new Map(couches.zones.map(z => [z.id, centre(z.points)]));
      this.zonesIA = couches.aiSpawnZones.map(z => ({ z, c: centre(z.points), especes: [...new Set(z.speciesKeys.map(especeIA))] }));
      this.sale = true;
      this._evenements();
      new ResizeObserver(() => this.ajuster()).observe(canvas.parentElement);
      this.ajuster();
      const boucle = () => { if (this.sale) this.dessiner(); requestAnimationFrame(boucle); };
      requestAnimationFrame(boucle);
    }

    visible(cat, cle) { return this.calques[cat] && this.filtres[cat + ':' + cle] !== false; }

    // Remplace l'image (aperçu → carte complète) sans bouger la vue. Si la carte complète n'a pas la taille prévue,
    // l'échelle est corrigée pour garder la même largeur affichée.
    changerImage(image) {
      const w = image.naturalWidth, h = image.naturalHeight;
      if (w && h && (w !== this.IW || h !== this.IH)) { this.s *= this.IW / w; this.IW = w; this.IH = h; }
      this.img = image;
      this.sale = true;
    }

    ajuster() {
      const r = this.cv.parentElement.getBoundingClientRect();
      this.dpr = window.devicePixelRatio || 1;
      const minuscule = this.cv.width < 100 || this.cv.height < 100;   // créée dans un onglet ou une fenêtre cachée
      this.cv.width = Math.max(1, Math.round(r.width * this.dpr));
      this.cv.height = Math.max(1, Math.round(r.height * this.dpr));
      if (!this._cadree || (minuscule && this.cv.width >= 100 && this.cv.height >= 100)) { this._cadree = true; this.cadrer(); }
      this.sale = true;
    }

    cadrer() {
      this.s = Math.min(this.cv.width / this.IW, this.cv.height / this.IH);
      this.ox = (this.cv.width - this.IW * this.s) / 2;
      this.oy = (this.cv.height - this.IH * this.s) / 2;
      this.sale = true;
    }

    versEcran(p) { return [this.ox + p.left * this.IW * this.s, this.oy + p.top * this.IH * this.s]; }
    versNorm(x, y) { return { left: (x - this.ox) / (this.IW * this.s), top: (y - this.oy) / (this.IH * this.s) }; }

    centrerSur(p) {
      this.ox = this.cv.width / 2 - p.left * this.IW * this.s;
      this.oy = this.cv.height / 2 - p.top * this.IH * this.s;
      this.sale = true;
    }

    zoomer(f, x, y) {
      const n = this.versNorm(x, y);
      const sMin = Math.min(this.cv.width / this.IW, this.cv.height / this.IH) * 0.7;
      this.s = Math.min(1.5, Math.max(sMin, this.s * f));
      this.ox = x - n.left * this.IW * this.s;
      this.oy = y - n.top * this.IH * this.s;
      this.sale = true;
    }

    // Texte de l'icône sous le pointeur (coordonnées écran en pixels CSS), ou null.
    _texteSous(xCss, yCss) {
      const d = this.dpr, x = xCss * d, y = yCss * d;
      const taille = Math.max(14, Math.min(30, this.IW * this.s / d / 110)) * d;
      const rayon = taille / 2 + 3 * d;
      let best = null, dmin = rayon;
      const tester = (p, texte) => {
        const [px, py] = this.versEcran(p), dist = Math.hypot(px - x, py - y);
        if (dist < dmin) { dmin = dist; best = texte; }
      };
      for (const r of this.couches.resources) {
        if (this.visible(r.category, r.key)) tester(r.point, r.name);
      }
      if (this.calques.animals) {
        for (const { z, c: ct, especes } of this.zonesIA) {
          const vues = especes.filter(e => this.visible('animals', e));
          const liste = z.configs.map(c => `${c.name} ×${c.maximum} · ${Math.round(c.respawnSeconds / 60)} min`).join(', ');
          vues.forEach((e, i) => tester({ left: ct.left + (i - (vues.length - 1) / 2) * 0.004, top: ct.top }, `Zone de spawn IA : ${liste}`));
        }
      }
      for (const a of this.amis) tester(a.point, a.info);
      return best;
    }

    _montrerSurvol(e) {
      const texte = this._texteSous(e.offsetX, e.offsetY);
      this.bulle.style.display = texte ? 'block' : 'none';
      if (!texte) return;
      this.bulle.textContent = texte;
      this.bulle.style.left = (e.clientX + 14) + 'px';
      this.bulle.style.top = (e.clientY + 14) + 'px';
    }

    _evenements() {
      const cv = this.cv;
      cv.addEventListener('wheel', e => {
        e.preventDefault();
        this.zoomer(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.offsetX * this.dpr, e.offsetY * this.dpr);
      }, { passive: false });
      let glisse = null;
      cv.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;   // clic droit : réservé à la suppression d'un point (contextmenu)
        glisse = { x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy, bouge: false };
        this.bulle.style.display = 'none';
        cv.setPointerCapture(e.pointerId);
      });
      cv.addEventListener('pointerleave', () => { this.bulle.style.display = 'none'; });
      cv.addEventListener('pointermove', e => {
        if (!glisse) { this._montrerSurvol(e); return; }
        this.bulle.style.display = 'none';
        const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
        if (Math.abs(dx) + Math.abs(dy) > 4 && !glisse.bouge) {
          glisse.bouge = true;
          if (this.onDeplacementManuel) this.onDeplacementManuel();
        }
        if (glisse.bouge) {
          this.ox = glisse.ox + dx * this.dpr;
          this.oy = glisse.oy + dy * this.dpr;
          this.sale = true;
        }
      });
      cv.addEventListener('contextmenu', e => {
        e.preventDefault();
        if (this.onClicDroit) this.onClicDroit(e.offsetX * this.dpr, e.offsetY * this.dpr);
      });
      cv.addEventListener('pointerup', e => {
        if (glisse && !glisse.bouge && this.onClic) {
          this.onClic(this.versNorm(e.offsetX * this.dpr, e.offsetY * this.dpr));
        }
        glisse = null;
      });
    }

    _chemin(points, fermer) {
      const g = this.ctx;
      g.beginPath();
      points.forEach((p, i) => { const [x, y] = this.versEcran(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      if (fermer) g.closePath();
    }

    _texte(txt, p, couleur, taille, decalY) {
      const g = this.ctx, [x, y] = this.versEcran(p);
      g.font = `600 ${Math.round(taille * this.dpr)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 3 * this.dpr;
      g.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      const yy = y + (decalY || 0) * this.dpr;
      g.strokeText(txt, x, yy);
      g.fillStyle = couleur;
      g.fillText(txt, x, yy);
    }

    // Icône centrée sur un point (pastille colorée si l'icône manque).
    _icone(cle, p, taille, couleur) {
      const g = this.ctx, [x, y] = this.versEcran(p), t = taille * this.dpr, img = this.icones.get(cle);
      if (img) {
        g.drawImage(img, x - t / 2, y - t / 2, t, t);
      } else {
        g.beginPath();
        g.arc(x, y, t / 4, 0, Math.PI * 2);
        g.fillStyle = couleur;
        g.fill();
      }
    }

    dessiner() {
      this.sale = false;
      const g = this.ctx, d = this.dpr, c = this.couches, k = this.calques;
      const largeurAffichee = this.IW * this.s / d;
      const tailleIcone = Math.max(14, Math.min(30, largeurAffichee / 110));
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#071014';
      g.fillRect(0, 0, this.cv.width, this.cv.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(this.img, this.ox, this.oy, this.IW * this.s, this.IH * this.s);

      // Zones de spawn des animaux (gérées par le jeu) : contour pointillé + icône de l'espèce.
      // Elles suivent les mêmes filtres que les points d'animaux.
      if (k.animals) {
        g.setLineDash([6 * d, 4 * d]);
        for (const { z, especes } of this.zonesIA) {
          if (!especes.some(e => this.visible('animals', e))) continue;
          this._chemin(z.points, true);
          g.fillStyle = 'rgba(255, 80, 80, 0.10)';
          g.fill();
          g.strokeStyle = '#ff6060';
          g.lineWidth = 1.5 * d;
          g.stroke();
        }
        g.setLineDash([]);
      }

      for (const z of c.zones) {
        if (!k[z.kind]) continue;
        const st = STYLES[z.kind];
        this._chemin(z.points, true);
        g.fillStyle = st.fond;
        g.fill();
        g.strokeStyle = st.trait;
        g.lineWidth = st.epaisseur * d;
        g.stroke();
      }

      if (k.routes) {
        g.strokeStyle = 'rgba(214, 180, 120, 0.85)';
        g.lineWidth = 2 * d;
        g.setLineDash([8 * d, 5 * d]);
        for (const r of c.routes) { this._chemin(r.points, false); g.stroke(); }
        g.setLineDash([]);
      }

      // Noms des zones en blanc gras (migrations plus grosses) ; les petites zones ne s'affichent qu'en gros plan.
      if (k.noms && largeurAffichee > 1100) {
        for (const z of c.zones) {
          if (!k[z.kind]) continue;
          if (z.kind !== 'migration' && largeurAffichee < 2200) continue;
          if (/^Swamp Spawner/.test(z.name) && largeurAffichee < 4000) continue;
          this._texte(z.name, this.centres.get(z.id), '#ffffff', STYLES[z.kind].nom);
        }
      }
      if (k.water) {
        for (const w of c.waterLabels) this._texte(w.name.replace(/<br>/gi, ' '), w.point, '#8fd3ff', 11);
      }

      if (k.animals) {
        for (const { z, c: ct, especes } of this.zonesIA) {
          const vues = especes.filter(e => this.visible('animals', e));
          vues.forEach((e, i) => this._icone(ICONE_IA[e] || e, { left: ct.left + (i - (vues.length - 1) / 2) * 0.004, top: ct.top }, tailleIcone, COULEURS_RESSOURCES.ia));
          if (vues.length && largeurAffichee > 2500) {
            const txt = z.configs.map(x => `${x.name} ×${x.maximum} · ${Math.round(x.respawnSeconds / 60)} min`).join(', ');
            this._texte(txt, ct, '#ffb0b0', 10, tailleIcone * 0.85);
          }
        }
      }

      for (const r of c.resources) {
        if (!this.visible(r.category, r.key)) continue;
        this._icone(r.iconKey, r.point, tailleIcone, COULEURS_RESSOURCES[r.category]);
        if (largeurAffichee > 4500) this._texte(r.name, r.point, COULEURS_RESSOURCES[r.category], 10, tailleIcone * 0.8);
      }


      // Trajets des amis (trait plein, couleur de chaque ami), sans coupure même après un long saut (le TAB n'est lu que par moments).
      if (k.tracesAmis) {
        g.lineJoin = 'round';
        for (const a of this.amis) {
          if (a.trace.length < 2) continue;
          g.beginPath();
          a.trace.forEach((p, i) => { const [x, y] = this.versEcran(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
          // Bordure sombre puis trait plein de la couleur de l'ami (mon trajet, lui, est en tirets).
          g.globalAlpha = a.vieux ? 0.35 : 0.85;
          g.strokeStyle = 'rgba(7, 16, 20, 0.8)';
          g.lineWidth = 5 * d;
          g.stroke();
          g.strokeStyle = a.couleur;
          g.lineWidth = 2.5 * d;
          g.stroke();
          g.globalAlpha = 1;
        }
      }

      // Marqueurs de joueurs : taille pleine en gros plan, réduite (jusqu'à 60 %) quand on dézoome.
      const echelle = Math.max(0.6, Math.min(1, largeurAffichee / 3000));

      // Mon trajet en tirets (ma couleur, bordure sombre), par-dessus ceux des amis : toujours visible et
      // reconnaissable quand on marche ensemble, même si un ami a une couleur proche.
      // Rendu d'origine en gros plan ; dézoomé, trait coloré un peu plus épais et bordure plus fine pour rester lisible.
      if (k.trace && this.trace.length > 1) {
        const t = (1 - echelle) / 0.4;   // 0 en gros plan (réglage d'origine) → 1 tout dézoomé
        const ep = 2.5 + 0.5 * t;        // trait coloré : 2,5 px → 3 px
        const bord = 2.5 - 1 * t;        // bordure sombre plus discrète dézoomé : 2,5 px → 1,5 px
        this._chemin(this.trace, false);
        g.lineJoin = 'round';
        g.strokeStyle = 'rgba(7, 16, 20, 0.8)';
        g.lineWidth = (ep + bord) * d;
        g.stroke();
        g.setLineDash([7 * d, 4 * d]);
        g.strokeStyle = rgba(this.couleurMoi, 0.9);
        g.lineWidth = ep * d;
        g.stroke();
        g.setLineDash([]);
      }
      if (this.joueur) {
        const [x, y] = this.versEcran(this.joueur);
        // Halo bien visible (sous les amis), anneau bordé de sombre, puis point central par-dessus.
        const rh = Math.max(10, 13 * echelle);
        g.beginPath();
        g.arc(x, y, rh * d, 0, Math.PI * 2);
        g.fillStyle = rgba(this.couleurMoi, 0.3);
        g.fill();
        g.lineWidth = 3.5 * d;
        g.strokeStyle = 'rgba(7, 16, 20, 0.7)';
        g.stroke();
        g.lineWidth = 2 * d;
        g.strokeStyle = this.couleurMoi;
        g.stroke();
        if (this.cap != null) {
          g.save();
          g.translate(x, y);
          g.rotate(this.cap);
          g.beginPath();
          g.moveTo((rh + 13) * d, 0); g.lineTo((rh + 2) * d, -7 * d); g.lineTo((rh + 2) * d, 7 * d);
          g.closePath();
          g.fillStyle = this.couleurMoi;
          g.fill();
          g.restore();
        }
      }

      for (const a of this.amis) {
        const [x, y] = this.versEcran(a.point);
        g.globalAlpha = a.vieux ? 0.45 : 1;
        g.beginPath();
        g.arc(x, y, 7 * (0.7 + 0.3 * echelle) * d, 0, Math.PI * 2);
        g.fillStyle = a.couleur;
        g.fill();
        g.lineWidth = 2.5 * d;
        g.strokeStyle = '#ffffff';
        g.stroke();
        this._texte(a.nom, a.point, a.couleur, 12, -16 * echelle - 2);
        g.globalAlpha = 1;
      }

      if (this.joueur) {
        const [x, y] = this.versEcran(this.joueur);
        g.beginPath();
        g.arc(x, y, Math.max(5.5, 6.5 * echelle) * d, 0, Math.PI * 2);
        g.fillStyle = this.couleurMoi;
        g.fill();
        g.lineWidth = 2.5 * d;
        g.strokeStyle = '#ffffff';
        g.stroke();
        this._texte('Moi', this.joueur, this.couleurMoi, 12, Math.max(10, 13 * echelle) + 12);
      }
    }
  }

  Carte.especeIA = especeIA;
  Carte.ICONE_IA = ICONE_IA;
  global.CarteGateway = Carte;
})(window);
