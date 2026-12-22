import { sql } from 'drizzle-orm';
import * as schema from '../../core/schema.js';
import type { DbOrTx } from '../../infrastructure/database/db.js';
import { logger } from '../../infrastructure/logging/logger.js';
import { normalizePlaceName } from './strategies/util/text.js';

export type MunicipalityRef = {
    readonly code: string;
    readonly nameMk: string;
    readonly nameEn: string;
    readonly regionCode: string;
};

const MAX_COORDS_CACHE_SIZE = 2_000;

export class MunicipalityResolver {
    private readonly db: DbOrTx;
    private readonly codeIndex = new Map<string, MunicipalityRef>();
    private readonly nameIndex = new Map<string, MunicipalityRef>();
    private readonly regionIndex = new Map<string, MunicipalityRef[]>();
    private readonly coordsCache = new Map<string, MunicipalityRef | null>();
    private initialized = false;

    constructor(db: DbOrTx) {
        this.db = db;
    }

    async init(): Promise<void> {
        if (this.initialized) return;

        const rows = await this.db
            .select({
                code: schema.municipalities.code,
                nameMk: schema.municipalities.nameMk,
                nameEn: schema.municipalities.nameEn,
                regionCode: schema.municipalities.regionCode,
            })
            .from(schema.municipalities);

        const nameEntries: Array<[string, MunicipalityRef]> = [];

        const seenInRegion = new Set<string>();

        for (const row of rows) {
            const regionCode = row.regionCode.trim().toUpperCase();
            const ref: MunicipalityRef = {
                code: row.code.trim().toUpperCase(),
                nameMk: row.nameMk.trim(),
                nameEn: row.nameEn.trim(),
                regionCode,
            };

            this.codeIndex.set(ref.code, ref);

            nameEntries.push([normalizePlaceName(ref.nameMk), ref]);
            nameEntries.push([normalizePlaceName(ref.nameEn), ref]);

            const dedupeKey = `${regionCode}:${normalizePlaceName(ref.nameMk)}`;

            if (!seenInRegion.has(dedupeKey)) {
                seenInRegion.add(dedupeKey);
                const list = this.regionIndex.get(regionCode) ?? [];
                list.push(ref);
                this.regionIndex.set(regionCode, list);
            }
        }

        nameEntries.sort((a, b) => b[0].length - a[0].length);

        for (const [normalizedName, ref] of nameEntries) {
            this.nameIndex.set(normalizedName, ref);
        }
        this.initialized = true;

        logger.info(
            `[MunicipalityResolver] initialized ${this.codeIndex.size} municipalities across ${this.regionIndex.size} regions.`,
        );
    }

    resolveCode(code?: string | null): MunicipalityRef | null {
        if (!code) return null;
        return this.codeIndex.get(code.trim().toUpperCase()) ?? null;
    }

    resolveText(rawText?: string | null): MunicipalityRef | null {
        if (!rawText) return null;

        const normalized = normalizePlaceName(rawText);
        if (!normalized) return null;

        const exact = this.nameIndex.get(normalized);
        if (exact) return exact;

        for (const segment of normalized.split('-')) {
            const match = this.nameIndex.get(segment);
            if (match) return match;
        }

        const spaceNormalized = normalized.replace(/-/g, ' ');

        for (const [name, ref] of this.nameIndex.entries()) {
            if (
                normalized.includes(name) ||
                spaceNormalized.includes(name.replace(/-/g, ' '))
            ) {
                return ref;
            }
        }
        return null;
    }

    async resolveCoords(
        lng?: number | null,
        lat?: number | null,
    ): Promise<MunicipalityRef | null> {
        if (
            lng === undefined ||
            lng === null ||
            lat === undefined ||
            lat === null ||
            !Number.isFinite(lng) ||
            !Number.isFinite(lat)
        ) {
            return null;
        }
        const key = `${lng},${lat}`;

        if (this.coordsCache.has(key)) {
            return this.coordsCache.get(key) ?? null;
        }

        const point = sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)`;

        const [row] = await this.db
            .select({
                code: schema.municipalities.code,
                nameMk: schema.municipalities.nameMk,
                nameEn: schema.municipalities.nameEn,
                regionCode: schema.municipalities.regionCode,
            })
            .from(schema.municipalities)
            .where(
                sql`ST_Covers(${schema.municipalities.boundaryGeom}, ${point})`,
            )
            .limit(1);

        const resolved: MunicipalityRef | null =
            row?.code && row.nameMk
                ? (this.codeIndex.get(row.code.trim().toUpperCase()) ?? {
                      code: row.code.trim().toUpperCase(),
                      nameMk: row.nameMk.trim(),
                      nameEn: row.nameEn.trim(),
                      regionCode: row.regionCode.trim().toUpperCase(),
                  })
                : null;

        this.setCoordsCache(key, resolved);

        return resolved;
    }

    resolveRegion(regionCode?: string | null): readonly MunicipalityRef[] {
        if (!regionCode) return [];
        return this.regionIndex.get(regionCode.trim().toUpperCase()) ?? [];
    }

    private setCoordsCache(key: string, value: MunicipalityRef | null): void {
        if (this.coordsCache.size >= MAX_COORDS_CACHE_SIZE) {
            const oldestKey = this.coordsCache.keys().next().value;
            if (oldestKey !== undefined) {
                this.coordsCache.delete(oldestKey);
            }
        }

        this.coordsCache.set(key, value);
    }
}
