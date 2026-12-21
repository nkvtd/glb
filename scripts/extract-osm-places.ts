import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';

export type OsmPlaceSeed = {
    osmId: string; // "node/12345" or "way/67890"
    kind: 'settlement' | 'neighborhood' | 'street';
    name: string;
    nameMk: string | null;
    nameEn: string | null;
    altNames: string[];
    lng: number;
    lat: number;
};

type OsmItem = {
    type?: string;
    id?: number;
    lat?: number;
    lon?: number;
    refs?: number[];
    tags?: Record<string, string>;
};

type MatchedWay = {
    id: number;
    name: string;
    nameMk: string | null;
    nameEn: string | null;
    altNames: string[];
    refs: number[];
};

type StreetSegment = {
    osmId: string;
    name: string;
    nameMk: string | null;
    nameEn: string | null;
    altNames: string[];
    lng: number;
    lat: number;
};

type Cluster = {
    members: StreetSegment[];
    sumLng: number;
    sumLat: number;
};

const SETTLEMENT_PLACES = new Set(['city', 'town', 'village', 'hamlet']);
const NEIGHBORHOOD_PLACES = new Set([
    'suburb',
    'quarter',
    'neighbourhood',
    'locality',
]);
const STREET_HIGHWAYS = new Set([
    'motorway',
    'trunk',
    'primary',
    'secondary',
    'tertiary',
    'unclassified',
    'residential',
    'living_street',
    'pedestrian',
    'service',
    'road',
]);
const BATCH_DIVIDER = ';';

function round6(value: number): number {
    return Math.round(value * 1e6) / 1e6;
}

function tag(tags: Record<string, string>, key: string): string | undefined {
    return tags[key];
}

function extractNames(tags: Record<string, string>) {
    const nameMk = tags['name:mk']?.trim() || null;
    const nameEn = tags['name:en']?.trim() || null;
    const name = tag(tags, 'name')?.trim() || nameMk || nameEn || '';
    const altNames: string[] = [];
    const seen = new Set<string>();
    for (const key of ['alt_name', 'old_name', 'short_name']) {
        const raw = tags[key];
        if (!raw) continue;
        for (const part of raw.split(BATCH_DIVIDER)) {
            const alt = part.trim();
            if (alt && !seen.has(alt)) {
                seen.add(alt);
                altNames.push(alt);
            }
        }
    }
    return { name, nameMk, nameEn, altNames };
}

