import { isNotNull, sql } from 'drizzle-orm';
import * as schema from '../../core/schema.js';
import type { DbOrTx } from '../../infrastructure/database/db.js';
import { logger } from '../../infrastructure/logging/logger.js';
import { normalizePlaceName } from './strategies/util/text.js';

export type PlaceKind = 'settlement' | 'neighborhood' | 'street';

export type PlaceRef = {
    readonly osmId: string;
    readonly kind: PlaceKind;
    readonly name: string;
    readonly lng: number;
    readonly lat: number;
};

const KIND_PRIORITY: readonly PlaceKind[] = [
    'settlement',
    'neighborhood',
    'street',
];

const KIND_PREFIXES: Readonly<Record<PlaceKind, RegExp>> = {
    street: /^(?:ул\.|улица|бул\.|булевар)\s+/iu,
    neighborhood: /^(?:нас\.|населба|нс\.)\s+/iu,
    settlement: /^(?:с\.|село|н\.м\s*\.|м\.в\s*\.)\s+/iu,
};

const BARE_HOUSE_NUMBER_RE = /\s+\d+\p{L}?(?:[/-]\S+)?$/iu;

const INLINE_PREFIX_SPLIT_RE =
    /(?=\s+(?:нас\.|населба|нс\.|м\.в\s*\.|н\.м\s*\.|с\.)\s+)/iu;

const HONORIFIC_PREFIX_RE = /^(?:СВ\.|СВЕТИ|ПРОФ\.|ПРОФЕСОР|ДР\.)\s+/u;

const MUNICIPALITY_ALIASES: Readonly<
    Record<string, Readonly<Record<string, string>>>
> = {
    MK0070300: {
        '3 МУБ': '3 МАКЕДОНСКА УДАРНА БРИГАДА',
        МУБ: '3 МАКЕДОНСКА УДАРНА БРИГАДА',
    },
};

const ORDINAL_SUFFIX_RE = /(\d+)\s*-?\s*(?:ТА|ТИ|МИ|ВИ|РИ|МА)(?=\s|$)/gu;

const CYRILLIC_HOMOGLYPHS: Readonly<Record<string, string>> = {
    a: 'а',
    A: 'А',
    e: 'е',
    E: 'Е',
    o: 'о',
    O: 'О',
    c: 'с',
    C: 'С',
    p: 'р',
    P: 'Р',
    x: 'х',
    X: 'Х',
    j: 'ј',
    J: 'Ј',
};

function foldCyrillicHomoglyphs(raw: string): string {
    if (!/\p{Script=Cyrillic}/u.test(raw)) return raw;
    return raw.replace(
        /[aAeEoOcCpPxXjJ]/g,
        (char) => CYRILLIC_HOMOGLYPHS[char] ?? char,
    );
}

function foldOrdinalWords(text: string): string {
    return text
        .replace(
            /(^|\s)(?:ПРВА|ПРВИ)(?=\s|$)/gu,
            (_match, prefix: string) => `${prefix}1`,
        )
        .replace(
            /(^|\s)(?:ВТОРА|ВТОРИ)(?=\s|$)/gu,
            (_match, prefix: string) => `${prefix}2`,
        )
        .replace(
            /(^|\s)(?:ТРЕТА|ТРЕТИ)(?=\s|$)/gu,
            (_match, prefix: string) => `${prefix}3`,
        );
}

function normalizePlaceKey(raw: string): string {
    const normalized = normalizePlaceName(foldCyrillicHomoglyphs(raw));
    return foldOrdinalWords(normalized.replace(ORDINAL_SUFFIX_RE, '$1'))
        .replace(/\s+/g, ' ')
        .trim();
}

function stripKindPrefixes(
    raw: string,
    hintedKind: PlaceKind | undefined,
): string {
    const kinds =
        hintedKind !== undefined
            ? [hintedKind, ...KIND_PRIORITY]
            : KIND_PRIORITY;
    let text = raw.trim();
    let changed = true;

    while (changed) {
        changed = false;
        for (const kind of kinds) {
            const prefixRe = KIND_PREFIXES[kind];
            if (prefixRe.test(text)) {
                text = text.replace(prefixRe, '').trim();
                changed = true;
            }
        }
    }

    return text;
}

function prepareFuzzyKey(
    cleaned: string,
    hintedKind: PlaceKind | undefined,
): string | null {
    let candidate = stripKindPrefixes(cleaned, hintedKind)
        .replace(/\s+бр\.?\s*\d+\S*$/iu, '')
        .trim();

    if (BARE_HOUSE_NUMBER_RE.test(candidate)) {
        candidate = candidate.replace(BARE_HOUSE_NUMBER_RE, '').trim();
    }

    const key = normalizePlaceKey(candidate);
    if (key.length < 6 || !/\p{L}/u.test(key)) return null;
    return key;
}

