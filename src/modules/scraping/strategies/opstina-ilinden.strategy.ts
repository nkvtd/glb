import type { OpstinaIlindenReportInsert } from '../../../core/types/opstina-ilinden.js';
import {
    type OpstinaIlindenItem,
    opstinaIlindenResponseSchema,
} from '../../../core/validation/opstina-ilinden.js';
import type { PlaceResolver } from '../place-resolver.js';
import type { ScrapingStrategy } from '../strategy.interface.js';
import { BROWSER_JSON_HEADERS, fetchJson } from './util/fetch.js';
import { formatEwktPoint } from './util/geo.js';
import { hashExternalId } from './util/hash.js';
import {
    decodeHtmlText,
    expandPlaceList,
    formatSummarySentences,
    splitSentences,
} from './util/text.js';
import {
    buildLocalWindow,
    deriveLifecycleStatus,
    formatIsoDay,
    parseWordPressPublishDate,
} from './util/time.js';

const ILINDEN_MUNICIPALITY_CODE = 'MK0080700';

const NOISE_RE =
    /прскање\s+против\s+комарци|буџет|ГИС|ОБЈАВА|ЈАВЕН\s+ПОВИК|отуѓување|наддавање|субвенции|субвенционирање|поддршка|повик\s+за|отворен\s+ден|крводарителна|спортисти|меморандум|идеи,\s*предлози/iu;

const WATER_TITLE_RE = /ИЗВЕСТУВАЊЕ.*(?:ПРЕКИН|ВОДОСНАБДУВАЊЕ)/iu;

const ROAD_TITLE_RE = /асфалт|улица|сообраќај|реконструкција|пат/iu;

const CLOSED_RE = /нормализиран|завршен|пуштен/iu;

const UNDATED_WATER_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const UNDATED_ROAD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const PREFIXED_NAME_RE = /н\.м\.\s*(\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+)*)/gu;

const LOCATION_ANCHOR_RE = /населени(?:те)?\s+места?\s+/iu;

const MULTI_DAY_WINDOW_RE =
    /почнувајќи\s+од\s+(?:утре\s+)?(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*година)?[\s\S]*?во\s+наредните\s+денови\s+([^.;]+)/iu;

const SINGLE_DAY_RE = /на\s+ден\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/iu;

const PERIOD_TIME_RE =
    /(?:во\s+периодот\s+)?од\s+(\d{1,2}):(\d{2})\s*до\s+(\d{1,2}):(\d{2})/iu;

const WEEKDAYS = new Set([
    'понеделник',
    'вторник',
    'среда',
    'четврток',
    'петок',
    'сабота',
    'недела',
]);

type EventWindow = {
    startsAt: Date;
    endsAt: Date | null;
    status: OpstinaIlindenReportInsert['status'];
};