async function run() {
    const inputPath = process.argv[2] ?? 'data/macedonia-latest.osm.pbf';
    const outputPath = path.resolve(
        process.cwd(),
        'data/mkd_places_osm_2026.json',
    );

    const records: OsmPlaceSeed[] = [];
    const matchedWays: MatchedWay[] = [];
    const neededNodeIds = new Set<number>();

    for await (const raw of createOSMStream(inputPath)) {
        const item = raw as OsmItem;
        const tags = item.tags;
        if (!tags || typeof item.id !== 'number') continue;

        if (item.type === 'node') {
            const place = tag(tags, 'place');
            const kind =
                place && SETTLEMENT_PLACES.has(place)
                    ? 'settlement'
                    : place && NEIGHBORHOOD_PLACES.has(place)
                      ? 'neighborhood'
                      : null;
            if (!kind) continue;
            const names = extractNames(tags);
            if (!names.name) continue;
            if (typeof item.lat !== 'number' || typeof item.lon !== 'number') {
                continue;
            }
            records.push({
                osmId: `node/${item.id}`,
                kind,
                ...names,
                lng: round6(item.lon),
                lat: round6(item.lat),
            });
        } else if (item.type === 'way') {
            const highway = tag(tags, 'highway');
            if (!highway || !STREET_HIGHWAYS.has(highway)) continue;
            const names = extractNames(tags);
            if (!names.name) continue;
            if (!item.refs || item.refs.length < 1) continue;
            matchedWays.push({ id: item.id, ...names, refs: item.refs });
            for (const ref of item.refs) {
                neededNodeIds.add(ref);
            }
        }
    }

    const nodeCoords = new Map<number, { lng: number; lat: number }>();
    for await (const raw of createOSMStream(inputPath)) {
        const item = raw as OsmItem;
        if (item.type !== 'node' || typeof item.id !== 'number') continue;
        if (!neededNodeIds.has(item.id)) continue;
        if (typeof item.lat !== 'number' || typeof item.lon !== 'number') {
            continue;
        }
        nodeCoords.set(item.id, { lng: item.lon, lat: item.lat });
    }

    const segments: StreetSegment[] = [];
    for (const way of matchedWays) {
        let sumLng = 0;
        let sumLat = 0;
        let count = 0;
        for (const ref of way.refs) {
            const coords = nodeCoords.get(ref);
            if (!coords) continue;
            sumLng += coords.lng;
            sumLat += coords.lat;
            count++;
        }
        if (count === 0) continue;
        segments.push({
            osmId: `way/${way.id}`,
            name: way.name,
            nameMk: way.nameMk,
            nameEn: way.nameEn,
            altNames: way.altNames,
            lng: round6(sumLng / count),
            lat: round6(sumLat / count),
        });
    }

    const groups = new Map<string, StreetSegment[]>();
    for (const segment of segments) {
        const key = segment.name.trim().toLowerCase();
        const group = groups.get(key);
        if (group) group.push(segment);
        else groups.set(key, [segment]);
    }

    for (const group of groups.values()) {
        const clusters: Cluster[] = [];
        for (const segment of group) {
            let joined = false;
            for (const cluster of clusters) {
                const meanLng = cluster.sumLng / cluster.members.length;
                const meanLat = cluster.sumLat / cluster.members.length;
                if (
                    Math.hypot(segment.lng - meanLng, segment.lat - meanLat) <=
                    0.01
                ) {
                    cluster.members.push(segment);
                    cluster.sumLng += segment.lng;
                    cluster.sumLat += segment.lat;
                    joined = true;
                    break;
                }
            }
            if (!joined) {
                clusters.push({
                    members: [segment],
                    sumLng: segment.lng,
                    sumLat: segment.lat,
                });
            }
        }

        for (const cluster of clusters) {
            const first = cluster.members[0];
            if (!first) continue;
            const nameMk =
                cluster.members.find((m) => m.nameMk !== null)?.nameMk ?? null;
            const nameEn =
                cluster.members.find((m) => m.nameEn !== null)?.nameEn ?? null;
            const altNames: string[] = [];
            const seen = new Set<string>();
            for (const member of cluster.members) {
                for (const alt of member.altNames) {
                    if (!seen.has(alt)) {
                        seen.add(alt);
                        altNames.push(alt);
                    }
                }
            }
            const size = cluster.members.length;
            records.push({
                osmId: first.osmId,
                kind: 'street',
                name: first.name,
                nameMk,
                nameEn,
                altNames,
                lng: round6(cluster.sumLng / size),
                lat: round6(cluster.sumLat / size),
            });
        }
    }

    records.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
        if (a.osmId !== b.osmId) return a.osmId < b.osmId ? -1 : 1;
        return 0;
    });

    const json = `${JSON.stringify(records, null, 2)}\n`;
    await writeFile(outputPath, json, 'utf8');

    const counts = { settlement: 0, neighborhood: 0, street: 0 };
    for (const record of records) {
        counts[record.kind]++;
    }
    console.log(`[extract-osm-places] input: ${inputPath}`);
    console.log(
        `[extract-osm-places] settlement: ${counts.settlement}, neighborhood: ${counts.neighborhood}, street: ${counts.street}, total: ${records.length}`,
    );
    console.log(
        `[extract-osm-places] wrote ${outputPath} (${Buffer.byteLength(json)} bytes)`,
    );
}

try {
    await run();
} catch (error) {
    console.error('[extract-osm-places] extraction failed:', error);
    process.exitCode = 1;
}