function boundedLevenshtein(
    a: string,
    b: string,
    maxDist: number,
): number | null {
    if (Math.abs(a.length - b.length) > maxDist) return null;

    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    let current = new Array<number>(b.length + 1).fill(0);

    for (let i = 1; i <= a.length; i++) {
        current[0] = i;
        let rowMin = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
            const deletion = (previous[j] ?? 0) + 1;
            const insertion = (current[j - 1] ?? 0) + 1;
            const substitution = (previous[j - 1] ?? 0) + cost;
            const value = Math.min(deletion, insertion, substitution);
            current[j] = value;
            if (value < rowMin) rowMin = value;
        }
        if (rowMin > maxDist) return null;
        [previous, current] = [current, previous];
    }

    const distance = previous[b.length] ?? 0;
    return distance <= maxDist ? distance : null;
}

type MunicipalityPlaceBucket = Record<PlaceKind, Map<string, PlaceRef>>;

type ResolvedPart = {
    readonly cleaned: string;
    readonly hintedKind: PlaceKind | undefined;
};

type FuzzyResult =
    | { readonly status: 'hit'; readonly ref: PlaceRef }
    | { readonly status: 'ambiguous' }
    | { readonly status: 'miss' };

export class PlaceResolver {
    private readonly db: DbOrTx;
    private readonly placeIndex = new Map<string, MunicipalityPlaceBucket>();
    private initialized = false;

    constructor(db: DbOrTx) {
        this.db = db;
    }

    async init(): Promise<void> {
        if (this.initialized) return;

        const rows = await this.db
            .select({
                osmId: schema.places.osmId,
                kind: schema.places.kind,
                name: schema.places.name,
                nameMk: schema.places.nameMk,
                nameEn: schema.places.nameEn,
                altNames: schema.places.altNames,
                municipalityCode: schema.places.municipalityCode,
                lng: sql<number>`ST_X(${schema.places.geom})`,
                lat: sql<number>`ST_Y(${schema.places.geom})`,
            })
            .from(schema.places)
            .where(isNotNull(schema.places.municipalityCode));

        let placeCount = 0;

        for (const row of rows) {
            if (
                !row.municipalityCode ||
                !Number.isFinite(row.lng) ||
                !Number.isFinite(row.lat)
            ) {
                continue;
            }
            const municipalityKey = row.municipalityCode.trim().toUpperCase();

            const bucket =
                this.placeIndex.get(municipalityKey) ??
                ({
                    settlement: new Map<string, PlaceRef>(),
                    neighborhood: new Map<string, PlaceRef>(),
                    street: new Map<string, PlaceRef>(),
                } satisfies MunicipalityPlaceBucket);

            this.placeIndex.set(municipalityKey, bucket);

            const ref: PlaceRef = {
                osmId: row.osmId,
                kind: row.kind,
                name: row.name,
                lng: row.lng,
                lat: row.lat,
            };

            for (const candidate of [
                row.name,
                row.nameMk,
                row.nameEn,
                ...row.altNames,
            ]) {
                const value = candidate?.trim();
                if (!value) continue;
                this.register(bucket, row.kind, value, ref);
                if (KIND_PREFIXES[row.kind].test(value)) {
                    this.register(
                        bucket,
                        row.kind,
                        value.replace(KIND_PREFIXES[row.kind], ''),
                        ref,
                    );
                }
            }
            placeCount++;
        }

        this.initialized = true;

        logger.info(
            `[PlaceResolver] initialized ${placeCount} places across ${this.placeIndex.size} municipalities.`,
        );
    }

