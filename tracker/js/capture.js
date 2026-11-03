/* Capture de la fenêtre du jeu (partage d'écran du navigateur) : une image toutes les 125 ms, copiée dans une toile. */
(function (global) {
  'use strict';
  const { $, el, alerte } = global.IsleOutils;

  // surImage(ctx, w, h) : appelé pour chaque image copiée dans la toile.
  function creer(surImage) {
    let flux = null, capteur = null, video = null, minuteur = null, intervalle = null, occupe = false;
    const toile = document.createElement('canvas');
    const ctx = toile.getContext('2d', { willReadFrequently: true });

    async function lireImage() {
      let source, w, h, bmp = null;
      if (capteur) {
        bmp = await capteur.grabFrame();
        source = bmp; w = bmp.width; h = bmp.height;
      } else {
        source = video; w = video.videoWidth; h = video.videoHeight;
      }
      if (!w || !h) return;
      if (toile.width !== w || toile.height !== h) { toile.width = w; toile.height = h; }
      ctx.drawImage(source, 0, 0);
      if (bmp) bmp.close();
      surImage(ctx, w, h);
    }

    async function tic() {
      if (occupe || !flux) return;
      occupe = true;
      try { await lireImage(); } catch (e) { /* image pas encore disponible */ }
      occupe = false;
    }

    async function demarrer() {
      try {
        flux = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
      } catch (e) {
        alerte('Partage annulé ou refusé.', 'info');
        return;
      }
      const piste = flux.getVideoTracks()[0];
      piste.addEventListener('ended', arreter);
      if ('ImageCapture' in window) {
        capteur = new ImageCapture(piste);
      } else {
        video = el('video', { muted: true });
        video.srcObject = flux;
        await video.play();
      }
      // Minuteur dans un worker : le navigateur le ralentit beaucoup moins quand la page est en arrière-plan.
      try {
        const code = 'let t;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}';
        minuteur = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
        minuteur.onmessage = tic;
        minuteur.postMessage(125);
      } catch (e) {
        intervalle = setInterval(tic, 125);
      }
      $('btnCapture').textContent = 'Arrêter le partage';
      $('etatCapture').textContent = 'Fenêtre partagée';
      $('etatCapture').className = 'pastille ok';
    }

    function arreter() {
      if (minuteur) { minuteur.terminate(); minuteur = null; }
      clearInterval(intervalle);
      if (flux) flux.getTracks().forEach(t => t.stop());
      flux = null; capteur = null; video = null;
      $('btnCapture').textContent = 'Partager la fenêtre du jeu';
      $('etatCapture').textContent = 'Capture arrêtée';
      $('etatCapture').className = 'pastille';
      $('etatTab').textContent = '—';
      $('etatTab').className = 'pastille';
    }

    return { demarrer, arreter, get actif() { return !!flux; }, toile, ctx };
  }

  global.IsleCapture = { creer };
})(window);
