export type QualityName = 'basse' | 'moyenne' | 'haute';

export interface Quality {
  name: QualityName;
  /** Part de la résolution de l'écran, plafonnée pour les téléphones très denses. */
  pixelRatio: number;
  shadowSize: number;
  shadowRange: number;
  grass: number;
  grassRange: number;
  treeRange: number;
  anisotropy: number;
  /** Distance d'affichage des soldats et des petits objets. */
  detailRange: number;
}

export const QUALITIES: Record<QualityName, Quality> = {
  basse: { name: 'basse', pixelRatio: 1, shadowSize: 0, shadowRange: 0, grass: 900, grassRange: 16, treeRange: 26, anisotropy: 1, detailRange: 80 },
  moyenne: { name: 'moyenne', pixelRatio: 1.4, shadowSize: 1024, shadowRange: 30, grass: 2600, grassRange: 24, treeRange: 40, anisotropy: 2, detailRange: 110 },
  haute: { name: 'haute', pixelRatio: 2, shadowSize: 2048, shadowRange: 48, grass: 9000, grassRange: 42, treeRange: 80, anisotropy: 8, detailRange: 200 },
};

const KEY = 'qualite';
const isQuality = (v: string | null): v is QualityName => v !== null && v in QUALITIES;

export function savedQuality(touch: boolean): Quality {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* stockage interdit par la page */ }
  return QUALITIES[isQuality(saved) ? saved : touch ? 'moyenne' : 'haute'];
}
export function saveQuality(name: QualityName): void {
  try { localStorage.setItem(KEY, name); } catch { /* stockage interdit par la page */ }
}