    resolve(
        municipalityCode?: string | null,
        locationLabel?: string | null,
    ): PlaceRef | null {
        if (!municipalityCode || !locationLabel) return null;

        const municipalityKey = municipalityCode.trim().toUpperCase();
        const bucket = this.placeIndex.get(municipalityKey);

        if (!bucket) return null;

        const segments = locationLabel
            .split(',')
            .map((segment) => segment.trim())
            .filter((segment) => segment.length > 0);
        if (segments.length <= 1) return null;

        const specificSegments = segments.slice(0, -1);

        if (
            specificSegments.length > 1 &&
            specificSegments.some(
                (segment) =>
                    /\s+и\s+/iu.test(segment) &&
                    !KIND_PREFIXES.street.test(segment),
            )
        ) {
            return null;
        }

        const parts: ResolvedPart[] = [];

        for (const segment of specificSegments) {
            for (const part of segment.split(INLINE_PREFIX_SPLIT_RE)) {
                const cleaned = part
                    .replace(/[„“”"]/g, '')
                    .replace(/\s*\([^)]*\)/g, '')
                    .replace(/\s*\([^)]*$/g, '')
                    .replace(/\s+бр\.?\s*\d+\S*$/iu, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                if (!cleaned) continue;

                parts.push({
                    cleaned,
                    hintedKind: KIND_PRIORITY.find((kind) =>
                        KIND_PREFIXES[kind].test(cleaned),
                    ),
                });

                const hit = this.lookupSegment(
                    municipalityKey,
                    bucket,
                    cleaned,
                );
                if (hit) return hit;

                if (BARE_HOUSE_NUMBER_RE.test(cleaned)) {
                    let withoutHouseNumber = cleaned
                        .replace(BARE_HOUSE_NUMBER_RE, '')
                        .trim();
                    while (KIND_PREFIXES.street.test(withoutHouseNumber)) {
                        withoutHouseNumber = withoutHouseNumber.replace(
                            KIND_PREFIXES.street,
                            '',
                        );
                    }
                    const streetKey = normalizePlaceKey(
                        withoutHouseNumber.trim(),
                    );
                    const streetHit = bucket.street.get(streetKey);
                    if (streetHit) return streetHit;
                }
            }
        }

        for (const { cleaned, hintedKind } of parts) {
            const candidateKey = prepareFuzzyKey(cleaned, hintedKind);
            if (candidateKey === null) continue;

            const maxDist = 1;
            const result = this.fuzzySearch(
                bucket,
                candidateKey,
                maxDist,
                hintedKind,
            );
            if (result.status === 'hit') {
                return result.ref;
            }
            if (result.status === 'ambiguous') {
                return null;
            }
        }

        return null;
    }

    private lookupSegment(
        municipalityKey: string,
        bucket: MunicipalityPlaceBucket,
        cleaned: string,
    ): PlaceRef | null {
        const hintedKind = KIND_PRIORITY.find((kind) =>
            KIND_PREFIXES[kind].test(cleaned),
        );

        if (hintedKind !== undefined) {
            const prefixRe = KIND_PREFIXES[hintedKind];
            let stripped = cleaned;
            while (prefixRe.test(stripped)) {
                stripped = stripped.replace(prefixRe, '');
            }
            const strippedKey = normalizePlaceKey(stripped.trim());

            const hit = this.lookupKey(
                municipalityKey,
                bucket,
                strippedKey,
                hintedKind,
            );
            if (hit) return hit;

            return this.lookupKey(
                municipalityKey,
                bucket,
                normalizePlaceKey(cleaned),
            );
        }

        return this.lookupKey(
            municipalityKey,
            bucket,
            normalizePlaceKey(cleaned),
        );
    }

    private lookupKey(
        municipalityKey: string,
        bucket: MunicipalityPlaceBucket,
        key: string,
        preferredKind?: PlaceKind,
    ): PlaceRef | null {
        const keys = [key];
        if (HONORIFIC_PREFIX_RE.test(key)) {
            const bareKey = key.replace(HONORIFIC_PREFIX_RE, '').trim();
            if (bareKey) keys.push(bareKey);
        }

        const aliases = MUNICIPALITY_ALIASES[municipalityKey];
        const kinds =
            preferredKind !== undefined
                ? [preferredKind, ...KIND_PRIORITY]
                : KIND_PRIORITY;

        for (const candidateKey of keys) {
            const resolvedKey = aliases?.[candidateKey] ?? candidateKey;
            for (const kind of kinds) {
                const hit = bucket[kind].get(resolvedKey);
                if (hit) return hit;
            }
        }

        return null;
    }

    private fuzzySearch(
        bucket: MunicipalityPlaceBucket,
        key: string,
        maxDist: number,
        hintedKind: PlaceKind | undefined,
    ): FuzzyResult {
        let bestDist = Number.POSITIVE_INFINITY;
        const bestMatches = new Map<string, PlaceRef>();

        const searchKinds = (kinds: readonly PlaceKind[]): void => {
            for (const kind of kinds) {
                for (const [registeredKey, ref] of bucket[kind]) {
                    const dist = boundedLevenshtein(
                        key,
                        registeredKey,
                        maxDist,
                    );

                    if (dist === null || dist === 0) continue;
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestMatches.clear();
                        bestMatches.set(ref.osmId, ref);
                    } else if (dist === bestDist) {
                        bestMatches.set(ref.osmId, ref);
                    }
                }
            }
        };

        if (hintedKind !== undefined) {
            searchKinds([hintedKind]);
            if (bestMatches.size === 0) {
                searchKinds(
                    KIND_PRIORITY.filter((kind) => kind !== hintedKind),
                );
            }
        } else {
            searchKinds(KIND_PRIORITY);
        }

        if (bestMatches.size === 1) {
            const ref = bestMatches.values().next().value;
            if (ref) {
                return { status: 'hit', ref };
            }
        }
        return bestMatches.size > 1
            ? { status: 'ambiguous' }
            : { status: 'miss' };
    }

    private register(
        bucket: MunicipalityPlaceBucket,
        kind: PlaceKind,
        candidate: string,
        ref: PlaceRef,
    ): void {
        const normalized = normalizePlaceKey(candidate);
        if (!normalized || bucket[kind].has(normalized)) return;
        bucket[kind].set(normalized, ref);

        if (HONORIFIC_PREFIX_RE.test(normalized)) {
            const bare = normalized.replace(HONORIFIC_PREFIX_RE, '').trim();
            if (bare && !bucket[kind].has(bare)) {
                bucket[kind].set(bare, ref);
            }
        }
    }
}
