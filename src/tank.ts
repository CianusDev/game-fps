/** Réservoir du pistolet : l'eau est la munition. */
export const SHOT_COST = 2.5;
export const SHOT_INTERVAL = 0.09;
export const REFILL_PER_SECOND = 55;

export class Tank {
  water = 100;
  private cooldown = 0;

  update(dt: number, refilling: boolean): void {
    // Un léger retard négatif est gardé pour que la cadence ne dépende pas des images par seconde.
    this.cooldown = Math.max(this.cooldown - dt, -1 / 30);
    if (refilling) this.water = Math.min(100, this.water + REFILL_PER_SECOND * dt);
  }

  /** Consomme l'eau d'un tir si c'est possible. */
  shoot(): boolean {
    if (this.cooldown > 0 || this.water < SHOT_COST) return false;
    this.cooldown += SHOT_INTERVAL;
    this.water -= SHOT_COST;
    return true;
  }
}
