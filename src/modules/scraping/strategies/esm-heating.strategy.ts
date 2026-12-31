import type { EsmHeatingReportInsert } from '../../../core/types/esm-heating.js';
import {
    type EsmHeatingPost,
    esmHeatingResponseSchema,
} from '../../../core/validation/esm-heating.js';
import type { PlaceRef, PlaceResolver } from '../place-resolver.js';
import type { ScrapingStrategy } from '../strategy.interface.js';
import { BROWSER_JSON_HEADERS, fetchJson } from './util/fetch.js';
import { formatEwktPoint } from './util/geo.js';
import { hashExternalId } from './util/hash.js';
import {
    decodeHtmlText,
    ensurePeriod,
    formatMacedonianList,
} from './util/text.js';
import {
    buildLocalWindow,
    deriveLifecycleStatus,
    formatIsoDay,
    parseWordPressPublishDate,
} from './util/time.js';

const OUTAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SKOPJE_FALLBACK = 'Скопје';

const TITLE_OPERATIONAL_RE = /прекин|дефект|нормализиран/iu;
const TITLE_RESTORED_RE = /нормализиран/iu;
const TITLE_NOISE_RE =
    /телефонск|контакт\s+центар|наплатн|работн\p{L}*\s+време|привремен\p{L}*\s+прекинув/iu;
const HEATING_SIGNAL_RE =
    /топлин|греењ|дистрибутивн\p{L}*\s+мреж|(?<!\p{L})вод(?:от|ови)?(?!\p{L})/iu;
const PARTIAL_ONGOING_RE =
    /с[еè]\s+уште\s+(?:има|трае)|има\s+прекин\s+(?:во|на)\s+испорака(?:та)?\s+на\s+топлинска\s+енергија\s+кај\s+следни/iu;
const BOILERPLATE_RE = /\s*За\s+(?:дополнителни|повеќе)\s+информации[\s\S]*$/iu;
const POST_LINK_RE = /\?p=(\d+)/gi;

const SCHEDULED_TIME_FIRST_RE =
    /од\s+(\d{1,2})(?::(\d{2}))?\s*часот\s+на\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/iu;
const SCHEDULED_DATE_FIRST_RE =
    /на\s+(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*година)?\s+(?:во|од)\s+(\d{1,2})(?::(\d{2}))?\s*часот/iu;

const STREET_MENTION_RE =
    /(?:ул\.|бул\.)\s*[„"“]?([А-ЯЀ-Џа-яѐ-џA-Za-z0-9.\s-]+?)(?=[,“”";()[\]]|\s+(?:е\s+нормализиран|испораката|и\s+поради|од\s+страна|каде|по\s+што|поради|прекин|бр\.?|број|бб)(?=\s|$|[.,])|\.|\s*$)/iu;
const ADDRESS_LINE_SIGNAL_RE =
    /(?<!\p{L})(?:бр\.?|број|бб)(?!\p{L})|^\s*(?:•\s*)?(?:ул\.|бул\.)/iu;
const ADDRESS_NOISE_RE =
    /телефон|3076|потрошувач|дефект|испорака|санација|приклучување/iu;
