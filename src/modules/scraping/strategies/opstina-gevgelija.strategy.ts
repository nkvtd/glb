import type { OpstinaGevgelijaReportInsert } from '../../../core/types/opstina-gevgelija.js';
import {
    type OpstinaGevgelijaPost,
    opstinaGevgelijaResponseSchema,
} from '../../../core/validation/opstina-gevgelija.js';
import type { PlaceResolver } from '../place-resolver.js';
import type { ScrapingStrategy } from '../strategy.interface.js';
import { BROWSER_JSON_HEADERS, fetchJson } from './util/fetch.js';
import { formatEwktPoint } from './util/geo.js';
import { hashExternalId } from './util/hash.js';
import {
    decodeHtmlText,
    dropLeadingHeader,
    ensurePeriod,
    expandPlaceList,
    scanCapitalizedList,
    splitSentences,
} from './util/text.js';
import {
    buildLocalWindow,
    deriveLifecycleStatus,
    formatIsoDay,
    formatLocalDate,
    MACEDONIAN_MONTHS,
    parseWordPressPublishDate,
} from './util/time.js';

const MUNICIPALITY_CODE = 'MK0040500';
const MUNICIPALITY_NAME = 'Гевгелија';

const ELECTRICITY_RE = /електро|електричн/iu;
const WATER_SIGNAL_RE =
    /за\s+пиење|че[сш]м|водоснабд|водовод|водата|(?<!\p{L})вода(?!\p{L})/iu;
const BAN_LIFT_RE =
    /укинува(?:т)?\s+(?:претходно\s+издадената\s+)?забрана(?:та)?|забрана(?:та)?\s+(?:важеше|повеќе\s+не\s+важи|е\s+повлечен[ао]?)|забрана(?:та)?(?:\s+\p{L}+){0,4}\s+е\s+укинат[ао]?|можат\s+непречено/iu;
const ALL_CLEAR_RE =
    /(?<!не\s+е\s+)безбедна\s+(?:и\s+исправна\s+)?за\s+пиење|(?<!не\s+е\s+)здравствено\s+исправна/iu;
const BAN_RE =
    /(?<!\p{L})забран|не\s+е\s+(?:безбедна|исправна)\s+за\s+пиење|не\s+е\s+(?:здравствено\s+)?(?:исправн[ао]?|безбедн[ао]?)\s+за\s+пиење|не\s+ја\s+корист\p{L}*|неисправн|не\s+ги\s+исполнува\p{L}*\s+услов/iu;
const OUTAGE_RE =
    /(?<!нема\s+)(?<!без\s+)прекин(?:\s+\p{L}+){0,4}\s+(?:водоснабд\p{L}*|вод[ао]т)/iu;
const ROAD_RE =
    /затворени\s+улиците|затворен[аио]?\s+(?:улицата|патиштата|патот|регионалниот\s+пат)|времен\s+режим|по\s+една\s+сообраќајна\s+лента/iu;
const REGIME_RE = /времен\s+режим|по\s+една\s+сообраќајна\s+лента/iu;
const CLOSED_RE =
    /нормализиран|(?<!не\s+(?:се\s+)?)завршен|пуштен(?:о)?|(?<!не\s+е\s+)укинат/iu;

const BAN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const OUTAGE_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const ROAD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const TOWN_ANCHOR_RE = /(?<!\p{L})во\s+/gu;
const BODY_PLACE_RE =
    /(?:че[сш]м\p{L}*\s+(?:„[^“”]+“\s+)?|водовод\p{L}*\s+)во\s+/iu;
const REGIONAL_ROAD_ANCHOR_RE = /регионалниот\s+пат\s+/iu;
const ROAD_NAME_STOP_WORDS = new Set([
    'Се',
    'Општина',
    'Поради',
    'За',
    'На',
    'Во',
    'Од',
    'И',
    'Со',
    'Ќе',
    'Не',
    'Ве',
    'Ги',
]);

