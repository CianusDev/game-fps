import { defineConfig } from 'vite';

export default defineConfig({
  // Chemins relatifs : le jeu marche aussi hébergé dans un sous-dossier.
  base: './',
  // Three.js pèse à lui seul plus que le seuil d'avertissement par défaut.
  build: { chunkSizeWarningLimit: 900 },
});
