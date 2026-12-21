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

type MunicipalityPlaceBucket = Record<PlaceKind, Map<string, PlaceRef>>;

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

        const bucket = this.placeIndex.get(
            municipalityCode.trim().toUpperCase(),
        );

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

        for (const segment of specificSegments) {
            for (const part of segment.split(INLINE_PREFIX_SPLIT_RE)) {
                const cleaned = part
                    .replace(/[„“”"]/g, '')
                    .replace(/\s*\([^)]*\)/g, '')
                    .replace(/\s+бр\.?\s*\d+\S*$/iu, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                if (!cleaned) continue;

                const hit = this.lookupSegment(bucket, cleaned);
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
                    const streetKey = normalizePlaceName(
                        withoutHouseNumber.trim(),
                    );
                    const streetHit = bucket.street.get(streetKey);
                    if (streetHit) return streetHit;
                }
            }
        }

        return null;
    }

    private lookupSegment(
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
            const strippedKey = normalizePlaceName(stripped.trim());

            let hit = bucket[hintedKind].get(strippedKey) ?? null;
            if (!hit) {
                hit =
                    KIND_PRIORITY.map((kind) =>
                        bucket[kind].get(strippedKey),
                    ).find((entry) => entry !== undefined) ?? null;
            }
            if (!hit) {
                const rawKey = normalizePlaceName(cleaned);
                hit =
                    KIND_PRIORITY.map((kind) => bucket[kind].get(rawKey)).find(
                        (entry) => entry !== undefined,
                    ) ?? null;
            }
            return hit;
        }

        const key = normalizePlaceName(cleaned);
        return (
            KIND_PRIORITY.map((kind) => bucket[kind].get(key)).find(
                (entry) => entry !== undefined,
            ) ?? null
        );
    }

    private register(
        bucket: MunicipalityPlaceBucket,
        kind: PlaceKind,
        candidate: string,
        ref: PlaceRef,
    ): void {
        const normalized = normalizePlaceName(candidate);
        if (!normalized || bucket[kind].has(normalized)) return;
        bucket[kind].set(normalized, ref);
    }
}
