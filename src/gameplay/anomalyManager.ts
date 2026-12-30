/**
 * Anomaly Manager scaffold for future Milestone 2+ night anomaly gameplay.
 * Tracks sector-based anomaly states (lights, silhouettes, cabin changes, radio interference).
 */
export interface AnomalyEvent {
  id: string;
  sector: string;
  kind: 'light' | 'movement' | 'intrusion' | 'radio';
  active: boolean;
}

export class AnomalyManager {
  private readonly anomalies: AnomalyEvent[] = [];

  public getActiveAnomalies(): readonly AnomalyEvent[] {
    return this.anomalies.filter((a) => a.active);
  }

  public reset(): void {
    this.anomalies.length = 0;
  }
}
