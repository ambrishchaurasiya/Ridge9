/**
 * Shift Clock scaffold for future Milestone 2 night watch shifts (22:00 - 06:00).
 */
export class ShiftClock {
  public elapsedSeconds = 0;
  public active = false;

  public update(dt: number): void {
    if (!this.active) return;
    this.elapsedSeconds += dt;
  }

  public reset(): void {
    this.elapsedSeconds = 0;
  }
}
