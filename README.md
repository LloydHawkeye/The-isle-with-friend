# Isle with friends

Carte interactive de **The Isle: Evrima** (carte Gateway) pour jouer avec des amis : chacun voit la position des autres en temps réel grâce à des **rooms privées**.

Outil de fan, non officiel, sans lien avec les développeurs du jeu.

## Fonctions

- **Carte Gateway** : zones de migration, de patrouille et sanctuaires, points d'eau, routes, animaux, plantes, sel et gastrolithes, avec filtres.
- **Rooms privées** : partage de position entre amis via un code de room. Pseudo et couleur au choix, pastille « Moi » bien visible, positions des amis mises à jour en direct.
- **Position** : lue sur la fenêtre du jeu partagée (OCR du TAB / Status Report) ou collée depuis le jeu (Ctrl+V). L'onglet STATUS REPORT est reconnu à sa forme, quelle que soit la couleur de l'interface. S'il ne l'est pas (TAB ouvert mais « En attente du TAB ») : clic sur cette pastille, puis clic sur l'onglet dans l'image (Réglages → « TAB ouvert mais pas reconnu ? »). Le tracker l'apprend et s'en souvient.
- **Pas de fausse position** : une position impossible depuis la précédente (un chiffre mal lu, un « - » perdu : des centaines de mètres en une image) n'arrive ni sur la carte ni chez les amis. Elle est écartée, ou corrigée quand un seul chiffre ambigu (ou le signe) suffit à retomber près de la dernière position. **Nouveau dino apparu ailleurs : clic sur « Nettoyer map »**, sinon la nouvelle position reste écartée (pastille orange « Position écartée » : un clic dessus la prend quand même).
- **Suivi de vie** : croissance, conditions Prime, zones visitées, statuts, trajet, export.

## Installation

Prérequis : Windows, Python 3.9+ (rien d'autre à installer pour le serveur), un navigateur récent, et [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-apps/) pour jouer avec des amis.

`Lancer rooms.bat` vérifie Python et cloudflared au démarrage : s'il en manque un, il propose de l'installer automatiquement avec winget (Windows peut demander une autorisation). À la main, ce serait :

```
winget install Python.Python.3.12
winget install Cloudflare.cloudflared
```

Les données de carte (images, icônes, couches) sont déjà dans `tracker/donnees/`. Pour les régénérer depuis la source :

```
powershell -ExecutionPolicy Bypass -File outils\telecharger-sources.ps1
powershell -ExecutionPolicy Bypass -File outils\generer-donnees.ps1
```

L'aperçu léger de la carte (`GatewayMap-apercu.webp`, affiché chez les amis le temps que la carte complète arrive) demande Pillow : `pip install pillow`.

## Utilisation

Un seul membre du groupe (l'hôte) lance le serveur :

1. Double-clic sur **`Lancer rooms.bat`**. Il démarre le tunnel Internet et le serveur, ouvre le tracker sur ton PC (`localhost`) et copie l'adresse publique à partager. Chaque lancement est une nouvelle session : seuls ton pseudo et ta couleur sont retenus.
2. Dans le tracker, choisir un pseudo et une couleur, **Créer une room**, **Copier le lien** (ou glisser le lien affiché dans Discord), puis l'envoyer aux amis. Ils le rejoignent avec leur propre pseudo.
3. Pour tout arrêter : **Entrée** dans la fenêtre noire. **`Arreter rooms.bat`** coupe tout si la fenêtre a été fermée par la croix.

Chaque lancement donne une nouvelle adresse et une nouvelle room. Détails et notes de sécurité : [tracker/ROOMS.md](tracker/ROOMS.md).

## Confidentialité

Seuls le pseudo, la couleur, les coordonnées et le trajet récent (1 500 points au plus) sont envoyés, et uniquement aux personnes qui ont le code de la room. Les rooms sont gardées en mémoire par le serveur et disparaissent à son arrêt. La capture d'écran du jeu reste dans ton navigateur : elle n'est jamais envoyée.

## Structure

| Dossier | Contenu |
|---|---|
| `tracker/` | Application web (HTML, JS), sans dépendance |
| `outils/` | Serveur de rooms (Python), lanceurs et scripts de préparation des données |
| `travail/` | Sources téléchargées, captures de référence et notes de calibration |
| `Lancer rooms.bat`, `Arreter rooms.bat` | Démarrage et arrêt simplifiés |

## Crédits et licences

- Code de ce dépôt : [MIT](LICENSE).
- Données de carte (texture, couches, icônes) : instantané du projet [klong-dev/IsleLiveMap](https://github.com/klong-dev/IsleLiveMap) (MIT), lui-même issu de myislemap.com. Dépôt à usage privé (sauvegarde) : ne pas le rendre public sans vérifier les droits sur ces fichiers.
- Régimes des espèces : d'après evrimaquickguide.com, corrigés avec le TAB du jeu (liste des dinos vérifiés : [REGIMES-VERIFIES.md](REGIMES-VERIFIES.md)).
- *The Isle* et ses éléments (nom, visuels, interface) appartiennent à leurs ayants droit.