const MONTHS_PATTERN =
    'јануари|февруари|март|април|мај|јуни|јули|август|септември|октомври|ноември|декември';
const MULTI_DAY_RANGE_RE = new RegExp(
    `во\\s+периодот\\s+од\\s+(\\d{1,2})\\s+до\\s+(\\d{1,2})\\s+(${MONTHS_PATTERN})\\s+(\\d{4})(?:\\s*година)?`,
    'iu',
);
const DAY_HOUR_RANGE_RE = new RegExp(
    `(?:на\\s+)?(\\d{1,2})\\s+(${MONTHS_PATTERN}),?\\s+од\\s+(\\d{1,2})[:.](\\d{2})\\s+до\\s+(\\d{1,2})[:.](\\d{2})\\s+часот`,
    'giu',
);

type WaterKind = 'ban' | 'all-clear' | 'outage';
type RoadKind = 'regime' | 'closed';
type Classification =
    | { category: 'water'; kind: WaterKind }
    | { category: 'road'; kind: RoadKind };

type EventWindow = {
    startsAt: Date;
    endsAt: Date | null;
    status: OpstinaGevgelijaReportInsert['status'];
};

export class OpstinaGevgelijaStrategy
    implements
        ScrapingStrategy<OpstinaGevgelijaPost[], OpstinaGevgelijaReportInsert>
{
    readonly source = 'opstina-gevgelija';
    readonly url: string;
    readonly target = 'reports';
    readonly schedule: string;
    private readonly placeResolver: PlaceResolver;

    constructor(url: string, schedule: string, placeResolver: PlaceResolver) {
        this.url = url;
        this.schedule = schedule;
        this.placeResolver = placeResolver;
    }

    async fetch(): Promise<OpstinaGevgelijaPost[]> {
        return fetchJson(this.url, opstinaGevgelijaResponseSchema, {
            headers: { ...BROWSER_JSON_HEADERS },
        });
    }

    async parse(
        posts: OpstinaGevgelijaPost[],
    ): Promise<OpstinaGevgelijaReportInsert[]> {
        const now = new Date();
        const rows: OpstinaGevgelijaReportInsert[] = [];

        for (const post of posts) {
            const publishDate = parseWordPressPublishDate(post);
            if (!publishDate) continue;

            const title = this.cleanText(post.title.rendered);
            const body = this.cleanText(post.content.rendered);
            if (!title && !body) continue;

            const classification = this.classify(title, body);
            if (classification === null) continue;

            const locations = this.locationsFor(classification, title, body);
            for (const location of locations) {
                const locationLabel = this.formatLocationLabel(location);
                const placeRef = this.placeResolver.resolve(
                    MUNICIPALITY_CODE,
                    locationLabel,
                );
                rows.push({
                    externalId:
                        locations.length === 1
                            ? hashExternalId(post.id)
                            : hashExternalId(post.id, location.toLowerCase()),
                    source: this.source,
                    category: classification.category,
                    title: this.formatTitle(classification, location),
                    description: this.describe(title, post.content.rendered),
                    municipalityCode: MUNICIPALITY_CODE,
                    locationLabel,
                    geom: placeRef
                        ? formatEwktPoint(placeRef.lng, placeRef.lat)
                        : null,
                    ...this.windowFor(
                        classification,
                        title,
                        body,
                        publishDate,
                        now,
                    ),
                    observedAt: now,
                    rawPayload: {
                        postId: post.id,
                        date: post.date.trim(),
                        dateGmt: post.date_gmt.trim(),
                        link: post.link.trim(),
                        title,
                    },
                });
            }
        }

        return rows;
    }

    private classify(title: string, body: string): Classification | null {
        const combined = `${title} ${body}`;
        if (ELECTRICITY_RE.test(title)) return null;

        if (WATER_SIGNAL_RE.test(combined)) {
            if (BAN_LIFT_RE.test(combined)) {
                return { category: 'water', kind: 'all-clear' };
            }
            if (BAN_RE.test(combined))
                return { category: 'water', kind: 'ban' };
            if (ALL_CLEAR_RE.test(combined)) {
                return { category: 'water', kind: 'all-clear' };
            }
            if (OUTAGE_RE.test(combined)) {
                return { category: 'water', kind: 'outage' };
            }
        }

        if (ROAD_RE.test(combined)) {
            return {
                category: 'road',
                kind: REGIME_RE.test(combined) ? 'regime' : 'closed',
            };
        }

        return null;
    }

    private windowFor(
        classification: Classification,
        title: string,
        body: string,
        publishDate: Date,
        now: Date,
    ): EventWindow {
        const combined = `${title} ${body}`;
        const ageMs = now.getTime() - publishDate.getTime();

        if (classification.category === 'water') {
            if (classification.kind === 'all-clear') {
                return {
                    startsAt: publishDate,
                    endsAt: null,
                    status: 'omitted',
                };
            }
            if (classification.kind === 'ban') {
                return {
                    startsAt: publishDate,
                    endsAt: null,
                    status: ageMs > BAN_TTL_MS ? 'ended' : 'ongoing',
                };
            }
            const closed = CLOSED_RE.test(combined);
            return {
                startsAt: publishDate,
                endsAt: null,
                status: closed || ageMs > OUTAGE_TTL_MS ? 'ended' : 'ongoing',
            };
        }

        const closed = CLOSED_RE.test(combined);
        const window = this.roadWindow(body, publishDate);
        if (window !== null) {
            return {
                ...window,
                status: deriveLifecycleStatus(
                    now,
                    window.startsAt,
                    window.endsAt,
                    { closed },
                ),
            };
        }

        return {
            startsAt: publishDate,
            endsAt: null,
            status: closed || ageMs > ROAD_TTL_MS ? 'ended' : 'ongoing',
        };
    }

    private roadWindow(
        body: string,
        publishDate: Date,
    ): { startsAt: Date; endsAt: Date } | null {
        const windows: Array<{ startsAt: Date; endsAt: Date }> = [];

        const multi = body.match(MULTI_DAY_RANGE_RE);
        if (multi) {
            const month = MACEDONIAN_MONTHS[(multi[3] ?? '').toLowerCase()];
            if (month !== undefined) {
                const year = multi[4] ?? '';
                const start = buildLocalWindow(
                    formatIsoDay(year, String(month), multi[1] ?? ''),
                    0,
                    0,
                    0,
                    0,
                );
                const end = buildLocalWindow(
                    formatIsoDay(year, String(month), multi[2] ?? ''),
                    0,
                    0,
                    23,
                    59,
                    59,
                    999,
                );
                if (start && end && end.endsAt > start.startsAt) {
                    windows.push({
                        startsAt: start.startsAt,
                        endsAt: end.endsAt,
                    });
                }
            }
        }

        const publishLocal = formatLocalDate(publishDate);
        const publishYear = Number(publishLocal.slice(0, 4));
        const publishMonth = Number(publishLocal.slice(5, 7));
        const publishDay = Number(publishLocal.slice(8, 10));
        for (const match of body.matchAll(DAY_HOUR_RANGE_RE)) {
            const month = MACEDONIAN_MONTHS[(match[2] ?? '').toLowerCase()];
            if (month === undefined) continue;
            const day = Number(match[1] ?? '');
            const year =
                publishYear +
                (month < publishMonth ||
                (month === publishMonth && day < publishDay)
                    ? 1
                    : 0);
            const window = buildLocalWindow(
                formatIsoDay(String(year), String(month), match[1] ?? ''),
                Number(match[3]),
                Number(match[4]),
                Number(match[5]),
                Number(match[6]),
            );
            if (window) windows.push(window);
        }

        if (windows.length === 0) return null;

        return {
            startsAt: new Date(
                Math.min(...windows.map((window) => window.startsAt.getTime())),
            ),
            endsAt: new Date(
                Math.max(...windows.map((window) => window.endsAt.getTime())),
            ),
        };
    }

    private locationsFor(
        classification: Classification,
        title: string,
        body: string,
    ): string[] {
        return classification.category === 'road'
            ? [this.roadLocation(title, body)]
            : this.waterLocations(title, body);
    }

    private waterLocations(title: string, body: string): string[] {
        const list = this.titlePlaceList(title);
        if (list !== null) return expandPlaceList(list);
        const place = this.bodyPlace(body);
        if (place) return [place];
        return [MUNICIPALITY_NAME];
    }

    private bodyPlace(body: string): string | null {
        const match = body.match(BODY_PLACE_RE);
        if (match?.index === undefined) return null;

        const tail = body.slice(match.index + match[0].length);
        const words: string[] = [];
        for (const word of tail.split(/\s+/u)) {
            const cleaned = word.replace(/[.,;:!?]+$/u, '');
            if (!/^\p{Lu}/u.test(cleaned)) break;
            words.push(cleaned);
        }
        return words.length > 0 ? words.join(' ') : null;
    }

    private titlePlaceList(title: string): string[] | null {
        for (const match of title.matchAll(TOWN_ANCHOR_RE)) {
            const items = scanCapitalizedList(
                title.slice((match.index ?? 0) + match[0].length),
            );
            if (items.length > 0) return items;
        }
        return null;
    }

    private roadLocation(title: string, body: string): string {
        const text = `${title} ${body}`;
        const anchor = text.match(REGIONAL_ROAD_ANCHOR_RE);
        if (anchor?.index === undefined) return MUNICIPALITY_NAME;

        const name = this.regionalRoadName(
            text.slice(anchor.index + anchor[0].length),
        );
        return name ? `регионалниот пат ${name}` : MUNICIPALITY_NAME;
    }

    private regionalRoadName(tail: string): string | null {
        const words = tail.split(/\s+/u);
        const kept: string[] = [];

        for (const word of words) {
            const cleaned = word.replace(/[.,;:!?]+$/u, '');
            if (cleaned === '') break;

            const dash = /^[–—-]$/u.test(cleaned);
            if (
                !dash &&
                (!/^\p{Lu}/u.test(cleaned) || ROAD_NAME_STOP_WORDS.has(cleaned))
            ) {
                break;
            }

            kept.push(cleaned);
        }

        return kept.length > 0 ? kept.join(' ').trim() : null;
    }

    private formatTitle(
        classification: Classification,
        location: string,
    ): string {
        if (classification.category === 'road') {
            const subject =
                classification.kind === 'regime'
                    ? 'Времен режим на сообраќај'
                    : 'Сообраќајно известување';
            return `${subject}: ${location}`;
        }
        if (classification.kind === 'all-clear') {
            return `Водата е безбедна за пиење: ${location}`;
        }
        if (classification.kind === 'outage') {
            return `Прекин во водоснабдувањето: ${location}`;
        }
        return `Забрана за вода за пиење: ${location}`;
    }

    private formatLocationLabel(location: string): string {
        return location.includes(MUNICIPALITY_NAME)
            ? location
            : `${location}, ${MUNICIPALITY_NAME}`;
    }

    private describe(title: string, rawBody: string): string {
        const body = this.cleanText(
            dropLeadingHeader(
                rawBody.replace(/<figcaption[\s\S]*?<\/figcaption>/gi, ' '),
            ),
        );
        const prose = body.trim() || title.trim();

        return ensurePeriod(splitSentences(prose).slice(0, 2).join(' '));
    }

    private cleanText(raw: string): string {
        return decodeHtmlText(raw.replace(/\u00a0/g, ' '))
            .replace(/https?:\/\/\S+/giu, ' ')
            .replace(/\s+([.,;:!?])/gu, '$1')
            .replace(/\s+/g, ' ')
            .trim();
    }
}