const STREET_DEFECT_CONTEXT_RE =
    /(?:на\s+)((?:ул\.|бул\.)\s*[„"“]?[^,.;()]+)/iu;

const STREET_LOOKUP_EXPANSIONS: readonly [RegExp, string][] = [
    [/^митрополит\s+т\.?\s*гологанов$/iu, 'Митрополит Теодосиј Гологанов'],
    [/^ј\.?\s*х\.?\s*џинот$/iu, 'Јордан Хаџиконстантинов Џинот'],
    [/^(?:наум\s+н\.?|н\.?\s*н\.?)\s*борче$/iu, 'Наум Наумовски Борче'],
    [/^3-?та\s+македонска\s+ударна\s+бригада$/iu, 'Трета Македонска Бригада'],
    [/^димитар\s+влахов$/iu, 'Кеј Димитар Влахов'],
    [/^никола\s+добровиќ$/iu, 'Архитект Никола Добровиќ'],
];

type SkopjeMunicipality = {
    readonly code: string;
    readonly name: string;
};

const SKOPJE_MUNICIPALITIES: readonly SkopjeMunicipality[] = [
    { code: 'MK0080903', name: 'Центар' },
    { code: 'MK0080907', name: 'Карпош' },
    { code: 'MK0080901', name: 'Аеродром' },
    { code: 'MK0080908', name: 'Кисела Вода' },
    { code: 'MK0080905', name: 'Гази Баба' },
    { code: 'MK0080904', name: 'Чаир' },
    { code: 'MK0080906', name: 'Ѓорче Петров' },
];

const MUNICIPALITY_BY_CODE = new Map<string, SkopjeMunicipality>(
    SKOPJE_MUNICIPALITIES.map((municipality) => [
        municipality.code,
        municipality,
    ]),
);

type AreaPattern = {
    readonly pattern: RegExp;
    readonly name: string;
    readonly municipalityCode: string;
    readonly isMunicipality: boolean;
};

function areaEntry(
    source: string,
    name: string,
    municipalityCode: string,
    isMunicipality = false,
): AreaPattern {
    return {
        pattern: new RegExp(`(?<!\\p{L})(?:${source})(?!\\p{L})`, 'giu'),
        name,
        municipalityCode,
        isMunicipality,
    };
}

const AREA_PATTERNS: readonly AreaPattern[] = [
    areaEntry(
        'стара(?:та)?\\s+скопска\\s+чаршија',
        'Стара скопска чаршија',
        'MK0080904',
    ),
    areaEntry('клинички(?:от)?\\s+центар', 'Клинички центар', 'MK0080903'),
    areaEntry('градежен\\s+факултет', 'Градежен факултет', 'MK0080903'),
    areaEntry('градска\\s+болница', 'Градска болница', 'MK0080903'),
    areaEntry('јане\\s+сандански', 'Јане Сандански', 'MK0080901'),
    areaEntry('стар\\s+аеродром', 'Стар Аеродром', 'MK0080901'),
    areaEntry('ново\\s+лисиче', 'Ново Лисиче', 'MK0080901'),
    areaEntry('топанско\\s+поле', 'Топанско Поле', 'MK0080904'),
    areaEntry('дебар\\s+маало', 'Дебар Маало', 'MK0080903'),
    areaEntry('тафталиџе\\s*1', 'Тафталиџе 1', 'MK0080907'),
    areaEntry('тафталиџе\\s*2', 'Тафталиџе 2', 'MK0080907'),
    areaEntry('автокоманда', 'Автокоманда', 'MK0080905'),
    areaEntry('карпош\\s*1', 'Карпош 1', 'MK0080907'),
    areaEntry('карпош\\s*2', 'Карпош 2', 'MK0080907'),
    areaEntry('карпош\\s*3', 'Карпош 3', 'MK0080907'),
    areaEntry('карпош\\s*4', 'Карпош 4', 'MK0080907'),
    areaEntry('бит\\s+пазар', 'Бит Пазар', 'MK0080904'),
    areaEntry('буњаковец', 'Буњаковец', 'MK0080903'),
    areaEntry('капиштец', 'Капиштец', 'MK0080903'),
    areaEntry('расадник', 'Расадник', 'MK0080908'),
    areaEntry('железара', 'Железара', 'MK0080905'),
    areaEntry('мичурин', 'Мичурин', 'MK0080901'),
    areaEntry('острово', 'Острово', 'MK0080901'),
    areaEntry('лисиче', 'Лисиче', 'MK0080901'),
    areaEntry('пржино', 'Пржино', 'MK0080908'),
    areaEntry('црниче', 'Црниче', 'MK0080908'),
    areaEntry('маџари', 'Маџари', 'MK0080905'),
    areaEntry('пролет', 'Пролет', 'MK0080903'),
    areaEntry('козле', 'Козле', 'MK0080907'),
    areaEntry('водно', 'Водно', 'MK0080903'),
    areaEntry('зебра', 'Зебра', 'MK0080903'),
    areaEntry('влае', 'Влае', 'MK0080907'),
    areaEntry('хром', 'Хром', 'MK0080906'),
    areaEntry('ѓорче\\s+петров', 'Ѓорче Петров', 'MK0080906', true),
    areaEntry('кисела\\s+вода', 'Кисела Вода', 'MK0080908', true),
    areaEntry('гази\\s+баба', 'Гази Баба', 'MK0080905', true),
    areaEntry('аеродром', 'Аеродром', 'MK0080901', true),
    areaEntry('карпош', 'Карпош', 'MK0080907', true),
    areaEntry('чаир', 'Чаир', 'MK0080904', true),
    areaEntry(
        '(?<!клинички\\s)(?<!клиничкиот\\s)(?<!конзерваторски\\s)(?<!реонски\\s)(?<!спортски\\s)(?<!училишен\\s)(?<!контакт\\s)центар',
        'Центар',
        'MK0080903',
        true,
    ),
];

type PostClass = 'outage' | 'partial-restoration' | 'restoration';

type MatchedArea = {
    readonly municipalityCode: string;
    readonly municipalityName: string;
    readonly name: string;
    readonly isMunicipality: boolean;
};

type GroupedArea = {
    readonly location: string;
    readonly locationLabel: string;
    readonly municipalityCode: string;
    readonly municipalityName: string;
    readonly neighborhoods: string[];
};

type StreetEntry = {
    readonly prefix: 'ул.' | 'бул.';
    readonly name: string;
    rawLine: string;
    readonly sectionAreas: MatchedArea[];
};

type EmittedTarget = {
    readonly location: string;
    readonly locationLabel: string;
    readonly municipalityCode: string | null;
    readonly municipalityName: string | null;
    readonly neighborhoods: string[];
    readonly street: string | null;
    readonly streetDetail: string | null;
    readonly missedStreets: string[];
    readonly geom: string | null;
};

type ClassifiedPost = {
    readonly post: EsmHeatingPost;
    readonly publishDate: Date;
    readonly title: string;
    readonly editorHtml: string;
    readonly bodyText: string;
    readonly proseText: string;
    readonly kind: PostClass;
    readonly linkedPostIds: number[];
    readonly streetEntries: StreetEntry[];
    readonly streets: string[];
    readonly defectStreet: string | null;
    readonly restoredAreas: MatchedArea[];
};

type OutageEntry = {
    readonly source: ClassifiedPost;
    readonly startsAt: Date;
    readonly target: EmittedTarget;
    readonly isMultiLocation: boolean;
};

export class EsmHeatingStrategy
    implements ScrapingStrategy<EsmHeatingPost[], EsmHeatingReportInsert>
{
    readonly source = 'esm-heating';
    readonly url: string;
    readonly category = 'power' as const;
    readonly target = 'reports';
    readonly schedule: string;
    private readonly placeResolver: PlaceResolver;

    constructor(url: string, schedule: string, placeResolver: PlaceResolver) {
        this.url = url;
        this.schedule = schedule;
        this.placeResolver = placeResolver;
    }

    async fetch(): Promise<EsmHeatingPost[]> {
        return fetchJson(this.url, esmHeatingResponseSchema, {
            headers: { ...BROWSER_JSON_HEADERS },
        });
    }

    async parse(posts: EsmHeatingPost[]): Promise<EsmHeatingReportInsert[]> {
        const now = new Date();
        const classified: ClassifiedPost[] = [];

        for (const post of posts) {
            const item = this.classifyPost(post);
            if (item !== null) {
                classified.push(item);
            }
        }

        const restorations = classified.filter(
            (item) =>
                item.kind === 'restoration' ||
                item.kind === 'partial-restoration',
        );

        const outageEntries: OutageEntry[] = [];

        for (const item of classified) {
            if (item.kind === 'restoration') continue;

            const isPartial = item.kind === 'partial-restoration';
            const targets = this.resolveTargets(item, isPartial);
            const startsAt = isPartial
                ? item.publishDate
                : (this.parseScheduledStart(item.bodyText) ?? item.publishDate);
            const isMultiLocation = targets.length > 1;

            for (const target of targets) {
                outageEntries.push({
                    source: item,
                    startsAt,
                    target,
                    isMultiLocation,
                });
            }
        }

        return outageEntries.map((entry) => {
            const closure = this.findClosure(entry, restorations);
            const status = this.resolveStatus(
                now,
                entry.startsAt,
                closure?.publishDate ?? null,
            );
            const endsAt =
                closure !== null && closure.publishDate > entry.startsAt
                    ? closure.publishDate
                    : null;

            return {
                externalId: entry.isMultiLocation
                    ? this.buildExternalId(
                          entry.source.post.id,
                          entry.target.locationLabel.toLowerCase(),
                      )
                    : this.buildExternalId(entry.source.post.id),
                source: this.source,
                category: this.category,
                title: this.formatTitle(entry.target.location),
                description: this.formatDescription(entry.source, entry.target),
                municipalityCode: entry.target.municipalityCode,
                locationLabel: entry.target.locationLabel,
                geom: entry.target.geom,
                status,
                observedAt: now,
                startsAt: entry.startsAt,
                endsAt,
                rawPayload: {
                    postId: entry.source.post.id,
                    date: entry.source.post.date.trim(),
                    dateGmt: entry.source.post.date_gmt.trim(),
                    link: entry.source.post.link.trim(),
                    title: entry.source.title,
                    street: entry.target.street,
                    streets: entry.source.streets,
                    restoredByPostId: closure?.post.id ?? null,
                },
            };
        });
    }

    private classifyPost(post: EsmHeatingPost): ClassifiedPost | null {
        const publishDate = parseWordPressPublishDate(post);
        if (!publishDate) return null;

        const title = decodeHtmlText(post.title.rendered);
        if (!title || !TITLE_OPERATIONAL_RE.test(title)) return null;
        if (TITLE_NOISE_RE.test(title)) return null;

        const editorHtml = this.extractEditorHtml(post.content.rendered);
        const bodyText = this.stripBoilerplate(decodeHtmlText(editorHtml));
        const combined = `${title} ${bodyText}`;

        if (!HEATING_SIGNAL_RE.test(combined)) return null;

        const isRestored = TITLE_RESTORED_RE.test(title);
        const kind: PostClass = isRestored
            ? PARTIAL_ONGOING_RE.test(combined)
                ? 'partial-restoration'
                : 'restoration'
            : 'outage';

        const linkedPostIds = [
            ...new Set(
                Array.from(editorHtml.matchAll(POST_LINK_RE), (match) =>
                    Number(match[1]),
                ).filter((id) => Number.isInteger(id) && id !== post.id),
            ),
        ];

        const streetSourceHtml =
            kind === 'partial-restoration'
                ? this.sliceOngoingHtml(editorHtml)
                : editorHtml;
        const streetEntries = this.extractStreetEntries(streetSourceHtml);
        const streets = streetEntries.map((entry) => entry.name);
        const proseText = this.extractProse(editorHtml);
        const defectStreet =
            this.extractStreetMention(title) ??
            this.extractDefectStreet(proseText);
        const restoredAreas =
            kind === 'outage' ? [] : this.extractRestoredAreas(title, bodyText);

        return {
            post,
            publishDate,
            title,
            editorHtml,
            bodyText,
            proseText,
            kind,
            linkedPostIds,
            streetEntries,
            streets,
            defectStreet,
            restoredAreas,
        };
    }

    private extractEditorHtml(rawHtml: string): string {
        const stripped = rawHtml
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
            .replace(/<svg[\s\S]*?<\/svg>/gi, '');

        const openRe =
            /<div[^>]*class="[^"]*elementor-widget-text-editor[^"]*"[^>]*>/gi;
        const blocks: string[] = [];

        while (true) {
            const openMatch = openRe.exec(stripped);
            if (openMatch === null) break;

            const start = openMatch.index + openMatch[0].length;
            let depth = 1;
            const tagRe = /<(\/?)div\b[^>]*>/gi;
            tagRe.lastIndex = start;

            while (true) {
                const tagMatch = tagRe.exec(stripped);
                if (tagMatch === null) break;
                depth += tagMatch[1] === '/' ? -1 : 1;
                if (depth === 0) {
                    blocks.push(stripped.slice(start, tagMatch.index));
                    break;
                }
            }
        }

        return blocks.length > 0 ? blocks.join('\n') : stripped;
    }

    private sliceOngoingHtml(editorHtml: string): string {
        const match = editorHtml.match(PARTIAL_ONGOING_RE);
        if (match?.index !== undefined) {
            return editorHtml.slice(match.index);
        }
        return editorHtml;
    }

    private stripBoilerplate(text: string): string {
        return text.replace(BOILERPLATE_RE, '').replace(/\s+/g, ' ').trim();
    }

    private extractStreetEntries(html: string): StreetEntry[] {
        const hasLi = /<li[^>]*>/i.test(html);
        const blockRe = /<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
        let currentSectionAreas: MatchedArea[] = [];
        const byName = new Map<string, StreetEntry>();

        while (true) {
            const match = blockRe.exec(html);
            if (match === null) break;

            const tag = (match[1] ?? '').toLowerCase();
            const inner = match[2] ?? '';

            if (tag === 'p') {
                const text = decodeHtmlText(inner);
                if (!text) continue;
                if (BOILERPLATE_RE.test(text)) break;

                if (text.length < 80 && !/[.!?]$/u.test(text)) {
                    const areas = this.extractAreas(text);
                    if (areas.length > 0) {
                        currentSectionAreas = areas;
                        continue;
                    }
                }

                if (!hasLi) {
                    for (const part of inner.split(/<br\s*\/?>/gi)) {
                        this.recordStreetLine(
                            decodeHtmlText(part),
                            currentSectionAreas,
                            byName,
                        );
                    }
                }
            } else {
                this.recordStreetLine(
                    decodeHtmlText(inner),
                    currentSectionAreas,
                    byName,
                );
            }
        }

        return [...byName.values()];
    }

    private recordStreetLine(
        line: string,
        sectionAreas: readonly MatchedArea[],
        byName: Map<string, StreetEntry>,
    ): void {
        if (!line || !ADDRESS_LINE_SIGNAL_RE.test(line)) return;
        if (ADDRESS_NOISE_RE.test(line)) return;

        const trimmed = line.replace(/^[•\-–—*]\s*/u, '').trim();
        const prefix: 'ул.' | 'бул.' = /^(?:бул\.|булевар)\s*/iu.test(trimmed)
            ? 'бул.'
            : 'ул.';

        const name = trimmed
            .replace(/\s*(?::|\s)(?:бр\.?|број|бб)(?!\p{L}).*$/iu, '')
            .replace(/\s+\d[\dА-Яа-я,\s-]*$/u, '')
            .replace(/\([^)]*\)/g, '')
            .replace(/[„“”"]/g, '')
            .replace(/^(?:ул\.|бул\.|улица|булевар)\s*/iu, '')
            .replace(/[:.,;]+$/u, '')
            .trim();

        if (!name) return;

        const key = name.toLowerCase();
        const existing = byName.get(key);
        if (existing) {
            if (!existing.rawLine.includes(trimmed)) {
                existing.rawLine = `${existing.rawLine}, ${trimmed}`;
            }
            return;
        }

        byName.set(key, {
            prefix,
            name,
            rawLine: trimmed,
            sectionAreas: [...sectionAreas],
        });
    }

    private expandStreetLookupName(name: string): string {
        for (const [pattern, expansion] of STREET_LOOKUP_EXPANSIONS) {
            if (pattern.test(name)) return expansion;
        }
        return name;
    }

    private extractProse(editorHtml: string): string {
        const paragraphs = Array.from(
            editorHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi),
            (match) => match[1] ?? '',
        );

        const proseParts: string[] = [];

        for (const paragraph of paragraphs) {
            const text = decodeHtmlText(paragraph);
            if (!text) continue;
            if (BOILERPLATE_RE.test(text)) break;
            const isAddressLine =
                ADDRESS_LINE_SIGNAL_RE.test(text) &&
                !/[.!?]$/u.test(text) &&
                !/поради|прекин|нормализиран/iu.test(text);
            if (isAddressLine) continue;
            if (/^(?:\p{L}+\s+){1,3}\d[\dА-Яа-я,\s-]*$/u.test(text)) continue;
            if (/^[•\-–—*]/u.test(text)) continue;
            if (text.length < 40 && !/[.!?]/u.test(text)) continue;
            proseParts.push(text);
        }

        const joined = this.stripBoilerplate(proseParts.join(' '));
        return joined || this.stripBoilerplate(decodeHtmlText(editorHtml));
    }

    private extractStreetMention(text: string): string | null {
        const match = text.match(STREET_MENTION_RE);
        const raw = match?.[1]
            ?.replace(/[„“”"]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        return raw ? `ул. ${raw.replace(/^(?:ул\.|бул\.)\s*/iu, '')}` : null;
    }

    private extractDefectStreet(proseText: string): string | null {
        const match = proseText.match(STREET_DEFECT_CONTEXT_RE);
        const raw = match?.[1]
            ?.replace(/[„“”"]/g, '')
            .replace(/[:.,;]+$/u, '')
            .replace(/\s+/g, ' ')
            .trim();
        return raw ?? null;
    }

    private extractAreas(text: string): MatchedArea[] {
        const matchedRanges: Array<[number, number]> = [];
        const seen = new Set<string>();
        const areas: MatchedArea[] = [];

        for (const entry of AREA_PATTERNS) {
            for (const match of text.matchAll(entry.pattern)) {
                const start = match.index ?? 0;
                const end = start + match[0].length;
                if (
                    matchedRanges.some(
                        ([rangeStart, rangeEnd]) =>
                            start < rangeEnd && end > rangeStart,
                    )
                ) {
                    continue;
                }
                matchedRanges.push([start, end]);

                const key = `${entry.municipalityCode}:${entry.name.toLowerCase()}`;
                if (seen.has(key)) continue;
                seen.add(key);

                const municipality = MUNICIPALITY_BY_CODE.get(
                    entry.municipalityCode,
                );
                if (!municipality) continue;

                areas.push({
                    municipalityCode: municipality.code,
                    municipalityName: municipality.name,
                    name: entry.name,
                    isMunicipality: entry.isMunicipality,
                });
            }
        }

        return areas;
    }

    private extractRestoredAreas(
        title: string,
        bodyText: string,
    ): MatchedArea[] {
        const ongoingMatch = bodyText.match(PARTIAL_ONGOING_RE);
        const restoredBody =
            ongoingMatch?.index !== undefined
                ? bodyText.slice(0, ongoingMatch.index)
                : bodyText;

        const titleMatch = title.match(/прекин\p{L}*\s+с[еè]\s+уште/iu);
        const restoredTitle =
            titleMatch?.index !== undefined
                ? title.slice(0, titleMatch.index)
                : title;

        return this.extractAreas(`${restoredTitle} ${restoredBody}`);
    }

    private groupAreasByMunicipality(
        areas: readonly MatchedArea[],
    ): Map<string, GroupedArea> {
        const byMunicipality = new Map<string, MatchedArea[]>();
        for (const area of areas) {
            const list = byMunicipality.get(area.municipalityCode) ?? [];
            list.push(area);
            byMunicipality.set(area.municipalityCode, list);
        }

        const grouped = new Map<string, GroupedArea>();
        for (const [municipalityCode, items] of byMunicipality) {
            const municipality = MUNICIPALITY_BY_CODE.get(municipalityCode);
            if (!municipality) continue;

            const specificNames = [
                ...new Set(
                    items
                        .filter((item) => !item.isMunicipality)
                        .map((item) => item.name),
                ),
            ];
            const names =
                specificNames.length > 0 ? specificNames : [municipality.name];
            const location = formatMacedonianList(names) ?? municipality.name;
            const locationLabel =
                location.toLowerCase() === municipality.name.toLowerCase()
                    ? municipality.name
                    : `${location}, ${municipality.name}`;

            grouped.set(municipalityCode, {
                location,
                locationLabel,
                municipalityCode: municipality.code,
                municipalityName: municipality.name,
                neighborhoods: specificNames,
            });
        }

        return grouped;
    }

    private resolvePostAreas(
        item: ClassifiedPost,
        isPartial: boolean,
    ): Map<string, GroupedArea> {
        if (isPartial) {
            const ongoingHtml = this.sliceOngoingHtml(item.editorHtml);
            const ongoingProse = this.stripBoilerplate(
                decodeHtmlText(
                    ongoingHtml.replace(/<li[^>]*>[\s\S]*?<\/li>/gi, ' '),
                ),
            );
            const sectionAreas = item.streetEntries.flatMap(
                (entry) => entry.sectionAreas,
            );
            const proseAreas = this.extractAreas(ongoingProse);
            const combined = [...proseAreas, ...sectionAreas];
            if (combined.length > 0) {
                return this.groupAreasByMunicipality(combined);
            }

            const ongoingStreet = this.extractDefectStreet(ongoingProse);
            const voted = this.voteMunicipality([
                ...(ongoingStreet ? [ongoingStreet] : []),
                ...item.streets,
            ]);
            return voted !== null
                ? this.singleMunicipalityMap(voted)
                : new Map();
        }

        const titleAreas = this.extractAreas(item.title);
        if (titleAreas.length > 0) {
            return this.groupAreasByMunicipality(titleAreas);
        }

        const titleStreet = this.extractStreetMention(item.title);
        if (titleStreet !== null) {
            const voted = this.voteMunicipality([titleStreet, ...item.streets]);
            if (voted !== null) {
                return this.singleMunicipalityMap(voted);
            }
        }

        const proseAreas = this.extractAreas(item.proseText);
        if (proseAreas.length > 0) {
            return this.groupAreasByMunicipality(proseAreas);
        }

        const voted = this.voteMunicipality([
            ...(item.defectStreet ? [item.defectStreet] : []),
            ...item.streets,
        ]);
        return voted !== null ? this.singleMunicipalityMap(voted) : new Map();
    }

    private singleMunicipalityMap(
        municipality: SkopjeMunicipality,
    ): Map<string, GroupedArea> {
        return new Map([
            [
                municipality.code,
                {
                    location: municipality.name,
                    locationLabel: municipality.name,
                    municipalityCode: municipality.code,
                    municipalityName: municipality.name,
                    neighborhoods: [],
                },
            ],
        ]);
    }

    private resolveTargets(
        item: ClassifiedPost,
        isPartial: boolean,
    ): EmittedTarget[] {
        const postAreas = this.resolvePostAreas(item, isPartial);

        if (item.streetEntries.length === 0) {
            if (postAreas.size === 0) {
                return [this.skopjeFallback()];
            }
            return Array.from(postAreas.values(), (area) =>
                this.areaToTarget(area, item.defectStreet, []),
            );
        }

        const postVoted =
            postAreas.size === 0 ? this.voteMunicipality(item.streets) : null;

        type StreetMatch = {
            entry: StreetEntry;
            hits: Array<{ mun: SkopjeMunicipality; ref: PlaceRef }>;
        };

        const matches: StreetMatch[] = item.streetEntries.map((entry) => {
            const candidateCodes =
                entry.sectionAreas.length > 0
                    ? [
                          ...new Set(
                              entry.sectionAreas.map(
                                  (area) => area.municipalityCode,
                              ),
                          ),
                      ]
                    : postAreas.size > 0
                      ? [...postAreas.keys()]
                      : postVoted !== null
                        ? [postVoted.code]
                        : SKOPJE_MUNICIPALITIES.map((mun) => mun.code);

            const lookupName = this.expandStreetLookupName(entry.name);
            const hits: Array<{ mun: SkopjeMunicipality; ref: PlaceRef }> = [];

            for (const code of candidateCodes) {
                const mun = MUNICIPALITY_BY_CODE.get(code);
                if (!mun) continue;
                const ref = this.placeResolver.resolve(
                    mun.code,
                    `${entry.prefix} ${lookupName}, ${mun.name}`,
                );
                if (ref) {
                    hits.push({ mun, ref });
                }
            }

            return { entry, hits };
        });

        const streetTargets: EmittedTarget[] = [];
        const coveredMunicipalities = new Set<string>();
        const geocodedVoteCounts = new Map<string, number>();
        const missedEntries: StreetEntry[] = [];

        for (const { entry, hits } of matches) {
            const uniqueHit = hits.length === 1 ? hits[0] : undefined;
            if (uniqueHit !== undefined) {
                const location = `${entry.prefix} ${entry.name}`;
                streetTargets.push({
                    location,
                    locationLabel: `${location}, ${uniqueHit.mun.name}`,
                    municipalityCode: uniqueHit.mun.code,
                    municipalityName: uniqueHit.mun.name,
                    neighborhoods: [],
                    street: entry.name,
                    streetDetail: entry.rawLine,
                    missedStreets: [],
                    geom: formatEwktPoint(uniqueHit.ref.lng, uniqueHit.ref.lat),
                });
                coveredMunicipalities.add(uniqueHit.mun.code);
                geocodedVoteCounts.set(
                    uniqueHit.mun.code,
                    (geocodedVoteCounts.get(uniqueHit.mun.code) ?? 0) + 1,
                );
            } else {
                missedEntries.push(entry);
            }
        }

        const majorityGeocodedCode = this.pickTopCode(geocodedVoteCounts);
        const fallbackBuckets = new Map<string, StreetEntry[]>();
        const unmappedMissed: StreetEntry[] = [];

        for (const entry of missedEntries) {
            const firstPostMun = postAreas.keys().next().value;
            let munCode: string | null =
                entry.sectionAreas[0]?.municipalityCode ?? null;
            if (munCode === null && postAreas.size === 1 && firstPostMun) {
                munCode = firstPostMun;
            }
            if (munCode === null) {
                munCode =
                    majorityGeocodedCode ??
                    firstPostMun ??
                    postVoted?.code ??
                    null;
            }

            if (munCode === null) {
                unmappedMissed.push(entry);
                continue;
            }
            const bucket = fallbackBuckets.get(munCode) ?? [];
            bucket.push(entry);
            fallbackBuckets.set(munCode, bucket);
        }

        const fallbackTargets: EmittedTarget[] = [];

        for (const [munCode, bucket] of fallbackBuckets) {
            const mun = MUNICIPALITY_BY_CODE.get(munCode);
            if (!mun) continue;
            const area =
                postAreas.get(munCode) ??
                this.singleMunicipalityMap(mun).get(munCode);
            if (!area) continue;
            fallbackTargets.push(
                this.areaToTarget(
                    area,
                    item.defectStreet,
                    bucket.map((entry) => entry.name),
                ),
            );
            coveredMunicipalities.add(munCode);
        }

        if (unmappedMissed.length > 0) {
            fallbackTargets.push({
                ...this.skopjeFallback(),
                missedStreets: unmappedMissed.map((entry) => entry.name),
            });
        }

        for (const [munCode, area] of postAreas) {
            if (coveredMunicipalities.has(munCode)) continue;
            fallbackTargets.push(
                this.areaToTarget(area, item.defectStreet, []),
            );
        }

        return [...streetTargets, ...fallbackTargets];
    }

    private areaToTarget(
        area: GroupedArea,
        defectStreet: string | null,
        missedStreets: string[],
    ): EmittedTarget {
        return {
            location: area.location,
            locationLabel: area.locationLabel,
            municipalityCode: area.municipalityCode,
            municipalityName: area.municipalityName,
            neighborhoods: area.neighborhoods,
            street: null,
            streetDetail: null,
            missedStreets,
            geom: this.resolveAreaGeom(area, defectStreet),
        };
    }

    private resolveAreaGeom(
        area: GroupedArea,
        defectStreet: string | null,
    ): string | null {
        const labelRef = this.placeResolver.resolve(
            area.municipalityCode,
            area.locationLabel,
        );
        if (labelRef) {
            return formatEwktPoint(labelRef.lng, labelRef.lat);
        }

        for (const neighborhood of area.neighborhoods) {
            const nbRef = this.placeResolver.resolve(
                area.municipalityCode,
                `${neighborhood}, ${area.municipalityName}`,
            );
            if (nbRef) {
                return formatEwktPoint(nbRef.lng, nbRef.lat);
            }
        }

        if (defectStreet !== null) {
            const bare = defectStreet
                .replace(/^(?:ул\.|бул\.)\s*/iu, '')
                .trim();
            const lookup = this.expandStreetLookupName(bare);
            const defectRef = this.placeResolver.resolve(
                area.municipalityCode,
                `ул. ${lookup}, ${area.municipalityName}`,
            );
            if (defectRef) {
                return formatEwktPoint(defectRef.lng, defectRef.lat);
            }
        }

        return null;
    }

    private skopjeFallback(): EmittedTarget {
        return {
            location: SKOPJE_FALLBACK,
            locationLabel: SKOPJE_FALLBACK,
            municipalityCode: null,
            municipalityName: null,
            neighborhoods: [],
            street: null,
            streetDetail: null,
            missedStreets: [],
            geom: null,
        };
    }

    private pickTopCode(counts: ReadonlyMap<string, number>): string | null {
        let bestCode: string | null = null;
        let bestCount = 0;

        for (const [code, count] of counts) {
            if (count > bestCount) {
                bestCode = code;
                bestCount = count;
            }
        }

        return bestCode;
    }

    private voteMunicipality(
        streets: readonly string[],
    ): SkopjeMunicipality | null {
        const votes = new Map<string, number>();
        const seen = new Set<string>();

        for (const street of streets) {
            const bare = street.replace(/^(?:ул\.|бул\.)\s*/iu, '').trim();
            if (!bare) continue;
            const key = bare.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            const lookup = this.expandStreetLookupName(bare);
            for (const municipality of SKOPJE_MUNICIPALITIES) {
                const hit = this.placeResolver.resolve(
                    municipality.code,
                    `ул. ${lookup}, ${municipality.name}`,
                );
                if (hit) {
                    votes.set(
                        municipality.code,
                        (votes.get(municipality.code) ?? 0) + 1,
                    );
                }
            }
        }

        const bestCode = this.pickTopCode(votes);
        return bestCode !== null
            ? (MUNICIPALITY_BY_CODE.get(bestCode) ?? null)
            : null;
    }

    private findClosure(
        entry: OutageEntry,
        restorations: readonly ClassifiedPost[],
    ): ClassifiedPost | null {
        const directMatches = restorations
            .filter(
                (candidate) =>
                    candidate.post.id !== entry.source.post.id &&
                    candidate.publishDate > entry.source.publishDate &&
                    candidate.linkedPostIds.includes(entry.source.post.id),
            )
            .sort((a, b) => a.publishDate.getTime() - b.publishDate.getTime());

        if (directMatches[0] !== undefined) {
            return directMatches[0];
        }

        if (entry.target.municipalityCode === null) return null;

        const fallbackMatches = restorations
            .filter((candidate) => {
                if (
                    candidate.post.id === entry.source.post.id ||
                    candidate.linkedPostIds.length > 0 ||
                    candidate.publishDate <= entry.source.publishDate ||
                    candidate.publishDate.getTime() -
                        entry.source.publishDate.getTime() >
                        OUTAGE_TTL_MS
                ) {
                    return false;
                }

                const munRestored = candidate.restoredAreas.filter(
                    (area) =>
                        area.municipalityCode === entry.target.municipalityCode,
                );
                if (munRestored.length === 0) return false;

                const restoredSpecific = munRestored
                    .filter((area) => !area.isMunicipality)
                    .map((area) => area.name.toLowerCase());

                if (
                    entry.target.neighborhoods.length > 0 &&
                    restoredSpecific.length > 0
                ) {
                    return entry.target.neighborhoods.some((nb) =>
                        restoredSpecific.includes(nb.toLowerCase()),
                    );
                }

                return true;
            })
            .sort((a, b) => a.publishDate.getTime() - b.publishDate.getTime());

        return fallbackMatches[0] ?? null;
    }

    private parseScheduledStart(bodyText: string): Date | null {
        const timeFirst = bodyText.match(SCHEDULED_TIME_FIRST_RE);
        if (timeFirst) {
            const iso = formatIsoDay(
                timeFirst[5] ?? '',
                timeFirst[4] ?? '',
                timeFirst[3] ?? '',
            );
            return (
                buildLocalWindow(
                    iso,
                    Number(timeFirst[1]),
                    Number(timeFirst[2] ?? 0),
                    Number(timeFirst[1]),
                    Number(timeFirst[2] ?? 0),
                )?.startsAt ?? null
            );
        }

        const dateFirst = bodyText.match(SCHEDULED_DATE_FIRST_RE);
        if (dateFirst) {
            const iso = formatIsoDay(
                dateFirst[3] ?? '',
                dateFirst[2] ?? '',
                dateFirst[1] ?? '',
            );
            return (
                buildLocalWindow(
                    iso,
                    Number(dateFirst[4]),
                    Number(dateFirst[5] ?? 0),
                    Number(dateFirst[4]),
                    Number(dateFirst[5] ?? 0),
                )?.startsAt ?? null
            );
        }

        return null;
    }

    private resolveStatus(
        now: Date,
        startsAt: Date,
        closureDate: Date | null,
    ): EsmHeatingReportInsert['status'] {
        if (closureDate !== null) {
            return 'ended';
        }
        if (now.getTime() - startsAt.getTime() > OUTAGE_TTL_MS) {
            return 'ended';
        }
        return deriveLifecycleStatus(now, startsAt, null);
    }

    private buildExternalId(postId: number, subLocation?: string): string {
        return hashExternalId(
            postId,
            ...(subLocation === undefined ? [] : [subLocation]),
        );
    }

    private formatTitle(location: string): string {
        return `Прекин на топлинска енергија: ${location}`;
    }

    private formatDescription(
        item: ClassifiedPost,
        target: EmittedTarget,
    ): string {
        const base = item.proseText.trim() || item.title.trim();
        const detail =
            target.streetDetail !== null
                ? target.streetDetail
                : target.missedStreets.length > 0
                  ? formatMacedonianList(target.missedStreets)
                  : item.streets.length > 0
                    ? formatMacedonianList(item.streets)
                    : null;

        if (detail !== null && /:\s*/.test(base)) {
            return ensurePeriod(
                base.replace(/:(\s|$)/, `: ${detail}.$1`).replace(/\.\./g, '.'),
            );
        }

        return ensurePeriod(base);
    }
}
