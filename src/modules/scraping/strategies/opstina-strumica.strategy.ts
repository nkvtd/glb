import type { OpstinaStrumicaReportInsert } from '../../../core/types/opstina-strumica.js';
import {
    type OpstinaStrumicaPost,
    opstinaStrumicaResponseSchema,
} from '../../../core/validation/opstina-strumica.js';
import type { PlaceResolver } from '../place-resolver.js';
import type { ScrapingStrategy } from '../strategy.interface.js';
import { BROWSER_JSON_HEADERS, fetchJson } from './util/fetch.js';
import { formatEwktPoint } from './util/geo.js';
import { hashExternalId } from './util/hash.js';
import {
    decodeHtmlText,
    dropLeadingHeader,
    expandPlaceList,
    formatMacedonianList,
    formatSummarySentences,
    scanCapitalizedList,
    splitSentences,
} from './util/text.js';
import {
    buildLocalWindow,
    deriveLifecycleStatus,
    formatIsoDay,
    parseWordPressPublishDate,
} from './util/time.js';

const STRUMICA_MUNICIPALITY_CODE = 'MK0041000';
const STRUMICA_TOWN = 'Струмица';
const TITLE_NOISE_RE = /градоначалник|(?<!\p{L})пожар(?!\p{L})/iu;
const BODY_NOISE_RE = /Interreg|отпад/iu;
const WATER_SIGNAL_RE = /за\s+пиење|че[сш]м|водоснабд|водоводн/iu;
const BAN_LIFT_RE =
    /укинува(?:т)?\s+(?:претходно\s+издадената\s+)?забрана(?:та)?|забрана(?:та)?\s+(?:важеше|повеќе\s+не\s+важи|е\s+повлечен[ао]?)|забрана(?:та)?(?:\s+\p{L}+){0,4}\s+е\s+укинат[ао]?|можат\s+непречено/iu;
const ALL_CLEAR_RE =
    /(?<!не\s+е\s+)безбедна\s+(?:и\s+исправна\s+)?за\s+пиење|(?<!не\s+е\s+)здравствено\s+исправна/iu;
const SUPPLY_OUTAGE_RE = /прекин\s+во\s+водоснабдувањето/iu;
const BAN_RE =
    /(?<!\p{L})забран|не\s+е\s+(?:здравствено\s+)?(?:исправн[ао]?|безбедн[ао]?)|не\s+е\s+за\s+пиење|не\s+смее\s+да\s+се\s+пие|не\s+ја\s+користи(?:т|ш)/iu;
const CLOSED_RE = /нормализиран|завршен|пуштен(?:о)?|укинат(?:а)?/iu;
const BAN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const OUTAGE_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const BOILERPLATE_RE = /\s*(?:Со\s+почит|Прилог\b).*$/isu;
const FOUNTAIN_RE = /че[сш]м\p{L}*\s*„([^“”]+)“/iu;
const STADIUM_RE = /че[сш]мата\s+на\s+стадионот/iu;
const SETTLEMENT_ANCHOR_RE = /населен\p{L}*\s+мест\p{L}*\s+/gu;
const VILLAGE_ANCHOR_RE = /(?<!\p{L})во\s+с\.\s*/gu;
const TOWN_ANCHOR_RE = /(?<!\p{L})во\s+/gu;
const TOWN_STOP_WORDS = new Set([
    'Општина',
    'Центарот',
    'Центар',
    'Република',
    'ЈПКД',
    'ЈП',
    'Училиштето',
    'Програмата',
    'Буџетот',
]);
const MULTI_DAY_RE =
    /(?:во\s+период(?:от)?\s+)?од\s+(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*г(?:од(?:ина|\.)?)?)?\s*до\s+(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*г(?:од(?:ина|\.)?)?)?/iu;
const DAY_RE = /(\d{1,2})\.(\d{1,2})\.(\d{4})/u;
const TIME_RE =
    /од\s+(\d{1,2})(?::(\d{2}))?\s*(?:часот\s+)?до\s+(\d{1,2})(?::(\d{2}))?/iu;

type IncidentClass = 'outage' | 'ban';
type StrumicaClass = IncidentClass | 'all-clear';

const TITLE_SUBJECTS: Record<IncidentClass, string> = {
    outage: 'Прекин во водоснабдувањето',
    ban: 'Забрана за вода за пиење',
};

type LocationKind = 'fountain' | 'settlement' | 'stadium' | 'town';

type Location = {
    location: string;
    label: string;
    keys: string[];
    municipalityWide: boolean;
    kind: LocationKind;
};

type Entry = {
    post: OpstinaStrumicaPost;
    publishDate: Date;
    title: string;
    body: string;
    classification: StrumicaClass;
    location: Location;
    isMultiLocation: boolean;
};

