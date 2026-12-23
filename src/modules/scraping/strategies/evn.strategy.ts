import type { EvnReportInsert } from '../../../core/types/evn.js';
import {
    type EvnItem,
    evnResponseSchema,
} from '../../../core/validation/evn.js';
import type { MunicipalityResolver } from '../municipality-resolver.js';
import type { PlaceResolver } from '../place-resolver.js';
import type { ScrapingStrategy } from '../strategy.interface.js';
import { fetchJson } from './util/fetch.js';
import { formatEwktPoint } from './util/geo.js';
import { hashExternalId } from './util/hash.js';
import { ensurePeriod, expandPlaceList, toTitleCase } from './util/text.js';
import { deriveLifecycleStatus } from './util/time.js';

const ADDRESS_CHUNK_SPLIT_RE =
    /\s+и\s+(?:дел\s+од\s+)?(?:корисниците\s+)?(?:(?:на|во|од)\s+)?(?=(?:ул\.|улица|бул\.|булевар|нас\.|населба|нс\.|с\.|село)\s*)/iu;

const ADDRESS_PLACE_RE =
    /(?:^|[\s,;(–—-])((?:ул\.|улица|бул\.|булевар|нас\.|населба|нс\.|с\.|село)\s*[^,;()–—]+)/giu;

const TRAILING_CLAUSE_RE =
    /\s+(?:околу|со\s+подулици|подулици|бр\.?\s*\d|ламела|локациски|према|односно|како\s+и|во\s+близина|ќе\s+останат|ќе\s+бидат|и\s+(?:дел\s+од|објектите|корисниците|на|во|од)(?=\s|$)).*$/iu;

const NUMBERED_STREET_RE = /^(?:ул\.|улица|бул\.|булевар)\s*\d+$/iu;

const PLACE_PREFIX_RE =
    /^(?:(?:ул\.|бул\.|нас\.|нс\.|с\.)\s*|(?:улица|булевар|населба|село)\s+)+/iu;

const UNPREFIXED_STREET_SKIP_RE =
    /^(?:бр\.?\s*\d|објект|корисниц|потрошувач|инд\.|односно|ќе\s|без\s|како\s+и|околу|во\s|на\s|од\s|за\s|со\s|подулиц|ламела|лево|десно|месност|репетитор|пвпп|хпп|\d)/iu;

const STREET_LIST_START_RE = /^(?:ул\.|улица|бул\.|булевар)\s*/iu;

const SETTLEMENT_PLACE_RE = /(?:^|[\s,;(–—-])((?:с\.|село)\s*[^,;()–—]+)/giu;

const COMMERCIAL_KEYWORD_RE =
    /^(?:бензинска|фирма|хотел|конзум|хидроелектран|граничен\s+премин|бп\s|фвц\s|тс\s)/iu;

const VILLAGE_LIST_SEED_RE = /(?:^|\s)селата\s+/iu;

const VILLAGE_LIST_PREFIX_RE = /^(?:с\.|село)\s*/iu;

export class EvnStrategy
    implements ScrapingStrategy<EvnItem[], EvnReportInsert>
{
    readonly source = 'evn';
    readonly url: string;
    readonly category = 'power' as const;
    readonly target = 'reports';
    readonly schedule: string;
    private readonly municipalityResolver: MunicipalityResolver;
    private readonly placeResolver: PlaceResolver;

    constructor(
        url: string,
        schedule: string,
        municipalityResolver: MunicipalityResolver,
        placeResolver: PlaceResolver,
    ) {
        this.url = url;
        this.schedule = schedule;
        this.municipalityResolver = municipalityResolver;
        this.placeResolver = placeResolver;
    }

    async fetch(): Promise<EvnItem[]> {
        return fetchJson(this.url, evnResponseSchema);
    }

    async parse(items: EvnItem[]): Promise<EvnReportInsert[]> {
        const now = new Date();

        return items.flatMap((item) => {
            const place = item.nasMesto.trim();
            const address = item.adresa.trim();
            const type = item.tipPrekin.trim();
            const voltageLevel = item.napNivo.trim();

            const endsAt = item.kraj > item.pocetok ? item.kraj : null;
            const status = deriveLifecycleStatus(now, item.pocetok, endsAt);

            const baseLocationLabel = this.formatLocation(place);

            const municipalityCode =
                this.municipalityResolver.resolveText(baseLocationLabel)
                    ?.code ??
                this.municipalityResolver.resolveText(place)?.code ??
                null;

            let locationLabels: string[];

            if (baseLocationLabel.includes(',')) {
                locationLabels = this.extractSettlementLabels(
                    baseLocationLabel,
                    address,
                );
            } else {
                const addressLocations = this.extractAddressLocations(
                    address,
                    baseLocationLabel,
                );
                locationLabels =
                    addressLocations.length > 0
                        ? addressLocations.map(
                              (location) => `${location}, ${baseLocationLabel}`,
                          )
                        : [baseLocationLabel];
            }

            return locationLabels.map((locationLabel) => {
                const placeRef = this.placeResolver.resolve(
                    municipalityCode,
                    locationLabel,
                );
                return {
                    externalId:
                        locationLabels.length === 1
                            ? this.buildExternalId(
                                  item,
                                  type,
                                  place,
                                  address,
                                  voltageLevel,
                              )
                            : this.buildExternalId(
                                  item,
                                  type,
                                  place,
                                  address,
                                  voltageLevel,
                                  locationLabel.toLowerCase(),
                              ),
                    source: this.source,
                    category: this.category,
                    title: this.formatTitle(type, locationLabel),
                    description: this.formatDescription(address),
                    municipalityCode: municipalityCode,
                    locationLabel: locationLabel,
                    geom: placeRef
                        ? formatEwktPoint(placeRef.lng, placeRef.lat)
                        : null,
                    status: status,
                    observedAt: now,
                    startsAt: item.pocetok,
                    endsAt: endsAt,
                    rawPayload: {
                        interruptionId: item.prekinID,
                        distributionCenterId: item.kecId,
                        interruptionType: type,
                        place: place,
                        address: address,
                        start: item.pocetok,
                        end: item.kraj,
                        voltageLevel: voltageLevel,
                    },
                };
            });
        });
    }

    private extractAddressLocations(
        address: string,
        municipality: string,
    ): string[] {
        const seen = new Set<string>();
        const locations: string[] = [];
        const withoutParens = address.replace(/\([^)]*\)/g, ' ');

        const seedMatch = VILLAGE_LIST_SEED_RE.exec(withoutParens);
        if (seedMatch) {
            const tail = withoutParens.slice(
                seedMatch.index + seedMatch[0].length,
            );
            const clause = tail.replace(TRAILING_CLAUSE_RE, '');
            const dotIndex = clause.indexOf('.');
            const listSource =
                dotIndex === -1 || VILLAGE_LIST_PREFIX_RE.test(clause)
                    ? clause
                    : clause.slice(0, dotIndex);
            const villages = this.normalizeVillageList(
                expandPlaceList([listSource]),
                municipality,
            );
            if (villages.length > 0) return villages;
        }

        const trimmed = withoutParens.trim();
        const prefixMatch = VILLAGE_LIST_PREFIX_RE.exec(trimmed);
        if (prefixMatch) {
            const rest = trimmed.slice(prefixMatch[0].length);
            const villages = this.normalizeVillageList(
                expandPlaceList([rest.replace(TRAILING_CLAUSE_RE, '')]),
                municipality,
            );
            if (villages.length > 0) return villages;
        }

        const pushCandidate = (raw: string): void => {
            const cased = this.normalizeLocationCandidate(raw, municipality);
            if (cased === null) return;

            const key = cased.toLowerCase();

            if (seen.has(key)) return;

            seen.add(key);
            locations.push(cased);
        };

        const isStreetList = STREET_LIST_START_RE.test(withoutParens.trim());

        for (const [index, segment] of withoutParens.split(',').entries()) {
            if (
                isStreetList &&
                index > 0 &&
                !PLACE_PREFIX_RE.test(segment.trim())
            ) {
                const stripped = segment.trim().replace(/^дел\s+од\s+/iu, '');
                if (!stripped || UNPREFIXED_STREET_SKIP_RE.test(stripped)) {
                    continue;
                }

                let matched = false;

                for (const chunk of stripped.split(ADDRESS_CHUNK_SPLIT_RE)) {
                    for (const match of chunk.matchAll(ADDRESS_PLACE_RE)) {
                        matched = true;
                        pushCandidate(match[1] ?? '');
                    }
                }

                if (!matched) {
                    pushCandidate(`ул. ${stripped}`);
                }

                continue;
            }

            for (const chunk of segment.split(ADDRESS_CHUNK_SPLIT_RE)) {
                for (const match of chunk.matchAll(ADDRESS_PLACE_RE)) {
                    pushCandidate(match[1] ?? '');
                }
            }
        }

        return locations;
    }

    private extractSettlementLabels(
        baseLocationLabel: string,
        address: string,
    ): string[] {
        const municipality = baseLocationLabel
            .slice(baseLocationLabel.lastIndexOf(',') + 1)
            .trim();
        const withoutParens = address.replace(/\([^)]*\)/g, ' ');
        const seen = new Set<string>();
        const settlements: string[] = [];

        for (const match of withoutParens.matchAll(SETTLEMENT_PLACE_RE)) {
            // shortcut: directional pairs (С.Мало и Големо X) don't expand here because the prefix must survive the и-split filter, upgrade if live data shows that shape
            for (const part of expandPlaceList([match[1] ?? ''])) {
                if (!PLACE_PREFIX_RE.test(part.trim())) continue;
                const settlement = this.normalizeLocationCandidate(
                    part,
                    municipality,
                );
                if (settlement === null) continue;
                const key = settlement.toLowerCase();
                if (seen.has(key)) continue;
                seen.add(key);
                settlements.push(settlement);
            }
        }

        return settlements.length >= 2
            ? settlements.map((settlement) => `${settlement}, ${municipality}`)
            : [baseLocationLabel];
    }

    private normalizeVillageList(
        items: readonly string[],
        municipality: string,
    ): string[] {
        const seen = new Set<string>();
        const villages: string[] = [];

        for (const item of items) {
            if (
                UNPREFIXED_STREET_SKIP_RE.test(item) ||
                COMMERCIAL_KEYWORD_RE.test(item)
            ) {
                continue;
            }

            const cased = this.normalizeLocationCandidate(item, municipality);
            if (cased === null) continue;

            const key = cased.toLowerCase();
            if (seen.has(key)) continue;

            seen.add(key);
            villages.push(cased);
        }

        return villages;
    }

    private normalizeLocationCandidate(
        raw: string,
        municipality: string,
    ): string | null {
        const escapedMunicipality = municipality.replace(
            /[.*+?^${}()|[\]\\]/g,
            '\\$&',
        );
        const municipalitySuffixRe = new RegExp(
            `(?:^|\\s)во\\s+${escapedMunicipality}\\s*$`,
            'iu',
        );
        let candidate = raw.trim().replace(TRAILING_CLAUSE_RE, '');

        candidate = candidate
            .replace(municipalitySuffixRe, '')
            .replace(/[.,;:–—-]+$/u, '')
            .replace(/\s+бр\.?\s*\d+\S*$/iu, '');

        if (!NUMBERED_STREET_RE.test(candidate)) {
            candidate = candidate.replace(/\s+\d+\p{L}?(?:[/-]\S+)?$/iu, '');
        }

        candidate = candidate
            .replace(/(ул\.|бул\.|нас\.|нс\.|с\.|св\.)(?=\S)/giu, '$1 ')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/[.,;:–—-]+$/u, '');

        if (!candidate) return null;

        const bare = candidate.replace(PLACE_PREFIX_RE, '').trim();

        if (!bare || bare.toLowerCase() === municipality.trim().toLowerCase()) {
            return null;
        }

        const display = candidate.replace(/^(?:с\.|село)\s+/iu, '');

        return toTitleCase(display)
            .replace(/\sИ\s/g, ' и ')
            .replace(/(?<=\p{N}-)\p{Lu}(?=\p{Ll})/gu, (letter) =>
                letter.toLowerCase(),
            )
            .replace(
                /^(ул\.|улица|бул\.|булевар|нас\.|населба|нс\.)(?=\s)/iu,
                (prefix) => prefix.toLowerCase(),
            );
    }

    private buildExternalId(
        item: EvnItem,
        type: string,
        place: string,
        address: string,
        voltageLevel: string,
        subLocation?: string,
    ): string {
        return hashExternalId(
            item.kecId,
            type,
            place,
            address,
            item.pocetok.toISOString(),
            item.kraj.toISOString(),
            voltageLevel,
            ...(subLocation === undefined ? [] : [subLocation]),
        );
    }

    private formatTitle(type: string, locationLabel: string): string {
        return `${type}: ${locationLabel}`;
    }

    private formatLocation(raw: string): string {
        const withoutParens = raw.replace(/\s*\([^)]+\)\s*$/, '').trim();

        if (withoutParens === 'МАВРОВО-РОСТУШЕ') {
            return 'Маврово и Ростуша';
        }

        const match = withoutParens.match(/^(.+?)(?<!\s)-(?!\s)(.+)$/);
        const [, rawMunicipality, rawSettlementPart] = match ?? [];

        if (!rawMunicipality || !rawSettlementPart) {
            return toTitleCase(withoutParens.replace(/\s*-\s*/g, '-'));
        }

        const municipality = toTitleCase(
            rawMunicipality.replace(/\s*-\s*/g, '-').trim(),
        );

        const rawSettlement = rawSettlementPart
            .replace(/^СКОПЈЕ-/i, '')
            .replace(/\s*-\s*/g, ' / ')
            .trim();

        const settlement = toTitleCase(rawSettlement);

        if (!settlement || settlement === municipality) {
            return municipality;
        }

        return `${settlement}, ${municipality}`;
    }

    private formatDescription(raw: string): string {
        const cleaned = ensurePeriod(
            raw
                .replace(/,(?!\s|\d)/g, ', ')
                .replace(/\s+/g, ' ')
                .trim(),
        );

        const isProse =
            /^(поради|заради|технички|потребно|ќе останат|потрошувачите|корисниците|без |прекини|во )/iu.test(
                cleaned,
            );

        return isProse
            ? cleaned
            : `Без електрична енергија ќе останат корисниците во: ${cleaned}`;
    }
}
