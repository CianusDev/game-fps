# Game FPS

Un battle royale où l'on s'arrose au lieu de se tirer dessus. Le jeu tourne dans le navigateur, sur ordinateur et sur téléphone.

Cette première étape est un **terrain d'essai** : se déplacer, arroser des cibles et recharger son pistolet à eau.

## Lancer le jeu

Il faut [Node.js](https://nodejs.org) 22 ou plus récent.

```bash
npm install
npm run dev
```

Ouvre l'adresse « Local » affichée. Pour jouer sur téléphone, connecte-le au même Wi-Fi et ouvre l'adresse « Network ».

| Commande | Effet |
| --- | --- |
| `npm run dev` | Lance le jeu en développement |
| `npm test` | Lance les tests |
| `npm run build` | Prépare la version à mettre en ligne, dans `dist/` |

## Commandes

| Action | Ordinateur | Téléphone |
| --- | --- | --- |
| Se déplacer | ZQSD, WASD ou flèches | Pouce gauche |
| Viser | Souris | Pouce droit |
| Tirer | Clic gauche | Bouton Tir |
| Sauter | Espace | Bouton Saut |
| Courir | Maj | Joystick poussé à fond |
| Pause | Échap ou P | Bouton II |

## Où régler le jeu

| Réglage | Fichier |
| --- | --- |
| Vitesse, saut, aide à la visée | `src/player.ts` |
| Cadence, réservoir, recharge | `src/tank.ts` |
| Vitesse et dégâts du jet | `src/water.ts` |
| Emplacement des cibles | `src/targets.ts` |
| Décor et points d'eau | `src/world.ts` |

## Assets

Les personnages, le décor, le pistolet et les sons sont libres de droits (CC0). Les auteurs sont cités dans [`public/assets/CREDITS.md`](public/assets/CREDITS.md).