export class OpstinaIlindenStrategy
    implements
        ScrapingStrategy<OpstinaIlindenItem[], OpstinaIlindenReportInsert>
{
    readonly source = 'opstina-ilinden';
    readonly url: string;
    readonly target = 'reports';
    readonly schedule: string;
    private readonly placeResolver: PlaceResolver;

    constructor(url: string, schedule: string, placeResolver: PlaceResolver) {
        this.url = url;
        this.schedule = schedule;
        this.placeResolver = placeResolver;
    }

    async fetch(): Promise<OpstinaIlindenItem[]> {
        return fetchJson(this.url, opstinaIlindenResponseSchema, {
            headers: { ...BROWSER_JSON_HEADERS },
        });
    }

    async parse(
        posts: OpstinaIlindenItem[],
    ): Promise<OpstinaIlindenReportInsert[]> {
        const now = new Date();
        const results: OpstinaIlindenReportInsert[] = [];

        for (const post of posts) {
            const publishDate = parseWordPressPublishDate(post);
            if (!publishDate) continue;

            const title = this.cleanText(post.title.rendered);
            const body = this.cleanText(post.content.rendered);
            if (!body && !title) continue;

            const category = this.classifyPost(title);
            if (!category) continue;

            const locations = this.extractLocations(title, body);
            const targets = locations.length === 0 ? ['Илинден'] : locations;
            for (const location of targets) {
                const locationLabel = this.formatLocationLabel(location);
                const placeRef = this.placeResolver.resolve(
                    ILINDEN_MUNICIPALITY_CODE,
                    locationLabel,
                );
                results.push({
                    externalId:
                        targets.length === 1
                            ? hashExternalId(post.id)
                            : hashExternalId(post.id, location.toLowerCase()),
                    source: this.source,
                    category,
                    title: this.formatTitle(category, location),
                    description: this.formatDescription(title, body),
                    municipalityCode: ILINDEN_MUNICIPALITY_CODE,
                    locationLabel,
                    geom: placeRef
                        ? formatEwktPoint(placeRef.lng, placeRef.lat)
                        : null,
                    ...this.parseEventWindow(
                        category,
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

        return results;
    }

    private classifyPost(title: string): 'water' | 'road' | null {
        if (NOISE_RE.test(title)) return null;
        if (WATER_TITLE_RE.test(title)) return 'water';
        if (ROAD_TITLE_RE.test(title)) return 'road';
        return null;
    }

    private parseEventWindow(
        category: 'water' | 'road',
        title: string,
        body: string,
        publishDate: Date,
        now: Date,
    ): EventWindow {
        const isClosed = CLOSED_RE.test(`${title} ${body}`);

        const window =
            this.parseMultiDayWindow(body) ?? this.parseSingleDayWindow(body);
        if (window) {
            return {
                startsAt: window.startsAt,
                endsAt: window.endsAt,
                status: deriveLifecycleStatus(
                    now,
                    window.startsAt,
                    window.endsAt,
                    { closed: isClosed },
                ),
            };
        }

        const ttlMs =
            category === 'road' ? UNDATED_ROAD_TTL_MS : UNDATED_WATER_TTL_MS;
        const ageMs = now.getTime() - publishDate.getTime();

        return {
            startsAt: publishDate,
            endsAt: null,
            status: isClosed || ageMs > ttlMs ? 'ended' : 'ongoing',
        };
    }

    private parseMultiDayWindow(
        body: string,
    ): { startsAt: Date; endsAt: Date } | null {
        const match = body.match(MULTI_DAY_WINDOW_RE);
        if (!match) return null;

        const days = (match[4] ?? '')
            .split(/[^\p{L}]+/u)
            .filter((word) => WEEKDAYS.has(word.toLowerCase())).length;
        if (days === 0) return null;

        const day = formatIsoDay(
            match[3] ?? '',
            match[2] ?? '',
            match[1] ?? '',
        );
        const start = buildLocalWindow(day, 0, 0, 0, 0);
        if (!start) return null;

        const endDay = new Date(`${day}T00:00:00Z`);
        endDay.setUTCDate(endDay.getUTCDate() + days);
        const end = buildLocalWindow(
            endDay.toISOString().slice(0, 10),
            0,
            0,
            23,
            59,
            59,
            999,
        );
        if (!end) return null;

        return { startsAt: start.startsAt, endsAt: end.endsAt };
    }

    private parseSingleDayWindow(
        body: string,
    ): { startsAt: Date; endsAt: Date } | null {
        const match = body.match(SINGLE_DAY_RE);
        if (!match) return null;

        const day = formatIsoDay(
            match[3] ?? '',
            match[2] ?? '',
            match[1] ?? '',
        );
        const timeMatch = body.match(PERIOD_TIME_RE);

        if (timeMatch?.[1] && timeMatch[3]) {
            return buildLocalWindow(
                day,
                Number(timeMatch[1]),
                timeMatch[2] === undefined ? 0 : Number(timeMatch[2]),
                Number(timeMatch[3]),
                timeMatch[4] === undefined ? 0 : Number(timeMatch[4]),
            );
        }

        return buildLocalWindow(day, 0, 0, 23, 59, 59, 999);
    }

    private extractLocations(title: string, body: string): string[] {
        const names =
            this.extractPrefixedNames(body) ??
            this.extractPrefixedNames(title) ??
            this.extractAnchoredList(body) ??
            this.extractAnchoredList(title);

        return names ? expandPlaceList(names) : [];
    }

    private extractPrefixedNames(text: string): string[] | null {
        const names = [...text.matchAll(PREFIXED_NAME_RE)]
            .map((match) => match[1]?.trim())
            .filter((name): name is string => Boolean(name));

        return names.length > 0 ? [...new Set(names)] : null;
    }

    private extractAnchoredList(text: string): string[] | null {
        const anchor = text.match(LOCATION_ANCHOR_RE);
        if (!anchor || anchor.index === undefined) return null;

        const names: string[] = [];
        for (const raw of text
            .slice(anchor.index + anchor[0].length)
            .split(/\s+/)) {
            const word = raw.replace(/[.,;:]+$/u, '');
            if (word === '') break;
            if (word === 'и' || word === 'И') continue;
            if (!/^\p{Lu}\p{L}+/u.test(word)) break;
            names.push(word);
        }

        return names.length > 0 ? names : null;
    }

    private formatLocationLabel(location: string): string {
        return /(?:^|,\s*)Илинден$/iu.test(location)
            ? location
            : `${location}, Илинден`;
    }

    private formatTitle(category: 'water' | 'road', location: string): string {
        return category === 'water'
            ? `Прекин во водоснабдувањето: ${location}`
            : `Реконструкција на улица: ${location}`;
    }

    private formatDescription(title: string, body: string): string {
        const prose = body.trim() || title.trim();

        return formatSummarySentences(splitSentences(prose));
    }

    private cleanText(raw: string): string {
        return decodeHtmlText(
            raw.replace(/<!--more-->/gi, '').replace(/\u00a0/g, ' '),
        );
    }
}
