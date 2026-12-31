import type { OpstinaDelcevoReportInsert } from '../../../core/types/opstina-delcevo.js';
import {
    type OpstinaDelcevoPost,
    opstinaDelcevoResponseSchema,
} from '../../../core/validation/opstina-delcevo.js';
import type { PlaceResolver } from '../place-resolver.js';
import type { ScrapingStrategy } from '../strategy.interface.js';
import { BROWSER_JSON_HEADERS, fetchJson } from './util/fetch.js';
import { formatEwktPoint } from './util/geo.js';
import { hashExternalId } from './util/hash.js';
import {
    decodeHtmlText,
    ensurePeriod,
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

const MUNICIPALITY_CODE = 'MK0020300';
const MUNICIPALITY_NAME = 'Делчево';

const NOISE_TITLE_RE =
    /урбанистичк|јавен\s+увид|јавен\s+повик|тендер|дератизаци|седница|буџет|договор|потпишан|заврши\s+(?:реконструкција|изградба)|едукативн|кампања|работилница|велобус|денот\s+на\s+водата|показна\s+вежба|организиран\s+превоз|електро|електричн/iu;
const WATER_RESTORED_RE =
    /отстранет\s+дефект\p{L}*\s+на\s+(?:\p{L}+\s+){0,2}водовод|водоснабд\p{L}*\s+е\s+нормализиран|укинува(?:т)?\s+(?:претходно\s+издадената\s+)?забрана|(?<!не\s+е\s+)безбедна\s+(?:и\s+исправна\s+)?за\s+пиење|(?<!не\s+е\s+)здравствено\s+исправна/iu;
const WATER_BAN_RE =
    /(?<!\p{L})забран\p{L}*.*вод|вода(?:та)?\s+не\s+е\s+(?:здравствено\s+)?(?:исправн|безбедн|за\s+пиење)/iu;
const WATER_OUTAGE_RE =
    /(?:прекин|проблем\p{L}*|состојб\p{L}*)\s+(?:во|на|со)\s+водоснабд|недостиг\s+на\s+вода|дистрибуција(?:та)?\s+на\s+вода\s+за\s+пиење|дефект\p{L}*\s+на\s+(?:\p{L}+\s+){0,2}водовод/iu;
const ROAD_RE =
    /(?:времен[ао]?\s+(?:измена\s+на\s+)?)?(?:изменет\s+)?режим\s+на\s+сообраќај|(?:е\s+)?затворен[аои]?\s+(?:за\s+сообраќај|улиц|пат)|санација\s+на\s+ударни\s+дупки/iu;
const REGIME_RE = /режим\s+на\s+сообраќај/iu;
const CLOSED_RE = /нормализиран|завршен|пуштен(?:о)?|отстранет\s+дефект/iu;

const BAN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const OUTAGE_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const ROAD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const BOILERPLATE_RE = /\s*Со\s+почит[\s\S]*$/iu;

const MULTI_DAY_RE =
    /(?:во\s+период(?:от)?\s+)?од\s+(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*г(?:од(?:ина|\.)?)?)?\s*(?:па\s+(?:се\s+)?)?до\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/iu;
const DAY_RE = /(\d{1,2})\.(\d{1,2})\.(\d{4})/u;
const START_DAY_RE = /(?:на\s+ден|од)\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/iu;
const TIME_RANGE_RE =
    /од\s+(\d{1,2}):(\d{2})\s*ч?(?:\s+часот)?\s+до\s+(\d{1,2}):(\d{2})\s*ч?/giu;

const WATER_SETTLEMENT_ANCHOR_RE = /населен\p{L}*\s+мест\p{L}*\s+/giu;
const WATER_VILLAGE_ANCHOR_RE = /(?<!\p{L})во\s+(?:село(?:то)?|с\.)\s*/giu;
const HIGHWAY_RE =
    /(државниот|регионалниот)\s+пат\s+(А\d+|Р\d+|[\p{Lu}][\p{L}\d\s–-]{1,40}?)(?=[.,;:!?()]|\s+(?:за|во|при|со|на|ќе|е|од|до|по)(?!\p{L})|$)/iu;
const QUOTED_STREET_RE = /(?:улица(?:та)?|ул\.)\s*„([^“”]+)“/giu;
const NUMBERED_LIST_RE = /\b1\.\s+[\s\S]*\b2\.\s+/u;

type Classification =
    | { category: 'water'; kind: 'ban' | 'outage' | 'restored' }
    | { category: 'road'; kind: 'regime' | 'closure' };

type EventWindow = {
    startsAt: Date;
    endsAt: Date | null;
    status: OpstinaDelcevoReportInsert['status'];
};

export class OpstinaDelcevoStrategy
    implements
        ScrapingStrategy<OpstinaDelcevoPost[], OpstinaDelcevoReportInsert>
{
    readonly source = 'opstina-delcevo';
    readonly url: string;
    readonly target = 'reports';
    readonly schedule: string;
    private readonly placeResolver: PlaceResolver;

    constructor(url: string, schedule: string, placeResolver: PlaceResolver) {
        this.url = url;
        this.schedule = schedule;
        this.placeResolver = placeResolver;
    }

    async fetch(): Promise<OpstinaDelcevoPost[]> {
        return fetchJson(this.url, opstinaDelcevoResponseSchema, {
            headers: { ...BROWSER_JSON_HEADERS },
        });
    }

    async parse(
        posts: OpstinaDelcevoPost[],
    ): Promise<OpstinaDelcevoReportInsert[]> {
        const now = new Date();
        const results: OpstinaDelcevoReportInsert[] = [];
        const waterRestorations: Array<{
            publishDate: Date;
            labels: Set<string> | null;
        }> = [];

        for (const post of posts) {
            const publishDate = parseWordPressPublishDate(post);
            if (!publishDate) continue;

            const title = this.cleanText(post.title.rendered);
            const body = this.cleanText(post.content.rendered);
            if (!title && !body) continue;

            const classification = this.classify(title);
            if (classification === null) continue;

            const locations = this.locationsFor(classification, title, body);
            if (
                classification.category === 'water' &&
                classification.kind === 'restored'
            ) {
                const isMunicipalityWide =
                    locations.length === 1 &&
                    locations[0] === MUNICIPALITY_NAME;
                waterRestorations.push({
                    publishDate,
                    labels: isMunicipalityWide
                        ? null
                        : new Set(
                              locations.map((loc) =>
                                  this.formatLocationLabel(loc),
                              ),
                          ),
                });
                continue;
            }

            const eventWindow = this.windowFor(
                classification,
                title,
                body,
                publishDate,
                now,
            );
            const description = this.describe(title, body);

            for (const location of locations) {
                const locationLabel = this.formatLocationLabel(location);
                const placeRef = this.placeResolver.resolve(
                    MUNICIPALITY_CODE,
                    locationLabel,
                );
                results.push({
                    externalId:
                        locations.length === 1
                            ? hashExternalId(post.id)
                            : hashExternalId(post.id, location.toLowerCase()),
                    source: this.source,
                    category: classification.category,
                    title: this.formatTitle(classification, location),
                    description,
                    municipalityCode: MUNICIPALITY_CODE,
                    locationLabel,
                    geom: placeRef
                        ? formatEwktPoint(placeRef.lng, placeRef.lat)
                        : null,
                    ...eventWindow,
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

        for (const row of results) {
            if (
                row.category !== 'water' ||
                row.endsAt !== null ||
                !row.startsAt
            )
                continue;
            let closedAt: Date | null = null;
            for (const clear of waterRestorations) {
                if (clear.publishDate <= row.startsAt) continue;
                if (
                    clear.labels !== null &&
                    (!row.locationLabel || !clear.labels.has(row.locationLabel))
                ) {
                    continue;
                }
                if (closedAt === null || clear.publishDate < closedAt) {
                    closedAt = clear.publishDate;
                }
            }
            if (closedAt !== null) {
                row.endsAt = closedAt;
                row.status = 'ended';
            }
        }

        return results;
    }

    private classify(title: string): Classification | null {
        if (NOISE_TITLE_RE.test(title)) return null;
        if (WATER_RESTORED_RE.test(title)) {
            return { category: 'water', kind: 'restored' };
        }
        if (WATER_BAN_RE.test(title)) {
            return { category: 'water', kind: 'ban' };
        }
        if (WATER_OUTAGE_RE.test(title)) {
            return { category: 'water', kind: 'outage' };
        }
        if (ROAD_RE.test(title)) {
            return {
                category: 'road',
                kind: REGIME_RE.test(title) ? 'regime' : 'closure',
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
        const ageMs = now.getTime() - publishDate.getTime();
        if (classification.category === 'water') {
            if (classification.kind === 'ban') {
                return {
                    startsAt: publishDate,
                    endsAt: null,
                    status: ageMs > BAN_TTL_MS ? 'ended' : 'ongoing',
                };
            }
            const closed = CLOSED_RE.test(`${title} ${body}`);
            return {
                startsAt: publishDate,
                endsAt: null,
                status: closed || ageMs > OUTAGE_TTL_MS ? 'ended' : 'ongoing',
            };
        }

        const closed = CLOSED_RE.test(`${title} ${body}`);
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
                return {
                    startsAt: start.startsAt,
                    endsAt: end.endsAt,
                    status: deriveLifecycleStatus(
                        now,
                        start.startsAt,
                        end.endsAt,
                        { closed },
                    ),
                };
            }
        }

        const day = body.match(DAY_RE);
        if (day) {
            const iso = formatIsoDay(day[3] ?? '', day[2] ?? '', day[1] ?? '');
            const ranges = [...body.matchAll(TIME_RANGE_RE)];
            if (ranges.length > 0) {
                const windows = ranges
                    .map((match) => {
                        const sh = Number(match[1]);
                        const sm = Number(match[2]);
                        const eh = Number(match[3]);
                        const em = Number(match[4]);
                        const start = buildLocalWindow(iso, sh, sm, sh, sm);
                        if (!start) return null;
                        if (eh * 60 + em > sh * 60 + sm) {
                            return buildLocalWindow(iso, sh, sm, eh, em);
                        }
                        const nextDay = new Date(
                            Date.UTC(
                                Number(day[3]),
                                Number(day[2]) - 1,
                                Number(day[1]) + 1,
                            ),
                        )
                            .toISOString()
                            .slice(0, 10);
                        const end = buildLocalWindow(nextDay, eh, em, eh, em);
                        return end
                            ? { startsAt: start.startsAt, endsAt: end.endsAt }
                            : null;
                    })
                    .filter(
                        (value): value is { startsAt: Date; endsAt: Date } =>
                            value !== null,
                    );
                if (windows.length > 0) {
                    const startsAt = new Date(
                        Math.min(...windows.map((w) => w.startsAt.getTime())),
                    );
                    const endsAt = new Date(
                        Math.max(...windows.map((w) => w.endsAt.getTime())),
                    );
                    return {
                        startsAt,
                        endsAt,
                        status: deriveLifecycleStatus(now, startsAt, endsAt, {
                            closed,
                        }),
                    };
                }
            }
        }

        const startOnly = body.match(START_DAY_RE);
        if (startOnly) {
            const start = buildLocalWindow(
                formatIsoDay(
                    startOnly[3] ?? '',
                    startOnly[2] ?? '',
                    startOnly[1] ?? '',
                ),
                0,
                0,
                0,
                0,
            );
            if (start) {
                const status = closed
                    ? 'ended'
                    : now < start.startsAt
                      ? 'scheduled'
                      : now.getTime() - start.startsAt.getTime() > ROAD_TTL_MS
                        ? 'ended'
                        : 'ongoing';
                return {
                    startsAt: start.startsAt,
                    endsAt: null,
                    status,
                };
            }
        }

        return {
            startsAt: publishDate,
            endsAt: null,
            status: closed || ageMs > ROAD_TTL_MS ? 'ended' : 'ongoing',
        };
    }

    private locationsFor(
        classification: Classification,
        title: string,
        body: string,
    ): string[] {
        if (classification.category === 'water') {
            const list =
                this.extractWaterVillages(title) ??
                this.extractWaterVillages(body);
            if (list && list.length > 0) {
                const expanded = expandPlaceList(list);
                if (expanded.length > 0) return expanded;
            }
            return [MUNICIPALITY_NAME];
        }

        const highway = title.match(HIGHWAY_RE) ?? body.match(HIGHWAY_RE);
        if (highway) {
            const kind = (highway[1] ?? '').toLowerCase();
            const name = (highway[2] ?? '').trim();
            if (name) return [`${kind} пат ${name}`];
        }

        const titleStreet = this.extractQuotedStreet(title);
        if (titleStreet) return [titleStreet];

        if (!NUMBERED_LIST_RE.test(body)) {
            const closureSentence = splitSentences(body).find((sentence) =>
                /целосен\s+прекин/iu.test(sentence),
            );
            const bodyStreet =
                (closureSentence
                    ? this.extractQuotedStreet(closureSentence)
                    : null) ?? this.extractQuotedStreet(body);
            if (bodyStreet) return [bodyStreet];
        }

        return [MUNICIPALITY_NAME];
    }

    private extractWaterVillages(text: string): string[] | null {
        for (const anchor of [
            WATER_SETTLEMENT_ANCHOR_RE,
            WATER_VILLAGE_ANCHOR_RE,
        ]) {
            for (const match of text.matchAll(anchor)) {
                const items = scanCapitalizedList(
                    text.slice((match.index ?? 0) + match[0].length),
                );
                if (items.length > 0) return items;
            }
        }
        return null;
    }

    private extractQuotedStreet(text: string): string | null {
        const match = [...text.matchAll(QUOTED_STREET_RE)][0];
        if (!match?.[1]) return null;
        const normalized = match[1].replace(/\s*-\s+/g, ' ').trim();
        return normalized ? `улица „${normalized}“` : null;
    }

    private formatLocationLabel(location: string): string {
        return location.endsWith(MUNICIPALITY_NAME)
            ? location
            : `${location}, ${MUNICIPALITY_NAME}`;
    }

    private formatTitle(
        classification: Classification,
        location: string,
    ): string {
        if (classification.category === 'water') {
            const subject =
                classification.kind === 'ban'
                    ? 'Забрана за вода за пиење'
                    : 'Прекин во водоснабдувањето';
            return `${subject}: ${location}`;
        }
        const subject =
            classification.kind === 'regime'
                ? 'Времен режим на сообраќај'
                : 'Сообраќајно известување';
        return `${subject}: ${location}`;
    }

    private describe(title: string, body: string): string {
        const prose = body.replace(BOILERPLATE_RE, '').trim() || title.trim();
        return ensurePeriod(formatSummarySentences(splitSentences(prose)));
    }

    private cleanText(raw: string): string {
        return decodeHtmlText(
            raw
                .replace(/<noscript>[\s\S]*?<\/noscript>/gi, ' ')
                .replace(/<figcaption[\s\S]*?<\/figcaption>/gi, ' ')
                .replace(/\u00a0/g, ' '),
        )
            .replace(/\s+/g, ' ')
            .trim();
    }
}
