import type {
    UhmrObservationAlert,
    UhmrObservationsReportInsert,
} from '../../../core/types/uhmr-observations.js';
import type { MunicipalityResolver } from '../municipality-resolver.js';
import type { ScrapingStrategy } from '../strategy.interface.js';
import { BROWSER_USER_AGENT, fetchText } from './util/fetch.js';
import { formatEwktPoint } from './util/geo.js';
import { hashExternalId } from './util/hash.js';
import {
    decodeHtmlText,
    formatDecimalComma,
    formatPercentComma,
} from './util/text.js';

const STRONG_WIND_MS = 14;
const HEAVY_RAIN_MM = 10;
const HEAT_C = 35;
const COLD_C = -15;
const DEEP_SNOW_CM = 20;
const MAX_VALID_SNOW_CM = 120;
const MAX_SNOW_STEP_CM = 40;

const WIND_CALM = 'тишина';
const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const DAY_RE = /^\d{2}\.\d{2}\.\d{4}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const TABLE_RE = /<table[^>]*class="sortable"[^>]*>[\s\S]*?<\/table>/;
const ROW_RE = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
const CELL_RE = /<td[^>]*>([\s\S]*?)<\/td>/g;

const WIND_BASE_ADJECTIVES_MK: Record<string, string> = {
    север: 'северен',
    североисток: 'североисточен',
    исток: 'источен',
    југоисток: 'југоисточен',
    југ: 'јужен',
    југозапад: 'југозападен',
    запад: 'западен',
    северозапад: 'северозападен',
};

const STATION_COORDINATES_MK: Record<string, { lng: number; lat: number }> = {
    'Ѓуриште/Свети Николе': { lng: 21.8361, lat: 41.8986 },
    'Јажинце/Тетово': { lng: 21.175625, lat: 42.161355 },
    'Јасен/Скопје': { lng: 21.242388, lat: 41.825473 },
    'Јасеново/Велес': { lng: 21.72165, lat: 41.517665 },
    Берово: { lng: 22.848628, lat: 41.718926 },
    Битола: { lng: 21.3536, lat: 41.0417 },
    Валандово: { lng: 22.556264, lat: 41.315045 },
    Велес: { lng: 21.775278, lat: 41.714444 },
    Виница: { lng: 22.5122, lat: 41.8769 },
    'Водоча/Брана': { lng: 22.565833, lat: 41.420833 },
    'Водоча/Струмица': { lng: 22.600687, lat: 41.45024 },
    Градско: { lng: 21.945028, lat: 41.572157 },
    Кавадарци: { lng: 22.019722, lat: 41.442222 },
    'Карго/Штип': { lng: 22.085556, lat: 41.8225 },
    Костурино: { lng: 22.608461, lat: 41.357227 },
    Кочани: { lng: 22.41199, lat: 41.909495 },
    'Крива Паланка': { lng: 22.3311, lat: 42.2033 },
    Крушево: { lng: 21.244444, lat: 41.374167 },
    Лазарополе: { lng: 20.6958, lat: 41.5372 },
    'Маврови Анови': { lng: 20.7572, lat: 41.7025 },
    'Македонски Брод': { lng: 21.211667, lat: 41.509167 },
    'Ново Село/Струмица': { lng: 22.887751, lat: 41.417769 },
    Охрид: { lng: 20.7972, lat: 41.1147 },
    'Пожаране/Гостивар': { lng: 20.8706, lat: 41.8508 },
    'Пониква/Кочани': { lng: 22.35618, lat: 42.032421 },
    'Попова Шапка/Тетово': { lng: 20.879009, lat: 42.01587 },
    Радовиш: { lng: 22.473192, lat: 41.621092 },
    Ресен: { lng: 21.022041, lat: 41.088669 },
    'Скопје/Гази Баба': { lng: 21.464444, lat: 42.007413 },
    'Скопје/Зајчев Рид': { lng: 21.3997, lat: 42.0164 },
    'Скопје/Карпош': { lng: 21.387044, lat: 42.006642 },
    'Скопје/Црешево': { lng: 21.51206, lat: 42.037411 },
    Сливово: { lng: 20.845592, lat: 41.400438 },
    Струмица: { lng: 22.6653, lat: 41.4419 },
    'Суви Лаки/Берово': { lng: 22.808768, lat: 41.56051 },
    Тетово: { lng: 20.965024, lat: 41.9861 },
    'Тополчани/Прилеп': { lng: 21.43263, lat: 41.24037 },
    Турија_Брана: { lng: 22.656907, lat: 41.554376 },
    Штип: { lng: 22.1803, lat: 41.753611 },
};

