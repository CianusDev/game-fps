# Game FPS

Un battle royale où l'on s'arrose au lieu de se tirer dessus. Le jeu tourne dans le navigateur, sur ordinateur et sur téléphone.

Cette étape est une **première île ouverte** : port, village, phare, dépôt et belvédère, avec des soldats qui patrouillent, se mettent à couvert et ripostent. « Déluge » est un nom provisoire. La partie complète (zone qui rétrécit, objets, dernier au sec) viendra ensuite.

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
| Viser avec l'arme | Clic droit | Bouton Visée |
| Sauter | Espace | Bouton Saut |
| S'accroupir, glisser en courant | C | Bouton Accroupi |
| Courir | Maj | Joystick poussé à fond |
| Pause | Échap ou P | Bouton II |

## Où régler le jeu

| Réglage | Fichier |
| --- | --- |
| Vitesse, saut, glissade | `src/movement.ts` |
| Aide à la visée | `src/player.ts` |
| Cadence, réservoir, recharge | `src/tank.ts` |
| Vitesse et dégâts du jet | `src/water.ts` |
| Comportement des soldats | `src/bot.ts` |
| Trajets et contournement des obstacles | `src/navigation.ts` |
| Animation des soldats | `src/rig.ts` |
| Nombre de soldats par lieu | `src/soldiers.ts` |
| Éclaboussures et traces mouillées | `src/splashes.ts` |
| Relief, zones et routes | `src/terrain.ts` |
| Bâtiments, objets et points d'eau | `src/world/places.ts` |
| Qualité graphique | `src/quality.ts` |

## Assets

Les personnages, le décor, le pistolet et les sons sont libres de droits (CC0), et la police est sous licence OFL. Les auteurs sont cités dans [`public/assets/CREDITS.md`](public/assets/CREDITS.md).
