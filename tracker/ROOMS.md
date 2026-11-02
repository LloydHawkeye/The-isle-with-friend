# Rooms privées

Partage de position entre amis sur la carte. Le serveur est `outils\serveur-rooms.py` (Python 3, aucune installation).
Il remplace `serveur-local.ps1` : il sert aussi le tracker.

## Côté hôte (une seule personne)

```
python outils\serveur-rooms.py
```

Ouvre ensuite http://localhost:8765/tracker/ , choisis un pseudo et une couleur, puis **Créer une room**.
Envoie le code (ou le bouton **Copier le lien**) à tes amis.

## Rendre le serveur joignable par tes amis

Le serveur n'écoute que sur ta machine. Pour qu'il soit joignable depuis Internet, lance un tunnel dans un second terminal, par exemple :

```
cloudflared tunnel --url http://localhost:8765
```

Il affiche une adresse `https://….trycloudflare.com`. **Ouvre le tracker avec cette adresse** (…/tracker/) avant de créer la room :
le lien copié reprend l'adresse de la page, donc il fonctionnera chez tes amis.
Sur un même réseau local, `--ouvert` suffit (adresse `http://<ip-du-pc>:8765/tracker/`).

## Côté amis

Ils ouvrent le lien, choisissent un pseudo, cliquent **Rejoindre**. Chacun garde son propre tracker (capture du jeu, Ctrl+V des coordonnées…) :
dès qu'une position est lue ou collée, elle est envoyée à la room.

## Ce qui est partagé, et la sécurité

- Seulement : pseudo, couleur, latitude/longitude/altitude. Rien d'autre (ni capture, ni croissance, ni conditions Prime).
- Le code (8 caractères, ~40 bits) est le seul accès : ne le publie pas. Les essais de codes inconnus sont limités.
- Chaque appareil a un identifiant secret : personne ne peut se faire passer pour un autre membre.
- « Partager ma position » décoché : ta position disparaît chez les autres.
- Tout est en mémoire : quand le serveur s'arrête, les rooms disparaissent. 16 membres maximum par room.
- Sans HTTPS (réseau local en `http://`), les positions circulent en clair : utilise un tunnel HTTPS pour Internet.
