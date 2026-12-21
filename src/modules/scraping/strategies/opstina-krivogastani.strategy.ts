import type { OpstinaKrivogastaniReportInsert } from '../../../core/types/opstina-krivogastani.js';
import {
    type OpstinaKrivogastaniPost,
    opstinaKrivogastaniResponseSchema,
} from '../../../core/validation/opstina-krivogastani.js';
import type { PlaceResolver } from '../place-resolver.js';
import type { ScrapingStrategy } from '../strategy.interface.js';
import { BROWSER_JSON_HEADERS, fetchJson } from './util/fetch.js';
import { formatEwktPoint } from './util/geo.js';
import { hashExternalId } from './util/hash.js';
import {
    decodeHtmlText,
    dropLeadingHeader,
    expandPlaceList,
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

const MUNICIPALITY_CODE = 'MK0050400';
const TOWN = 'Кривогаштани';

const ELECTRICITY_RE = /електро|електричн/iu;
const BAN_LIFT_RE =
    /укинува(?:т)?\s+(?:претходно\s+издадената\s+)?забрана(?:та)?|забрана(?:та)?\s+(?:важеше|повеќе\s+не\s+важи|е\s+повлечен[ао]?)|забрана(?:та)?(?:\s+\p{L}+){0,4}\s+е\s+укинат[ао]?|можат\s+непречено/iu;
const ALL_CLEAR_RE =
    /(?<!не\s+е\s+)безбедна\s+(?:и\s+исправна\s+)?за\s+пиење|(?<!не\s+е\s+)здравствено\s+исправна/iu;
const BAN_RE =
    /(?<!\p{L})забран|не\s+е\s+(?:здравствено\s+)?(?:исправн[ао]?|безбедн[ао]?)|не\s+е\s+за\s+пиење|не\s+смее\s+да\s+се\s+(?:користи|пие)/iu;
const OUTAGE_RE =
    /(?<!нема\s+)(?<!без\s+)прекин(?:\s+\p{L}+){0,4}\s+(?:водоснабд\p{L}*|вод[ао]т)/iu;
const CLOSED_RE = /нормализиран|завршен|пуштен(?:о)?/iu;

const BAN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const OUTAGE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

const SETTLEMENT_NAMES = [
    'Кривогаштани',
    'Обршани',
    'Крушеани',
    'Боротино',
    'Бела Црква',
    'Врбјани',
    'Воѓани',
    'Славеј',
    'Подвис',
    'Годивле',
    'Кореница',
    'Пашино Рувци',
] as const;
const SETTLEMENT_ANCHOR_RE = /населен\p{L}*\s+мест\p{L}*\s+/giu;
const VILLAGE_ANCHOR_RE = /(?:во\s+дел\s+(?:от|од)\s+)?с\.\s*/giu;
const LIST_ANCHOR_RE = /(?:следните\s+)?населен\p{L}*\s+места[^:]*:\s*/iu;
const MULTI_DAY_RE =
    /(?:во\s+период(?:от)?\s+)?од\s+(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*г(?:од(?:ина|\.)?)?)?\s*до\s+(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*г(?:од(?:ина|\.)?)?)?/iu;
const DAY_RE = /(\d{1,2})\.(\d{1,2})\.(\d{4})/u;
const TIME_RE =
    /од\s+(\d{1,2})(?:[:.](\d{2}))?\s*(?:часот\s+)?до\s+(\d{1,2})(?:[:.](\d{2}))?/iu;

type Classification = 'all-clear' | 'ban' | 'outage';

const TITLE_SUBJECTS: Record<Classification, string> = {
    'all-clear': 'Водата е безбедна за пиење',
    ban: 'Забрана за вода за пиење',
    outage: 'Прекин во водоснабдувањето',
};

type Location = { location: string; label: string };

type EventWindow = {
    startsAt: Date;
    endsAt: Date | null;
    status: OpstinaKrivogastaniReportInsert['status'];
};

export class OpstinaKrivogastaniStrategy
    implements
        ScrapingStrategy<
            OpstinaKrivogastaniPost[],
            OpstinaKrivogastaniReportInsert
        >
{
    readonly source = 'opstina-krivogastani';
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

    async fetch(): Promise<OpstinaKrivogastaniPost[]> {
        return fetchJson(this.url, opstinaKrivogastaniResponseSchema, {
            headers: { ...BROWSER_JSON_HEADERS },
        });
    }

    async parse(
        posts: OpstinaKrivogastaniPost[],
    ): Promise<OpstinaKrivogastaniReportInsert[]> {
        const now = new Date();
        const rows: OpstinaKrivogastaniReportInsert[] = [];

        for (const post of posts) {
            const publishDate = parseWordPressPublishDate(post);
            if (!publishDate) continue;

            const title = this.cleanText(post.title.rendered);
            const body = this.cleanText(post.content.rendered);
            const combined = `${title} ${body}`;
            if (ELECTRICITY_RE.test(title)) continue;

            const classification = this.classify(combined);
            if (classification === null) continue;
            const closed =
                classification === 'outage' && CLOSED_RE.test(combined);

            const locations = this.locationsFor(title, body);
            for (const location of locations) {
                const placeRef = this.placeResolver.resolve(
                    MUNICIPALITY_CODE,
                    location.label,
                );
                rows.push({
                    externalId:
                        locations.length === 1
                            ? hashExternalId(post.id)
                            : hashExternalId(
                                  post.id,
                                  location.location.toLowerCase(),
                              ),
                    source: this.source,
                    category: this.category,
                    title: `${TITLE_SUBJECTS[classification]}: ${location.location}`,
                    description: this.describe(title, post.content.rendered),
                    municipalityCode: MUNICIPALITY_CODE,
                    locationLabel: location.label,
                    geom: placeRef
                        ? formatEwktPoint(placeRef.lng, placeRef.lat)
                        : null,
                    ...this.windowFor(
                        classification,
                        body,
                        publishDate,
                        now,
                        closed,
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

    private classify(combined: string): Classification | null {
        if (BAN_LIFT_RE.test(combined)) return 'all-clear';
        if (BAN_RE.test(combined)) return 'ban';
        if (ALL_CLEAR_RE.test(combined)) return 'all-clear';
        if (OUTAGE_RE.test(combined)) return 'outage';
        return null;
    }

    private windowFor(
        classification: Classification,
        body: string,
        publishDate: Date,
        now: Date,
        closed: boolean,
    ): EventWindow {
        if (classification === 'all-clear') {
            return {
                startsAt: publishDate,
                endsAt: null,
                status: 'omitted',
            };
        }

        if (classification === 'ban') {
            return {
                startsAt: publishDate,
                endsAt: null,
                status:
                    now.getTime() - publishDate.getTime() > BAN_TTL_MS
                        ? 'ended'
                        : 'ongoing',
            };
        }

        const dated = this.datedWindow(body);
        if (dated !== null) {
            return {
                ...dated,
                status: deriveLifecycleStatus(
                    now,
                    dated.startsAt,
                    dated.endsAt,
                    { closed },
                ),
            };
        }

        return {
            startsAt: publishDate,
            endsAt: null,
            status:
                closed || now.getTime() - publishDate.getTime() > OUTAGE_TTL_MS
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
        const settlement = this.settlementAt(title) ?? this.settlementAt(body);
        if (settlement !== null) return [this.toLocation(settlement)];
        const list = this.listAt(title) ?? this.listAt(body);
        if (list !== null) {
            return list.map((item) => this.toLocation(item));
        }
        const fallback = this.titleSettlement(title);
        if (fallback !== null) return [this.toLocation(fallback)];

        return [this.toLocation(TOWN)];
    }

    private toLocation(location: string): Location {
        return {
            location,
            label: location === TOWN ? TOWN : `${location}, ${TOWN}`,
        };
    }

    private listAt(text: string): string[] | null {
        const match = text.match(LIST_ANCHOR_RE);
        if (!match || match.index === undefined) return null;

        const tail = text
            .slice(match.index + match[0].length)
            .replace(/,\s*,/gu, ',');
        const items = expandPlaceList(scanCapitalizedList(tail))
            .map((item) => this.canonicalSettlement(item.trim()))
            .filter((item) => item.length > 0);
        const unique = [...new Set(items)];
        return unique.length > 0 ? unique : null;
    }

    private canonicalSettlement(item: string): string {
        const lower = item.toLowerCase();
        return (
            SETTLEMENT_NAMES.find((name) => name.toLowerCase() === lower) ??
            item
        );
    }

    private settlementAt(text: string): string | null {
        for (const anchor of [SETTLEMENT_ANCHOR_RE, VILLAGE_ANCHOR_RE]) {
            for (const match of text.matchAll(anchor)) {
                const items = scanCapitalizedList(
                    text.slice((match.index ?? 0) + match[0].length),
                );
                const item = items[0];
                if (item !== undefined) return item;
            }
        }
        return null;
    }

    private titleSettlement(title: string): string | null {
        const lower = title.toLowerCase();
        let best: { name: string; index: number } | null = null;
        for (const name of SETTLEMENT_NAMES) {
            const index = lower.indexOf(name.toLowerCase());
            if (index === -1) continue;
            if (best === null || index < best.index) best = { name, index };
        }
        return best?.name ?? null;
    }

    private describe(title: string, rawBody: string): string {
        const body = this.cleanText(dropLeadingHeader(rawBody));
        const prose = body.replace(/\s+/g, ' ').trim() || title.trim();
        return formatSummarySentences(splitSentences(prose));
    }

    private cleanText(raw: string): string {
        return decodeHtmlText(raw.replace(/\u00a0/g, ' '))
            .replace(/https?:\/\/\S+/giu, ' ')
            .replace(/\s+([.,;:!?])/gu, '$1')
            .replace(/\s+/g, ' ')
            .trim();
    }
}
