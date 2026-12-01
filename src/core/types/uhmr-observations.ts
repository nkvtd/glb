import type { ReportInsert } from '../schema.js';

export type UhmrObservationAlert = 'wind' | 'rain' | 'heat' | 'cold' | 'snow';

export type UhmrObservationPayload = {
    station: string;
    day: string;
    time: string;
    pressureHpa: number | null;
    temperatureC: number | null;
    humidityPct: number | null;
    windSpeedMs: number | null;
    windDirection: string | null;
    precipitationMm: number | null;
    snowCm: number | null;
    alert: UhmrObservationAlert | null;
};

export type UhmrObservationsReportInsert = Omit<ReportInsert, 'rawPayload'> & {
    rawPayload: UhmrObservationPayload;
};