const STATION_MUNICIPALITY_OVERRIDES_MK: Record<string, string> = {
    'Амзабегово/Св.Николе': 'MK0010800',
    Брајчино: 'MK0050900',
    'Ѓавато/Гевгелија': 'MK0040100',
    'Доброште/Тетово': 'MK0060800',
    Жировница: 'MK0060700',
    Коџалија: 'MK0040900',
    Куратица: 'MK0031000',
    'Непроштено/Тетово': 'MK0060800',
    Претор: 'MK0050900',
    Рашче: 'MK0080909',
    Ростуше: 'MK0060700',
    'Сенокос/Гостивар': 'MK0060300',
    'Славеј/Прилеп': 'MK0050400',
    'Стенче/Тетово': 'MK0060200',
};

const STATION_LABEL_OVERRIDES_MK: Record<string, string> = {
    'Водоча/Брана': 'Водоча Брана',
};

type UhmrObservation = {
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
    observedAtLocal: Date;
};

type ClassifiedObservation = UhmrObservation & {
    alert: UhmrObservationAlert | null;
};

type StationTrack = UhmrObservation[];

export class UhmrObservationsStrategy
    implements ScrapingStrategy<string, UhmrObservationsReportInsert>
{
    readonly source = 'uhmr-observations';
    readonly url: string;
    readonly category = 'weather' as const;
    readonly target = 'reports';
    readonly schedule: string;
    readonly stateFeed = true;
    private readonly municipalityResolver: MunicipalityResolver;

    constructor(
        url: string,
        schedule: string,
        municipalityResolver: MunicipalityResolver,
    ) {
        this.url = url;
        this.schedule = schedule;
        this.municipalityResolver = municipalityResolver;
    }

    async fetch(): Promise<string> {
        return fetchText(this.url, {
            timeoutMs: 20_000,
            headers: { Accept: 'text/html', 'User-Agent': BROWSER_USER_AGENT },
        });
    }

    async parse(raw: string): Promise<UhmrObservationsReportInsert[]> {
        const table = raw.match(TABLE_RE)?.[0];
        if (!table) {
            throw new Error('UHMR observations table not found on page');
        }

        const tracks = new Map<string, StationTrack>();

        for (const rowMatch of table.matchAll(ROW_RE)) {
            const cells = [...(rowMatch[1] ?? '').matchAll(CELL_RE)].map(
                (cell) => decodeHtmlText(cell[1] ?? ''),
            );
            if (cells.length !== 10) continue;

            const station = cells[0] ?? '';
            const day = cells[1] ?? '';
            const time = cells[2] ?? '';
            if (!station || !DAY_RE.test(day) || !TIME_RE.test(time)) continue;

            const observedAtLocal = new Date(
                `${this.toIsoDay(day)}T${time}:00+01:00`,
            );
            if (Number.isNaN(observedAtLocal.getTime())) continue;

            const row: UhmrObservation = {
                station,
                day,
                time,
                pressureHpa: this.parseNullableNumber(cells[3] ?? ''),
                temperatureC: this.parseNullableNumber(cells[4] ?? ''),
                humidityPct: this.parseNullableNumber(cells[5] ?? ''),
                windSpeedMs: this.parseNullableNumber(cells[6] ?? ''),
                windDirection: this.parseWindDirection(cells[7] ?? ''),
                precipitationMm: this.parseNullableNumber(cells[8] ?? ''),
                snowCm: this.parseNullableNumber(cells[9] ?? ''),
                observedAtLocal,
            };

            const track = tracks.get(station) ?? [];
            tracks.set(station, track);
            track.push(row);
            track.sort(
                (a, b) =>
                    b.observedAtLocal.getTime() - a.observedAtLocal.getTime(),
            );
            if (track.length > 3) track.length = 3;
        }

        const now = new Date();
        const reports: UhmrObservationsReportInsert[] = [];
        for (const track of tracks.values()) {
            if (track.length === 0) continue;
            const station = track[0]?.station;
            if (station === undefined) continue;

            for (let index = 0; index < track.length; index += 1) {
                const observation = track[index];
                if (!observation || !this.hasAnyReading(observation)) continue;

                const snowCm = this.sanitizeSnowCm(
                    observation.snowCm,
                    track[index + 1]?.snowCm ?? null,
                );
                const alert = this.classifyAlert({
                    windSpeedMs: observation.windSpeedMs,
                    temperatureC: observation.temperatureC,
                    precipitationMm: observation.precipitationMm,
                    snowCm,
                });
                const sanitized: ClassifiedObservation = {
                    ...observation,
                    snowCm,
                    alert,
                };
                const label = this.formatStationLabel(station);
                const description = this.formatDescription(sanitized, label);
                if (!description) continue;

                const coordinates = STATION_COORDINATES_MK[station];
                const municipalityCode =
                    (coordinates
                        ? (
                              await this.municipalityResolver.resolveCoords(
                                  coordinates.lng,
                                  coordinates.lat,
                              )
                          )?.code
                        : null) ??
                    STATION_MUNICIPALITY_OVERRIDES_MK[station] ??
                    this.municipalityResolver.resolveText(station)?.code ??
                    null;

                reports.push(
                    this.buildReport(
                        sanitized,
                        label,
                        description,
                        municipalityCode,
                        now,
                    ),
                );
                break;
            }
        }
        return reports;
    }

    private buildReport(
        observation: ClassifiedObservation,
        label: string,
        description: string,
        municipalityCode: string | null,
        now: Date,
    ): UhmrObservationsReportInsert {
        const {
            station,
            day,
            time,
            pressureHpa,
            temperatureC,
            humidityPct,
            windSpeedMs,
            windDirection,
            precipitationMm,
            snowCm,
            observedAtLocal,
            alert,
        } = observation;

        const coordinates = STATION_COORDINATES_MK[station];

        return {
            externalId: hashExternalId(station, day, time),
            source: this.source,
            category: this.category,
            title: this.formatTitle(alert, label),
            description,
            municipalityCode,
            locationLabel: label,
            geom: coordinates
                ? formatEwktPoint(coordinates.lng, coordinates.lat)
                : null,
            status: alert === null ? 'omitted' : 'ongoing',
            observedAt: now,
            startsAt: observedAtLocal,
            endsAt: null,
            rawPayload: {
                station,
                day,
                time,
                pressureHpa,
                temperatureC,
                humidityPct,
                windSpeedMs,
                windDirection,
                precipitationMm,
                snowCm,
                alert,
            },
        };
    }

    private toIsoDay(day: string): string {
        const [dd = '', mm = '', yyyy = ''] = day.split('.');
        return `${yyyy}-${mm}-${dd}`;
    }

    private parseNullableNumber(raw: string): number | null {
        const cleaned = raw.trim().replace(',', '.');
        if (!NUMBER_RE.test(cleaned)) return null;
        const value = Number(cleaned);
        return Number.isFinite(value) ? value : null;
    }

    private parseWindDirection(raw: string): string | null {
        const trimmed = raw.trim().toLowerCase();
        if (!trimmed || trimmed === '/') return null;
        return trimmed.replace(/j/g, 'ј');
    }

    private classifyAlert(readings: {
        windSpeedMs: number | null;
        temperatureC: number | null;
        precipitationMm: number | null;
        snowCm: number | null;
    }): UhmrObservationAlert | null {
        if (
            readings.windSpeedMs !== null &&
            readings.windSpeedMs >= STRONG_WIND_MS
        ) {
            return 'wind';
        }
        if (
            readings.precipitationMm !== null &&
            readings.precipitationMm >= HEAVY_RAIN_MM
        ) {
            return 'rain';
        }
        if (readings.temperatureC !== null && readings.temperatureC >= HEAT_C) {
            return 'heat';
        }
        if (readings.temperatureC !== null && readings.temperatureC <= COLD_C) {
            return 'cold';
        }
        if (readings.snowCm !== null && readings.snowCm >= DEEP_SNOW_CM) {
            return 'snow';
        }
        return null;
    }

    private hasAnyReading(observation: UhmrObservation): boolean {
        return (
            observation.pressureHpa !== null ||
            observation.temperatureC !== null ||
            observation.humidityPct !== null ||
            observation.windSpeedMs !== null ||
            observation.precipitationMm !== null ||
            observation.snowCm !== null
        );
    }

    private formatTitle(
        alert: UhmrObservationAlert | null,
        station: string,
    ): string {
        const subject =
            alert === 'wind'
                ? 'Силен ветер'
                : alert === 'rain'
                  ? 'Обилни врнежи'
                  : alert === 'heat'
                    ? 'Високи температури'
                    : alert === 'cold'
                      ? 'Ниски температури'
                      : alert === 'snow'
                        ? 'Снежна покривка'
                        : 'Метеоролошко набљудување';
        return `${subject}: ${station}`;
    }

    private formatDescription(
        observation: ClassifiedObservation,
        label: string,
    ): string {
        const {
            alert,
            pressureHpa,
            temperatureC,
            humidityPct,
            windSpeedMs,
            windDirection,
            precipitationMm,
            snowCm,
        } = observation;
        const parts: string[] = [];

        if (alert === 'wind' && windSpeedMs !== null) {
            const adjective =
                windDirection !== null && windDirection !== WIND_CALM
                    ? ` ${this.windAdjective(windDirection)}`
                    : '';
            parts.push(
                `Измерен е силен${adjective} ветер од ${formatDecimalComma(windSpeedMs, 1)} m/s.`,
            );
        } else if (alert === 'rain' && precipitationMm !== null) {
            parts.push(
                `Измерени се обилни врнежи од ${formatDecimalComma(precipitationMm, 1)} mm.`,
            );
        } else if (alert === 'heat' && temperatureC !== null) {
            parts.push(
                `Измерена е екстремно висока температура од ${formatDecimalComma(temperatureC, 1)} °C.`,
            );
        } else if (alert === 'cold' && temperatureC !== null) {
            parts.push(
                `Измерена е екстремно ниска температура од ${formatDecimalComma(temperatureC, 1)} °C.`,
            );
        } else if (alert === 'snow' && snowCm !== null) {
            parts.push(
                `Измерена е снежна покривка од ${this.formatSnowCm(snowCm)} cm.`,
            );
        }

        const measurements: string[] = [];
        if (temperatureC !== null && alert !== 'heat' && alert !== 'cold') {
            measurements.push(
                `температура од ${formatDecimalComma(temperatureC, 1)} °C`,
            );
        }
        if (pressureHpa !== null) {
            measurements.push(`притисок од ${pressureHpa} hPa`);
        }
        if (humidityPct !== null) {
            measurements.push(
                `релативна влажност од ${formatPercentComma(humidityPct)}`,
            );
        }
        if (measurements.length > 0) {
            parts.push(
                `Автоматската станица ${label} измери ${this.joinFragments(measurements)}.`,
            );
        }

        if (alert !== 'wind') {
            if (windDirection === WIND_CALM || windSpeedMs === 0) {
                parts.push('Времето е тивко, без ветер.');
            } else if (windDirection !== null && windSpeedMs !== null) {
                parts.push(
                    `Дува ${this.windAdjective(windDirection)} ветер од ${formatDecimalComma(windSpeedMs, 1)} m/s.`,
                );
            } else if (windDirection !== null) {
                parts.push(`Дува ${this.windAdjective(windDirection)} ветер.`);
            } else if (windSpeedMs !== null) {
                parts.push(
                    `Дува ветер од ${formatDecimalComma(windSpeedMs, 1)} m/s.`,
                );
            }
        }

        if (
            precipitationMm !== null &&
            precipitationMm > 0 &&
            alert !== 'rain'
        ) {
            if (measurements.length === 0 && parts.length === 0) {
                parts.push(
                    `Автоматската станица ${label} забележа врнежи од ${formatDecimalComma(precipitationMm, 1)} mm.`,
                );
            } else {
                parts.push(
                    `Забележани се врнежи од ${formatDecimalComma(precipitationMm, 1)} mm.`,
                );
            }
        }
        if (snowCm !== null && snowCm > 0 && alert !== 'snow') {
            parts.push(
                `Снежната покривка изнесува ${this.formatSnowCm(snowCm)} cm.`,
            );
        }

        return parts.join(' ');
    }

    private windAdjective(direction: string): string {
        const parts = direction.split('-');
        const last = parts[parts.length - 1] ?? '';
        const adjective = WIND_BASE_ADJECTIVES_MK[last] ?? last;
        return [...parts.slice(0, -1), adjective].join('-');
    }

    private joinFragments(parts: string[]): string {
        if (parts.length === 1) return parts[0] ?? '';
        return `${parts.slice(0, -1).join(', ')} и ${parts[parts.length - 1] ?? ''}`;
    }

    private formatSnowCm(snowCm: number): string {
        return Number.isInteger(snowCm)
            ? String(snowCm)
            : formatDecimalComma(snowCm, 1);
    }

    private formatStationLabel(station: string): string {
        const override = STATION_LABEL_OVERRIDES_MK[station];
        if (override) return override;

        let label = station.replace(/_/g, ' ');
        if (label.toLowerCase().startsWith('скопје/')) {
            label = label.slice(label.indexOf('/') + 1);
        } else if (label.includes('/')) {
            label = label.slice(0, label.indexOf('/'));
        }
        return label.replace(/\s+/g, ' ').trim();
    }

    private sanitizeSnowCm(
        snowCm: number | null,
        prevSnowCm: number | null,
    ): number | null {
        if (snowCm === null) return null;
        if (snowCm < 0 || snowCm > MAX_VALID_SNOW_CM) return null;
        if (
            prevSnowCm !== null &&
            Math.abs(snowCm - prevSnowCm) >= MAX_SNOW_STEP_CM
        ) {
            return null;
        }
        return snowCm;
    }
}
