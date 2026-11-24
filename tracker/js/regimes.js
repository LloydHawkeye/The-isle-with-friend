/* Régimes des espèces jouables d'Evrima, d'après evrimaquickguide.com (fiches « Quick facts », relevées le 2026-11-01).
 * Les noms d'aliments sont ceux affichés dans « Preferred Food » du TAB.
 * ALIMENTS : nom du jeu -> { cle de la carte (null si absent de la carte), cat : 'animals' | 'plants' | null }. */
(function (global) {
  'use strict';

  const A = cle => ({ cle, cat: cle ? 'animals' : null });
  const P = cle => ({ cle, cat: cle ? 'plants' : null });
  const ALIMENTS = {
    // Animaux et dinosaures IA présents sur la carte
    'Boar': A('boar'), 'Deer': A('deer'), 'Chicken': A('chicken'), 'Goat': A('goat'), 'Rabbit': A('rabbit'),
    'Crab': A('crab'), 'Schooling Fish': A('fish'), 'Elite Fish': A('fish'), 'Bullfrog': A('frog'),
    'Seaturtle': A('turtle'), 'Sea Turtle': A('turtle'), 'Gallimimus': A('galli'), 'Psittacosaurus': A('taco'), 'Dryosaurus': A('dryo'), 'Deinosuchus': A('deino'),
    // Proies sans repère sur la carte (joueurs ou créatures absentes des données)
    'Clam': A(null), 'Compsognathus': A(null), 'Pterodactylus': A(null),
    'Tenontosaurus': A(null), 'Herrerasaurus': A(null), 'Ceratosaurus': A(null), 'Diabloceratops': A(null), 'Carnotaurus': A(null),
    'Hypsilophodon': A(null), 'Maiasaura': A(null), 'Pachycephalosaurus': A(null), 'Stegosaurus': A(null), 'Triceratops': A(null),
    'Troodon': A(null), 'Tyrannosaurus': A(null), 'Beipiaosaurus': A(null), 'Omniraptor': A(null), 'Pteranodon': A(null),
    'Dilophosaurus': A(null), 'Allosaurus': A(null), 'Kentrosaurus': A(null), 'Austroraptor': A(null), 'Oviraptor': A(null),
    // Plantes
    'Horned Melon': P('melon'), 'Azure Apollan K-Trifolium': P('azureapol'), 'Crimson Apollan K-Trifolium': P('crimapol'),
    'Violet Apollan K-Trifolium': P('violetapol'), 'Mango': P('mango'), 'Mountain Ash': P('ash'), 'Sumac': P('sumac'),
    'Chanterelle Mushroom': P('chanterelle'), 'Fireweed': P('fireweed'), 'Radish Flower': P('radish'), 'Radish Root': P('radish'),
    'Russula': P('russula'), 'Coconut': P('coconut'), 'Variegated Orange': P('orange'), 'Marigold': P('marigold'),
    'Red Currant': P('redcurrant'), 'Agave': P('agave'), 'Sunchoke Flowers': P('sunchoke'), 'Wild Potato Root': P('potato'),
    'Wild Potato Vine': P('potatovine'), 'Cashew': P('cashew'), 'Pumpkin': P('pumpkin'), 'Banana': P('banana'),
    'Jackfruit': P('jackfruit'), 'Fiddlehead': P('fiddlehead'), 'Trillium': P('trillium'), 'Papaya': P('papaya'),
    'Brazilnuts': P(null), 'Sanctuary Mushroom': P(null),
  };


  // Aliments préférés de chaque espèce, rangés par nutriment comme sur les fiches : alpha (glucides), beta (protéines), gamma (lipides).
  // autres : listés sans nutriment (Tenontosaurus : le Horned Melon donne des spasmes ; Sanctuary Mushroom des petits).
  const ESPECES = {
    // Herbivores
    // Relevé dans le TAB du jeu le 2026-11-19 (plus court que le site ; Sanctuary Mushroom sans nutriment).
    Diabloceratops: { regime: 'herbivore',
      alpha: ['Mountain Ash', 'Azure Apollan K-Trifolium', 'Mango'],
      beta: ['Radish Flower', 'Fireweed'],
      gamma: ['Radish Root', 'Violet Apollan K-Trifolium', 'Russula', 'Coconut'],
      autres: ['Sanctuary Mushroom'] },
    Dryosaurus: { regime: 'herbivore',
      alpha: ['Horned Melon', 'Variegated Orange', 'Marigold', 'Red Currant', 'Azure Apollan K-Trifolium'],
      beta: ['Sumac', 'Chanterelle Mushroom', 'Crimson Apollan K-Trifolium', 'Agave', 'Sunchoke Flowers', 'Wild Potato Root'],
      gamma: ['Russula', 'Cashew', 'Pumpkin', 'Wild Potato Vine'] },
    // Relevé dans le TAB du jeu le 2026-11-19 (Marigold en plus, sans Horned Melon, Sumac, Chanterelle ; Sanctuary Mushroom sans nutriment).
    Hypsilophodon: { regime: 'herbivore',
      alpha: ['Azure Apollan K-Trifolium', 'Mango', 'Marigold', 'Banana', 'Jackfruit'],
      beta: ['Fireweed', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium'],
      gamma: ['Russula', 'Coconut', 'Papaya', 'Brazilnuts'],
      autres: ['Sanctuary Mushroom'] },
    // Relevés dans le TAB du jeu : à 50 % le 2026-11-21, à 25 % le 2026-11-19 (la liste change avec la croissance).
    Kentrosaurus: { regime: 'herbivore', croissance: 0.5,
      alpha: ['Mountain Ash', 'Marigold', 'Jackfruit', 'Azure Apollan K-Trifolium', 'Mango'],
      beta: ['Radish Flower', 'Fireweed', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium'],
      gamma: ['Radish Root', 'Violet Apollan K-Trifolium', 'Papaya', 'Russula', 'Coconut'],
      autresReleves: [
        { croissance: 0.25,
          alpha: ['Azure Apollan K-Trifolium', 'Mango', 'Variegated Orange', 'Marigold', 'Mountain Ash'],
          beta: ['Fireweed', 'Agave', 'Sunchoke Flowers', 'Radish Flower'],
          gamma: ['Russula', 'Coconut', 'Cashew', 'Pumpkin', 'Radish Root', 'Violet Apollan K-Trifolium'],
          autres: ['Sanctuary Mushroom'] },
      ] },
    Maiasaura: { regime: 'herbivore',
      alpha: ['Variegated Orange', 'Marigold', 'Mountain Ash', 'Red Currant', 'Azure Apollan K-Trifolium'],
      beta: ['Agave', 'Sunchoke Flowers', 'Radish Flower', 'Fireweed', 'Wild Potato Root', 'Crimson Apollan K-Trifolium'],
      gamma: ['Cashew', 'Pumpkin', 'Radish Root', 'Violet Apollan K-Trifolium', 'Wild Potato Vine'] },
    // Relevé dans le TAB du jeu le 2026-11-14 : identique au site (Trillium, entre les deux captures, gardé).
    Pachycephalosaurus: { regime: 'herbivore',
      alpha: ['Azure Apollan K-Trifolium', 'Mango', 'Variegated Orange', 'Marigold', 'Banana', 'Jackfruit'],
      beta: ['Fireweed', 'Agave', 'Sunchoke Flowers', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium'],
      gamma: ['Russula', 'Coconut', 'Cashew', 'Pumpkin', 'Papaya', 'Brazilnuts'] },
    // Relevé dans le TAB du jeu le 2026-11-14 (la fiche du site est incomplète).
    Stegosaurus: { regime: 'herbivore',
      alpha: ['Horned Melon', 'Mountain Ash', 'Marigold', 'Banana', 'Jackfruit'],
      beta: ['Sumac', 'Chanterelle Mushroom', 'Crimson Apollan K-Trifolium', 'Radish Flower', 'Fireweed', 'Fiddlehead', 'Trillium'],
      gamma: ['Russula', 'Radish Root', 'Violet Apollan K-Trifolium', 'Papaya', 'Brazilnuts'] },
    // Relevé dans le TAB du jeu le 2026-11-20 : α, β, γ identiques au site (haut de liste non capturé : Horned Melon gardé).
    Tenontosaurus: { regime: 'herbivore',
      alpha: ['Azure Apollan K-Trifolium', 'Mango', 'Marigold', 'Banana', 'Jackfruit', 'Red Currant'],
      beta: ['Fireweed', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium', 'Wild Potato Root'],
      gamma: ['Russula', 'Coconut', 'Papaya', 'Brazilnuts', 'Wild Potato Vine'],
      autres: ['Horned Melon'] },
    // Relevé dans le TAB du jeu le 2026-11-14 : identique au site (un premier relevé, bugué en jeu, montrait une liste plus courte).
    Triceratops: { regime: 'herbivore',
      alpha: ['Marigold', 'Banana', 'Jackfruit', 'Variegated Orange'],
      beta: ['Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium', 'Agave', 'Sunchoke Flowers'],
      gamma: ['Papaya', 'Brazilnuts', 'Cashew', 'Pumpkin'] },
    // Omnivores
    // Relevé dans le TAB du jeu le 2026-11-15 (le site en listait beaucoup plus ; Sanctuary Mushroom sans nutriment).
    Beipiaosaurus: { regime: 'omnivore',
      alpha: ['Mountain Ash', 'Crab', 'Schooling Fish', 'Red Currant', 'Azure Apollan K-Trifolium'],
      beta: ['Radish Flower', 'Bullfrog', 'Fireweed', 'Wild Potato Root', 'Crimson Apollan K-Trifolium'],
      gamma: ['Radish Root', 'Violet Apollan K-Trifolium', 'Wild Potato Vine'],
      autres: ['Sanctuary Mushroom'] },
    // Relevé dans le TAB du jeu le 2026-11-22, petit (Sanctuary Mushroom présent) : sans Mountain Ash, Radish Flower, Fireweed,
    // Radish Root ni Violet Apollan du site ; le Cashew y est un γ (le site le disait « non classé »).
    Gallimimus: { regime: 'omnivore',
      alpha: ['Variegated Orange', 'Crab', 'Marigold', 'Banana', 'Jackfruit'],
      beta: ['Agave', 'Bullfrog', 'Sunchoke Flowers', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium'],
      gamma: ['Cashew', 'Pumpkin', 'Papaya', 'Brazilnuts'],
      autres: ['Sanctuary Mushroom'] },
    // Relevé dans le TAB du jeu le 2026-11-24 à 69 % (version officielle). Un relevé plus petit du même jour, croissance non notée,
    // n'avait pas Horned Melon, Mountain Ash, Sumac, Chanterelle, Radish Flower, Radish Root ni Violet Apollan
    // (voir REGIMES-VERIFIES.md, à ajouter en autresReleves quand sa croissance sera connue).
    Oviraptor: { regime: 'omnivore', croissance: 0.69,
      alpha: ['Boar', 'Crab', 'Herrerasaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Horned Melon', 'Schooling Fish',
        'Azure Apollan K-Trifolium', 'Mango', 'Mountain Ash', 'Marigold', 'Banana', 'Jackfruit'],
      beta: ['Bullfrog', 'Compsognathus', 'Deer', 'Rabbit', 'Sumac', 'Chanterelle Mushroom', 'Crimson Apollan K-Trifolium',
        'Fireweed', 'Radish Flower', 'Fiddlehead', 'Trillium'],
      gamma: ['Psittacosaurus', 'Gallimimus', 'Maiasaura', 'Russula', 'Coconut', 'Radish Root', 'Violet Apollan K-Trifolium',
        'Papaya', 'Brazilnuts'] },
    // Carnivores
    // Relevé dans le TAB du jeu le 2026-11-19 : identique au site.
    Allosaurus: { regime: 'carnivore',
      alpha: ['Stegosaurus', 'Kentrosaurus', 'Tenontosaurus', 'Boar'],
      beta: ['Diabloceratops', 'Triceratops', 'Deer'],
      gamma: ['Dryosaurus', 'Maiasaura', 'Goat'] },
    Austroraptor: { regime: 'carnivore',
      alpha: ['Crab', 'Schooling Fish', 'Clam'],
      beta: ['Bullfrog', 'Chicken', 'Rabbit', 'Deinosuchus', 'Hypsilophodon'],
      gamma: ['Beipiaosaurus', 'Elite Fish', 'Psittacosaurus', 'Seaturtle'] },
    // Relevé dans le TAB du jeu le 2026-11-17 : identique au site.
    Carnotaurus: { regime: 'carnivore',
      alpha: ['Pachycephalosaurus', 'Tenontosaurus', 'Herrerasaurus', 'Boar'],
      beta: ['Omniraptor', 'Diabloceratops', 'Troodon', 'Deer'],
      gamma: ['Dryosaurus', 'Gallimimus', 'Maiasaura'] },
    // Relevé dans le TAB du jeu le 2026-11-19 : identique au site.
    Ceratosaurus: { regime: 'carnivore',
      alpha: ['Stegosaurus', 'Tenontosaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Kentrosaurus'],
      beta: ['Carnotaurus', 'Deinosuchus', 'Omniraptor', 'Diabloceratops', 'Deer'],
      gamma: ['Dilophosaurus', 'Beipiaosaurus', 'Goat'] },
    Deinosuchus: { regime: 'carnivore',
      alpha: ['Stegosaurus', 'Tenontosaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Kentrosaurus'],
      beta: ['Carnotaurus', 'Omniraptor', 'Diabloceratops', 'Deinosuchus', 'Troodon', 'Bullfrog'],
      gamma: ['Elite Fish', 'Gallimimus', 'Beipiaosaurus', 'Maiasaura', 'Sea Turtle'] },
    // Relevé dans le TAB du jeu le 2026-11-19 : identique au site.
    Dilophosaurus: { regime: 'carnivore',
      alpha: ['Boar', 'Tenontosaurus', 'Herrerasaurus', 'Ceratosaurus'],
      beta: ['Diabloceratops', 'Carnotaurus', 'Hypsilophodon', 'Deer', 'Chicken'],
      gamma: ['Gallimimus', 'Maiasaura', 'Goat', 'Seaturtle', 'Dryosaurus'] },
    Herrerasaurus: { regime: 'carnivore',
      alpha: ['Crab', 'Schooling Fish', 'Tenontosaurus', 'Pachycephalosaurus', 'Boar'],
      beta: ['Bullfrog', 'Omniraptor', 'Hypsilophodon', 'Chicken'],
      gamma: ['Dryosaurus', 'Pteranodon', 'Beipiaosaurus', 'Goat', 'Seaturtle', 'Gallimimus'] },
    // Relevé dans le TAB du jeu le 2026-11-16 : identique au site.
    Omniraptor: { regime: 'carnivore',
      alpha: ['Boar', 'Stegosaurus', 'Herrerasaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Kentrosaurus'],
      beta: ['Carnotaurus', 'Diabloceratops', 'Troodon', 'Deer', 'Rabbit'],
      gamma: ['Dryosaurus', 'Psittacosaurus', 'Gallimimus', 'Maiasaura'] },
    // Relevé dans le TAB du jeu le 2026-11-19 : identique au site.
    Pteranodon: { regime: 'carnivore',
      alpha: ['Schooling Fish', 'Crab', 'Clam'],
      beta: ['Chicken', 'Hypsilophodon', 'Bullfrog', 'Rabbit', 'Troodon'],
      gamma: ['Seaturtle', 'Psittacosaurus', 'Beipiaosaurus', 'Pterodactylus'] },
    // Relevé dans le TAB du jeu le 2026-11-15 (le site oubliait la Seaturtle).
    Troodon: { regime: 'carnivore',
      alpha: ['Stegosaurus', 'Crab', 'Pachycephalosaurus', 'Tenontosaurus', 'Kentrosaurus'],
      beta: ['Bullfrog', 'Chicken', 'Deer', 'Rabbit', 'Compsognathus', 'Hypsilophodon'],
      gamma: ['Goat', 'Seaturtle', 'Psittacosaurus', 'Dryosaurus', 'Pteranodon', 'Maiasaura'] },
    // Relevé dans le TAB du jeu le 2026-11-18 : identique au site.
    Tyrannosaurus: { regime: 'carnivore',
      alpha: ['Stegosaurus', 'Tenontosaurus', 'Pachycephalosaurus', 'Kentrosaurus', 'Boar', 'Crab'],
      beta: ['Diabloceratops', 'Triceratops', 'Hypsilophodon', 'Deer', 'Chicken', 'Rabbit'],
      gamma: ['Maiasaura', 'Gallimimus', 'Dryosaurus', 'Beipiaosaurus', 'Goat', 'Psittacosaurus', 'Seaturtle'] },
    // Espèces encore en Hordetest (bandeau « Currently in Hordetest » sur leur fiche, ex. Baryonyx) : pas encore dans Evrima stable, non listées.
  };

  // Liste complète (ordre α, β, γ puis les autres) pour le reste du tracker.
  const completer = e => { e.aliments = [...e.alpha, ...e.beta, ...e.gamma, ...(e.autres || [])]; };
  for (const e of Object.values(ESPECES)) {
    completer(e);
    for (const r of e.autresReleves || []) { r.regime = e.regime; completer(r); }
  }

  // Le régime change avec la croissance : si une espèce a des relevés à plusieurs croissances (champ croissance + autresReleves),
  // on prend celui dont la croissance est la plus proche de la tienne (à égalité, le plus grand). Sans croissance lue : la liste principale.
  function regime(espece, croissance) {
    const e = ESPECES[espece];
    if (!e || e.croissance == null || !e.autresReleves || croissance == null) return e;
    return [e, ...e.autresReleves].reduce((m, r) => {
      const d = Math.abs(r.croissance - croissance), dm = Math.abs(m.croissance - croissance);
      return d < dm - 1e-9 || (Math.abs(d - dm) < 1e-9 && r.croissance > m.croissance) ? r : m;
    });
  }

  // Nutriments (en-têtes « α | Carbs », « β | Proteins », « γ | Lipids » des fiches) : chaque aliment remplit l'un des trois.
  const NUTRIMENTS = [
    { cle: 'alpha', lettre: 'α', nom: 'Glucides', couleur: '#ffc94a' },
    { cle: 'beta', lettre: 'β', nom: 'Protéines', couleur: '#ff6b6b' },
    { cle: 'gamma', lettre: 'γ', nom: 'Lipides', couleur: '#5fb8ff' },
  ];

  global.IsleRegimes = { ALIMENTS, ESPECES, NUTRIMENTS, regime, SOURCE: 'https://www.evrimaquickguide.com/playables/quick-facts-*' };
})(window);
