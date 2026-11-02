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
    'Seaturtle': A('turtle'), 'Sea Turtle': A('turtle'), 'Gallimimus': A('galli'), 'Dryosaurus': A('dryo'), 'Deinosuchus': A('deino'),
    // Proies sans repère sur la carte (joueurs ou créatures absentes des données)
    'Clam': A(null), 'Psittacosaurus': A(null), 'Compsognathus': A(null), 'Pterodactylus': A(null),
    'Tenontosaurus': A(null), 'Herrerasaurus': A(null), 'Ceratosaurus': A(null), 'Diabloceratops': A(null), 'Carnotaurus': A(null),
    'Hypsilophodon': A(null), 'Maiasaura': A(null), 'Pachycephalosaurus': A(null), 'Stegosaurus': A(null), 'Triceratops': A(null),
    'Troodon': A(null), 'Tyrannosaurus': A(null), 'Beipiaosaurus': A(null), 'Omniraptor': A(null), 'Pteranodon': A(null),
    'Dilophosaurus': A(null), 'Allosaurus': A(null), 'Kentrosaurus': A(null), 'Austroraptor': A(null), 'Baryonyx': A(null),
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

  // Abréviations ou fautes vues dans le guide -> nom du jeu
  const ALIAS = { 'Herrera': 'Herrerasaurus', 'Diablo': 'Diabloceratops', 'Pachy': 'Pachycephalosaurus', 'Teno': 'Tenontosaurus',
    'Kentro': 'Kentrosaurus', 'Hypsi': 'Hypsilophodon', 'Compy': 'Compsognathus', 'Maiasura': 'Maiasaura', 'Crabs': 'Crab', 'Clams': 'Clam' };

  const ESPECES = {
    // Herbivores
    Diabloceratops: { regime: 'herbivore', aliments: ['Horned Melon', 'Azure Apollan K-Trifolium', 'Mango', 'Mountain Ash', 'Sumac', 'Chanterelle Mushroom', 'Crimson Apollan K-Trifolium', 'Fireweed', 'Radish Flower', 'Russula', 'Coconut', 'Radish Root', 'Violet Apollan K-Trifolium'] },
    Dryosaurus: { regime: 'herbivore', aliments: ['Horned Melon', 'Variegated Orange', 'Marigold', 'Red Currant', 'Azure Apollan K-Trifolium', 'Sumac', 'Chanterelle Mushroom', 'Crimson Apollan K-Trifolium', 'Agave', 'Sunchoke Flowers', 'Wild Potato Root', 'Russula', 'Cashew', 'Pumpkin', 'Wild Potato Vine'] },
    Hypsilophodon: { regime: 'herbivore', aliments: ['Horned Melon', 'Azure Apollan K-Trifolium', 'Mango', 'Banana', 'Jackfruit', 'Sumac', 'Chanterelle Mushroom', 'Crimson Apollan K-Trifolium', 'Fireweed', 'Fiddlehead', 'Trillium', 'Russula', 'Coconut', 'Papaya', 'Brazilnuts'] },
    Kentrosaurus: { regime: 'herbivore', aliments: ['Azure Apollan K-Trifolium', 'Mango', 'Mountain Ash', 'Marigold', 'Variegated Orange', 'Fireweed', 'Radish Flower', 'Sunchoke Flowers', 'Agave', 'Coconut', 'Russula', 'Radish Root', 'Violet Apollan K-Trifolium'] },
    Maiasaura: { regime: 'herbivore', aliments: ['Variegated Orange', 'Marigold', 'Mountain Ash', 'Red Currant', 'Azure Apollan K-Trifolium', 'Agave', 'Sunchoke Flowers', 'Radish Flower', 'Fireweed', 'Wild Potato Root', 'Crimson Apollan K-Trifolium', 'Cashew', 'Pumpkin', 'Radish Root', 'Violet Apollan K-Trifolium', 'Wild Potato Vine'] },
    Pachycephalosaurus: { regime: 'herbivore', aliments: ['Azure Apollan K-Trifolium', 'Mango', 'Variegated Orange', 'Marigold', 'Banana', 'Jackfruit', 'Fireweed', 'Agave', 'Sunchoke Flowers', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium', 'Russula', 'Coconut', 'Cashew', 'Pumpkin', 'Papaya', 'Brazilnuts'] },
    Stegosaurus: { regime: 'herbivore', aliments: ['Marigold', 'Banana', 'Jackfruit', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium', 'Papaya', 'Brazilnuts'] },
    Tenontosaurus: { regime: 'herbivore', aliments: ['Azure Apollan K-Trifolium', 'Mango', 'Marigold', 'Banana', 'Jackfruit', 'Red Currant', 'Fireweed', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium', 'Wild Potato Root', 'Russula', 'Coconut', 'Papaya', 'Brazilnuts', 'Wild Potato Vine', 'Horned Melon'] },
    Triceratops: { regime: 'herbivore', aliments: ['Variegated Orange', 'Marigold', 'Banana', 'Jackfruit', 'Agave', 'Sunchoke Flowers', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium', 'Cashew', 'Pumpkin', 'Papaya', 'Brazilnuts'] },
    // Omnivores
    Beipiaosaurus: { regime: 'omnivore', aliments: ['Horned Melon', 'Crab', 'Schooling Fish', 'Mountain Ash', 'Marigold', 'Banana', 'Jackfruit', 'Red Currant', 'Azure Apollan K-Trifolium', 'Sumac', 'Bullfrog', 'Chanterelle Mushroom', 'Crimson Apollan K-Trifolium', 'Radish Flower', 'Fireweed', 'Fiddlehead', 'Trillium', 'Wild Potato Root', 'Russula', 'Radish Root', 'Violet Apollan K-Trifolium', 'Papaya', 'Brazilnuts', 'Wild Potato Vine'] },
    Gallimimus: { regime: 'omnivore', aliments: ['Variegated Orange', 'Crab', 'Marigold', 'Mountain Ash', 'Banana', 'Jackfruit', 'Agave', 'Bullfrog', 'Sunchoke Flowers', 'Radish Flower', 'Fireweed', 'Fiddlehead', 'Trillium', 'Crimson Apollan K-Trifolium', 'Pumpkin', 'Radish Root', 'Violet Apollan K-Trifolium', 'Papaya', 'Brazilnuts', 'Cashew'] },
    // Carnivores
    Allosaurus: { regime: 'carnivore', aliments: ['Stegosaurus', 'Tenontosaurus', 'Boar', 'Kentrosaurus', 'Diabloceratops', 'Triceratops', 'Deer', 'Maiasaura', 'Dryosaurus', 'Goat'] },
    Austroraptor: { regime: 'carnivore', aliments: ['Crab', 'Schooling Fish', 'Clam', 'Bullfrog', 'Chicken', 'Rabbit', 'Deinosuchus', 'Hypsilophodon', 'Beipiaosaurus', 'Elite Fish', 'Psittacosaurus', 'Seaturtle'] },
    Carnotaurus: { regime: 'carnivore', aliments: ['Pachycephalosaurus', 'Tenontosaurus', 'Herrerasaurus', 'Boar', 'Omniraptor', 'Diabloceratops', 'Troodon', 'Deer', 'Dryosaurus', 'Gallimimus', 'Maiasaura'] },
    Ceratosaurus: { regime: 'carnivore', aliments: ['Stegosaurus', 'Tenontosaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Kentrosaurus', 'Carnotaurus', 'Deinosuchus', 'Omniraptor', 'Diabloceratops', 'Deer', 'Dilophosaurus', 'Beipiaosaurus', 'Goat'] },
    Deinosuchus: { regime: 'carnivore', aliments: ['Stegosaurus', 'Tenontosaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Kentrosaurus', 'Carnotaurus', 'Omniraptor', 'Diabloceratops', 'Deinosuchus', 'Troodon', 'Bullfrog', 'Elite Fish', 'Gallimimus', 'Beipiaosaurus', 'Maiasaura', 'Sea Turtle'] },
    Dilophosaurus: { regime: 'carnivore', aliments: ['Boar', 'Tenontosaurus', 'Herrerasaurus', 'Ceratosaurus', 'Diabloceratops', 'Carnotaurus', 'Hypsilophodon', 'Deer', 'Chicken', 'Gallimimus', 'Maiasaura', 'Goat', 'Seaturtle', 'Dryosaurus'] },
    Herrerasaurus: { regime: 'carnivore', aliments: ['Crab', 'Schooling Fish', 'Tenontosaurus', 'Pachycephalosaurus', 'Boar', 'Bullfrog', 'Omniraptor', 'Hypsilophodon', 'Chicken', 'Dryosaurus', 'Pteranodon', 'Beipiaosaurus', 'Goat', 'Seaturtle', 'Gallimimus'] },
    Omniraptor: { regime: 'carnivore', aliments: ['Boar', 'Herrerasaurus', 'Pachycephalosaurus', 'Ceratosaurus', 'Stegosaurus', 'Kentrosaurus', 'Carnotaurus', 'Diabloceratops', 'Troodon', 'Deer', 'Rabbit', 'Dryosaurus', 'Psittacosaurus', 'Gallimimus', 'Maiasaura'] },
    Pteranodon: { regime: 'carnivore', aliments: ['Schooling Fish', 'Crab', 'Clam', 'Chicken', 'Hypsilophodon', 'Bullfrog', 'Rabbit', 'Troodon', 'Sea Turtle', 'Psittacosaurus', 'Beipiaosaurus', 'Pterodactylus'] },
    Troodon: { regime: 'carnivore', aliments: ['Stegosaurus', 'Crab', 'Pachycephalosaurus', 'Tenontosaurus', 'Kentrosaurus', 'Bullfrog', 'Chicken', 'Deer', 'Rabbit', 'Compsognathus', 'Hypsilophodon', 'Goat', 'Psittacosaurus', 'Dryosaurus', 'Pteranodon', 'Maiasaura'] },
    Tyrannosaurus: { regime: 'carnivore', aliments: ['Stegosaurus', 'Tenontosaurus', 'Pachycephalosaurus', 'Boar', 'Crab', 'Kentrosaurus', 'Diabloceratops', 'Triceratops', 'Hypsilophodon', 'Deer', 'Chicken', 'Rabbit', 'Maiasaura', 'Gallimimus', 'Dryosaurus', 'Beipiaosaurus', 'Goat', 'Psittacosaurus', 'Seaturtle'] },
    Baryonyx: { regime: 'carnivore', aliments: ['Bullfrog', 'Chicken', 'Rabbit', 'Deinosuchus', 'Hypsilophodon', 'Crab', 'Schooling Fish', 'Clam', 'Beipiaosaurus', 'Elite Fish', 'Psittacosaurus', 'Seaturtle'] },
  };

  global.IsleRegimes = { ALIMENTS, ALIAS, ESPECES, SOURCE: 'https://www.evrimaquickguide.com/playables/quick-facts-*' };
})(window);
