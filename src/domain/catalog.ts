/** Esquema normalizado de Elizabeth. El cargador valida los datos al leer JSON. */
export interface SeismicEvent {
  readonly id: string;
  readonly timeUtc: string;
  readonly lat: number;
  readonly lon: number;
  readonly depthKm: number;
  readonly mag: number;
  readonly magType: string;
  readonly place: string | null;
  readonly type: string;
}

export type MagnitudeBin = "4.5-4.9" | "5.0-5.9" | "6.0-6.9" | "7.0-7.9" | "8.0+";
export type DepthBin = "shallow" | "intermediate" | "deep";

export interface Aggregates {
  readonly totalEvents: number;
  readonly monthlyCounts: Readonly<Partial<Record<string, number>>>;
  readonly magnitudeCounts: Readonly<Record<MagnitudeBin, number>>;
  readonly depthCounts: Readonly<Record<DepthBin, number>>;
}

export interface ReferenceV1 extends Aggregates {
  readonly schemaVersion: "1.0";
  readonly statistics: {
    readonly minMagnitude: number;
    readonly maxMagnitude: number;
    readonly meanMagnitude: number;
    readonly minDepthKm: number;
    readonly maxDepthKm: number;
    readonly meanDepthKm: number;
  };
  readonly integrity: {
    readonly algorithm: "SHA-256";
    readonly canonicalizationVersion: "1.0";
    readonly recordsHash: string;
    readonly aggregatesHash: string;
  };
}
