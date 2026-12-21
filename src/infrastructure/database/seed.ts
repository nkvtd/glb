import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { places as placesTable } from '../../core/schema.js';
import { logger } from '../logging/logger.js';
import { type DbOrTx, db, pool } from './db.js';

type AdministrativeType = 'urban' | 'rural';

type GeoJsonFeature = {
    type: 'Feature';
    properties: {
        ADM1_MK: string;
        ADM1_EN: string;
        ADM1_PCODE: string;
        ADM2_MK: string;
        ADM2_EN: string;
        ADM2_PCODE: string;
        ADM2_TYPE: AdministrativeType;
        PCODEX: string;
    };
    geometry: {
        type: 'Polygon' | 'MultiPolygon';
        coordinates: unknown;
    };
};

type GeoJsonFeatureCollection = {
    type: 'FeatureCollection';
    features: GeoJsonFeature[];
};

type OsmPlaceRecord = {
    osmId: string;
    kind: 'settlement' | 'neighborhood' | 'street';
    name: string;
    nameMk: string | null;
    nameEn: string | null;
    altNames: string[];
    lng: number;
    lat: number;
};

const DATA_DIR = path.resolve(process.cwd(), 'data');

const ADMBNDA_FILE = path.join(DATA_DIR, 'mkd_admbnda_adm2_2025_AB.geojson');

const OSM_PLACES_FILE = path.join(DATA_DIR, 'mkd_places_osm_2026.json');

const PLACES_BATCH_SIZE = 500;

async function seedMunicipalities(tx: DbOrTx): Promise<number> {
    const raw = await readFile(ADMBNDA_FILE, 'utf8');
    const geojson = JSON.parse(raw) as GeoJsonFeatureCollection;

    if (geojson.type !== 'FeatureCollection') {
        throw new Error('Expected a GeoJSON FeatureCollection');
    }

    for (const feature of geojson.features) {
        const p = feature.properties;

        if (!p.PCODEX || !p.ADM2_PCODE) {
            throw new Error('Municipality is missing PCODEX or ADM2_PCODE');
        }

        const geometryJson = JSON.stringify(feature.geometry);

        await tx.execute(sql`
            INSERT INTO municipalities (
                code,
                municipality_code,
                name_mk,
                name_en,
                region_code,
                region_name_mk,
                region_name_en,
                morphological_type,
                center_geom,
                boundary_geom
            )
            VALUES (
                ${p.PCODEX},
                ${p.ADM2_PCODE},
                ${p.ADM2_MK.trim()},
                ${p.ADM2_EN.trim()},
                ${p.ADM1_PCODE},
                ${p.ADM1_MK.trim()},
                ${p.ADM1_EN.trim()},
                ${p.ADM2_TYPE},
                ST_PointOnSurface(
                    ST_Multi(
                        ST_SetSRID(
                            ST_GeomFromGeoJSON(${geometryJson}),
                            4326
                        )
                    )
                ),
                ST_Multi(
                    ST_SetSRID(
                        ST_GeomFromGeoJSON(${geometryJson}),
                        4326
                    )
                )
            )
            ON CONFLICT (code) DO UPDATE SET
                municipality_code = EXCLUDED.municipality_code,
                name_mk = EXCLUDED.name_mk,
                name_en = EXCLUDED.name_en,
                region_code = EXCLUDED.region_code,
                region_name_mk = EXCLUDED.region_name_mk,
                region_name_en = EXCLUDED.region_name_en,
                morphological_type = EXCLUDED.morphological_type,
                center_geom = EXCLUDED.center_geom,
                boundary_geom = EXCLUDED.boundary_geom;
        `);
    }

    return geojson.features.length;
}

async function seedPlaces(tx: DbOrTx): Promise<number> {
    const placesRaw = await readFile(OSM_PLACES_FILE, 'utf8');
    const placeRecords = JSON.parse(placesRaw) as OsmPlaceRecord[];

    for (let i = 0; i < placeRecords.length; i += PLACES_BATCH_SIZE) {
        const batch = placeRecords.slice(i, i + PLACES_BATCH_SIZE);
        await tx
            .insert(placesTable)
            .values(
                batch.map((p) => ({
                    osmId: p.osmId,
                    kind: p.kind,
                    name: p.name,
                    nameMk: p.nameMk,
                    nameEn: p.nameEn,
                    altNames: p.altNames,
                    geom: `SRID=4326;POINT(${p.lng} ${p.lat})`,
                })),
            )
            .onConflictDoUpdate({
                target: placesTable.osmId,
                set: {
                    kind: sql`excluded.kind`,
                    name: sql`excluded.name`,
                    nameMk: sql`excluded.name_mk`,
                    nameEn: sql`excluded.name_en`,
                    altNames: sql`excluded.alt_names`,
                    geom: sql`excluded.geom`,
                },
            });
    }

    await tx.execute(sql`UPDATE places SET municipality_code = NULL`);

    await tx.execute(sql`
        UPDATE places p
        SET municipality_code = m.code
        FROM municipalities m
        WHERE ST_Covers(m.boundary_geom, p.geom)
    `);

    return placeRecords.length;
}

async function seed() {
    const { municipalitiesCount, placesCount } = await db.transaction(
        async (tx) => {
            const municipalitiesCount = await seedMunicipalities(tx);
            const placesCount = await seedPlaces(tx);
            return { municipalitiesCount, placesCount };
        },
    );

    logger.info(
        `[Seeder] seeded ${municipalitiesCount} municipalities and ${placesCount} places.`,
    );
}

try {
    await seed();
} catch (error) {
    logger.error(`[Seeder] seeding GIS data failed:\n%O`, error);
    process.exitCode = 1;
} finally {
    await pool.end();
    logger.close();
}