type EventWindow = {
    startsAt: Date;
    endsAt: Date | null;
    status: OpstinaStrumicaReportInsert['status'];
};

function toLocation(
    location: string,
    parts: readonly string[],
    kind: LocationKind,
): Location {
    const keys = parts
        .flatMap((part) => part.split(/\s+и\s+/u))
        .map((key) => key.toLowerCase());
    return {
        location,
        label: location.endsWith(STRUMICA_TOWN)
            ? location
            : `${location}, ${STRUMICA_TOWN}`,
        keys: [...new Set(keys)],
        municipalityWide: location === STRUMICA_TOWN,
        kind,
    };
}

export class OpstinaStrumicaStrategy
    implements
        ScrapingStrategy<OpstinaStrumicaPost[], OpstinaStrumicaReportInsert>
{
    readonly source = 'opstina-strumica';
    readonly url: string;
    readonly category = 'water' as const;
    readonly target = 'reports';
    readonly schedule: string;
    private readonly placeResolver: PlaceResolver;

    constructor(url: string, schedule: string, placeResolver: PlaceResolver) {
        this.url = url;
        this.schedule = schedule;
        this.placeResolver = placeResolver;
    }

    async fetch(): Promise<OpstinaStrumicaPost[]> {
        return fetchJson(this.url, opstinaStrumicaResponseSchema, {
            headers: { ...BROWSER_JSON_HEADERS },
        });
    }

    async parse(
        posts: OpstinaStrumicaPost[],
    ): Promise<OpstinaStrumicaReportInsert[]> {
        const now = new Date();
        const entries = posts.flatMap((post): Entry[] => {
            const publishDate = parseWordPressPublishDate(post);
            if (!publishDate) return [];
            const title = this.cleanText(post.title.rendered);
            const body = this.cleanText(post.content.rendered);
            if (!title && !body) return [];
            const combined = `${title} ${body}`;
            if (
                TITLE_NOISE_RE.test(title) ||
                BODY_NOISE_RE.test(combined) ||
                !WATER_SIGNAL_RE.test(combined)
            ) {
                return [];
            }
            const classification = this.classify(combined, title);
            if (classification === null) return [];
            const locations = this.locationsFor(title, body);
            const isMultiLocation = locations.length > 1;
            return locations.map((location) => ({
                post,
                publishDate,
                title,
                body,
                classification,
                location,
                isMultiLocation,
            }));
        });

        return entries
            .filter(
                (entry): entry is Entry & { classification: IncidentClass } =>
                    entry.classification !== 'all-clear',
            )
            .map((entry) => {
                const placeRef = this.placeResolver.resolve(
                    STRUMICA_MUNICIPALITY_CODE,
                    entry.location.label,
                );
                return {
                    externalId: entry.isMultiLocation
                        ? hashExternalId(
                              entry.post.id,
                              entry.location.location.toLowerCase(),
                          )
                        : hashExternalId(entry.post.id),
                    source: this.source,
                    category: this.category,
                    title: `${TITLE_SUBJECTS[entry.classification]}: ${entry.location.location}`,
                    description: this.describe(
                        entry.title,
                        entry.post.content.rendered,
                    ),
                    municipalityCode: STRUMICA_MUNICIPALITY_CODE,
                    locationLabel: entry.location.label,
                    geom: placeRef
                        ? formatEwktPoint(placeRef.lng, placeRef.lat)
                        : null,
                    ...this.windowFor(entry, entries, now),
                    observedAt: now,
                    rawPayload: {
                        postId: entry.post.id,
                        date: entry.post.date.trim(),
                        dateGmt: entry.post.date_gmt.trim(),
                        link: entry.post.link.trim(),
                        title: entry.title,
                    },
                };
            });
    }

    private classify(combined: string, title: string): StrumicaClass | null {
        if (BAN_LIFT_RE.test(combined)) return 'all-clear';
        if (BAN_RE.test(combined)) return 'ban';
        if (ALL_CLEAR_RE.test(combined)) return 'all-clear';
        if (
            SUPPLY_OUTAGE_RE.test(combined) ||
            /^Известување за прекин/iu.test(title)
        ) {
            return 'outage';
        }
        return null;
    }

    private windowFor(
        entry: Entry & { classification: IncidentClass },
        entries: Entry[],
        now: Date,
    ): EventWindow {
        const dated =
            entry.classification === 'ban'
                ? null
                : this.datedWindow(entry.body);
        if (dated !== null) {
            return {
                ...dated,
                status: deriveLifecycleStatus(
                    now,
                    dated.startsAt,
                    dated.endsAt,
                    {
                        closed: CLOSED_RE.test(`${entry.title} ${entry.body}`),
                    },
                ),
            };
        }

        const closure = entries
            .filter(
                (candidate) =>
                    candidate.classification === 'all-clear' &&
                    candidate.publishDate > entry.publishDate &&
                    (candidate.location.municipalityWide ||
                        (candidate.location.kind === entry.location.kind &&
                            entry.location.keys.every((key) =>
                                candidate.location.keys.includes(key),
                            ))),
            )
            .map((candidate) => candidate.publishDate)
            .sort((a, b) => a.getTime() - b.getTime())[0];
        if (closure !== undefined) {
            return {
                startsAt: entry.publishDate,
                endsAt: closure,
                status: 'ended',
            };
        }

        const ttl =
            entry.classification === 'outage' ? OUTAGE_TTL_MS : BAN_TTL_MS;
        const isClosed = CLOSED_RE.test(`${entry.title} ${entry.body}`);
        return {
            startsAt: entry.publishDate,
            endsAt: null,
            status:
                isClosed || now.getTime() - entry.publishDate.getTime() > ttl
                    ? 'ended'
                    : 'ongoing',
        };
    }

    private datedWindow(body: string): { startsAt: Date; endsAt: Date } | null {
        const multi = body.match(MULTI_DAY_RE);
        if (multi) {
            const start = buildLocalWindow(
                formatIsoDay(multi[3] ?? '', multi[2] ?? '', multi[1] ?? ''),
                0,
                0,
                0,
                0,
            );
            const end = buildLocalWindow(
                formatIsoDay(multi[6] ?? '', multi[5] ?? '', multi[4] ?? ''),
                23,
                59,
                23,
                59,
                59,
                999,
            );
            if (start && end && end.endsAt > start.startsAt) {
                return { startsAt: start.startsAt, endsAt: end.endsAt };
            }
            return null;
        }

        const day = body.match(DAY_RE);
        if (!day) return null;
        const iso = formatIsoDay(day[3] ?? '', day[2] ?? '', day[1] ?? '');
        const time = body.match(TIME_RE);
        if (!time?.[1] || !time[3]) {
            return buildLocalWindow(iso, 0, 0, 23, 59, 59, 999);
        }
        return buildLocalWindow(
            iso,
            Number(time[1]),
            Number(time[2] ?? 0),
            Number(time[3]),
            Number(time[4] ?? 0),
        );
    }

    private locationsFor(title: string, body: string): Location[] {
        const fountain =
            title.match(FOUNTAIN_RE)?.[1] ?? body.match(FOUNTAIN_RE)?.[1];
        if (fountain !== undefined) {
            const places = this.placeList(title) ?? this.placeList(body);
            const place = places ? formatMacedonianList(places) : null;
            const location = place
                ? `чесма „${fountain}“, ${place}`
                : `чесма „${fountain}“`;
            return [
                toLocation(location, [fountain, ...(places ?? [])], 'fountain'),
            ];
        }

        if (STADIUM_RE.test(title) || STADIUM_RE.test(body)) {
            return [toLocation('Стадионот', ['стадионот'], 'stadium')];
        }

        const places = this.placeList(title) ?? this.placeList(body);
        if (places) {
            const expanded = expandPlaceList(places);
            if (expanded.length > 0) {
                return expanded.map((place) =>
                    toLocation(place, [place], 'settlement'),
                );
            }
        }

        return [toLocation(STRUMICA_TOWN, ['струмица'], 'town')];
    }

    private placeList(text: string): string[] | null {
        for (const anchor of [
            SETTLEMENT_ANCHOR_RE,
            VILLAGE_ANCHOR_RE,
            TOWN_ANCHOR_RE,
        ]) {
            for (const match of text.matchAll(anchor)) {
                const items = scanCapitalizedList(
                    text.slice((match.index ?? 0) + match[0].length),
                    anchor === TOWN_ANCHOR_RE
                        ? { stopWords: TOWN_STOP_WORDS }
                        : undefined,
                );
                if (items.length > 0) return items;
            }
        }
        return null;
    }

    private describe(title: string, rawBody: string): string {
        const body = this.cleanText(dropLeadingHeader(rawBody));
        const prose =
            body
                .replace(BOILERPLATE_RE, '')
                .replace(/рроор/giu, ' ')
                .replace(/\s+/g, ' ')
                .trim() || title.trim();
        return formatSummarySentences(splitSentences(prose));
    }

    private cleanText(raw: string): string {
        return decodeHtmlText(
            raw
                .replace(/<video[\s\S]*?<\/video>/gi, ' ')
                .replace(/<noscript>[\s\S]*?<\/noscript>/gi, ' ')
                .replace(/\u00a0/g, ' '),
        );
    }
}
