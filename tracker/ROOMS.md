# Rooms privées

Partage de position entre amis sur la carte. Le serveur est `outils\serveur-rooms.py` (Python 3, aucune installation).
Il sert aussi le tracker (pas besoin d'un autre serveur).

## Côté hôte (une seule personne)

```
python outils\serveur-rooms.py
```

Ouvre ensuite http://localhost:8765/tracker/ , choisis un pseudo et une couleur, puis **Créer une room**.
Envoie le code (ou le bouton **Copier le lien**) à tes amis.

## Rendre le serveur joignable par tes amis

Le serveur n'écoute que sur ta machine. Pour qu'il soit joignable depuis Internet, lance un tunnel dans un second terminal, par exemple :

```
cloudflared tunnel --url http://127.0.0.1:8765
```

Il affiche une adresse `https://….trycloudflare.com`. Avec `Lancer rooms.bat`, tout est automatique : tu ouvres le tracker en `localhost` (ton pseudo et ta couleur y sont retenus, contrairement à l'adresse du tunnel qui change à chaque lancement) et « Copier le lien » donne l'adresse publique grâce à l'option `--public-url`.
À la main : `python outils\serveur-rooms.py --public-url https://….trycloudflare.com`.
Sur un même réseau local, `--ouvert` suffit (adresse `http://<ip-du-pc>:8765/tracker/`).

## Côté amis

Ils ouvrent le lien, choisissent un pseudo, cliquent **Rejoindre**. Chacun garde son propre tracker (capture du jeu, Ctrl+V des coordonnées…) :
dès qu'une position est lue ou collée, elle est envoyée à la room.

## Ce qui est partagé, et la sécurité

- Seulement : pseudo, couleur, latitude/longitude/altitude et ton trajet récent (1 500 points au plus, un point tous les ~250 unités). Rien d'autre (ni capture, ni croissance, ni conditions Prime).
- Les amis voient ton trajet à partir du moment où tu rejoins la room. « Nouvelle vie » le remet à zéro chez eux.
- Le code (8 caractères, ~40 bits) est le seul accès : ne le publie pas. Les essais de codes inconnus sont limités.
- Chaque appareil a un identifiant secret : personne ne peut se faire passer pour un autre membre.
- « Partager ma position » décoché : ta position et ton trajet disparaissent chez les autres.
- Tout est en mémoire : quand le serveur s'arrête, les rooms disparaissent. 16 membres maximum par room.
- Sans HTTPS (réseau local en `http://`), les positions circulent en clair : utilise un tunnel HTTPS pour Internet.
