# Régimes vérifiés en jeu

Le site evrimaquickguide.com est parfois incomplet ou périmé. Pour chaque dino, on relève la liste « Preferred Food » du TAB en jeu, en faisant défiler la liste jusqu'en bas, et on corrige `tracker/js/regimes.js`.

Mettre à jour cette liste à chaque relevé.

Attention : le TAB peut afficher une mauvaise liste (vu sur le Triceratops). Si un relevé paraît bizarre, refaire la capture plus tard ou après avoir rouvert le TAB.

La liste dépend aussi de la croissance : le Sanctuary Mushroom ne sert qu'aux petits, et disparaît du régime passé un certain pourcentage. D'autres aliments changent aussi : le Kentrosaurus n'a pas la même liste à 25 % et à 50 % (5 aliments ajoutés, 6 retirés). Le tracker peut garder plusieurs relevés par dino, chacun avec sa croissance (`croissance` et `autresReleves` dans `regimes.js`). Il prend celui le plus proche de ta croissance lue dans le TAB, et refiltre la carte quand ça change. Pour un nouveau relevé, donner la croissance de la capture. À comparer avec une capture adulte : **Beipiaosaurus, Diabloceratops, Hypsilophodon, Gallimimus** (listes plus courtes que sur le site). À refaire petit sur la version officielle : **Oviraptor** (son seul relevé petit vient du Hordetest, voir plus bas).

## Vérifiés dans le TAB

| Dino | Date | Remarque |
|---|---|---|
| Stegosaurus | 2026-11-14 | Le site en oubliait beaucoup. |
| Pachycephalosaurus | 2026-11-14 | Identique au site. Trillium tombait entre les deux captures : gardé. |
| Troodon | 2026-11-15 | Le site oubliait la Seaturtle. |
| Triceratops | 2026-11-14 | Identique au site. Un premier relevé montrait une liste plus courte : bug du jeu. |
| Beipiaosaurus | 2026-11-15 | Liste plus courte que sur le site. Sanctuary Mushroom ajouté (sans nutriment). |
| Omniraptor | 2026-11-16 | Identique au site. |
| Carnotaurus | 2026-11-17 | Identique au site. |
| Tyrannosaurus | 2026-11-18 | Identique au site. |
| Diabloceratops | 2026-11-19 | Plus court que le site (sans Horned Melon, Sumac, Chanterelle, Crimson Apollan). Sanctuary Mushroom ajouté. |
| Hypsilophodon | 2026-11-19 | Marigold en plus, sans Horned Melon, Sumac, Chanterelle. Sanctuary Mushroom ajouté. |
| Kentrosaurus | 2026-11-21 | Deux relevés gardés : à 25 % (19/11) et à 50 % (21/11). À 50 % : Jackfruit, Fiddlehead, Trillium, Crimson Apollan, Papaya à la place de Variegated Orange, Agave, Sunchoke, Cashew, Pumpkin, Sanctuary Mushroom. |
| Allosaurus | 2026-11-19 | Identique au site. |
| Ceratosaurus | 2026-11-19 | Identique au site. |
| Dilophosaurus | 2026-11-19 | Identique au site. |
| Pteranodon | 2026-11-19 | Identique au site. |
| Gallimimus | 2026-11-22 | Relevé petit (Sanctuary Mushroom présent). Sans Mountain Ash, Radish Flower, Fireweed, Radish Root, Violet Apollan du site ; Cashew en γ. |
| Tenontosaurus | 2026-11-20 | α, β, γ identiques au site. Haut de la liste non capturé : Horned Melon (sans nutriment) gardé d'après le site. |
| Oviraptor | 2026-11-24 | Sorti officiellement. Liste principale relevée à 69 % (confirmée en partie par un ami à 75 %). Un relevé plus petit du même jour, croissance non notée, avait 7 aliments de moins (voir « Oviraptor, relevé plus petit » plus bas). Le relevé petit du Hordetest (20/11) diffère encore plus : même changement que le Kentrosaurus entre 25 % et 50 %. |

## Encore d'après le site uniquement

**Herbivores** : Dryosaurus, Maiasaura

**Omnivores** : aucun

**Carnivores** : Austroraptor, Deinosuchus, Herrerasaurus

## Pas dans le tracker

Espèces encore en Hordetest ou « coming soon » sur le site : Baryonyx.

### En attente (croissance à connaître)

**Oviraptor, relevé plus petit**, le 2026-11-24 sur la version officielle (sans Sanctuary Mushroom). Mêmes aliments que la liste à 69 %, sans Horned Melon, Mountain Ash, Sumac, Chanterelle, Radish Flower, Radish Root ni Violet Apollan. Dès que sa croissance est connue, l'ajouter à l'Oviraptor en `autresReleves` :

```js
{ croissance: 0.5,   // à remplacer par la croissance de la capture
  alpha: ['Boar', 'Crab', 'Herrerasaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Azure Apollan K-Trifolium', 'Schooling Fish',
    'Mango', 'Marigold', 'Banana', 'Jackfruit'],
  beta: ['Bullfrog', 'Compsognathus', 'Deer', 'Rabbit', 'Fireweed', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium'],
  gamma: ['Psittacosaurus', 'Gallimimus', 'Maiasaura', 'Russula', 'Coconut', 'Papaya', 'Brazilnuts'] },
```

### En attente (relevés sur le Hordetest)

À n'intégrer dans `tracker/js/regimes.js` que quand l'espèce arrive dans Evrima stable, et après avoir revérifié le TAB à ce moment-là.

**Oviraptor petit**, relevé sur le Hordetest le 2026-11-20 (Sanctuary Mushroom présent). L'Oviraptor est sorti le 2026-11-24 et son relevé de la version officielle, fait plus grand, est dans `regimes.js`. Si un relevé petit sur la version officielle redonne cette liste, l'ajouter à l'Oviraptor en `autresReleves`, avec la croissance des deux captures (champ `croissance`) :

```js
{ croissance: 0.25,   // à remplacer par la croissance de la capture
  alpha: ['Boar', 'Crab', 'Herrerasaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Azure Apollan K-Trifolium', 'Schooling Fish',
    'Mango', 'Variegated Orange', 'Marigold', 'Mountain Ash'],
  beta: ['Bullfrog', 'Compsognathus', 'Deer', 'Rabbit', 'Fireweed', 'Agave', 'Sunchoke Flowers', 'Radish Flower'],
  gamma: ['Psittacosaurus', 'Gallimimus', 'Maiasaura', 'Russula', 'Coconut', 'Cashew', 'Pumpkin', 'Radish Root',
    'Violet Apollan K-Trifolium'],
  autres: ['Sanctuary Mushroom'] },
```

**Baryonyx**, relevé le 2026-11-20 (carnivore) :

```js
Baryonyx: { regime: 'carnivore',
  alpha: ['Stegosaurus', 'Kentrosaurus', 'Tenontosaurus', 'Boar'],
  beta: ['Diabloceratops', 'Triceratops', 'Deer'],
  gamma: ['Dryosaurus', 'Maiasaura', 'Goat'] },
```

Il faudra aussi ajouter `'Baryonyx': A(null)` dans `ALIMENTS` (comme proie, si d'autres dinos le mangent).
