export function capitalizeFirst(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

export function toTitleCase(
    text: string,
    options?: { uppercaseShortWords?: boolean },
): string {
    const uppercaseShort = options?.uppercaseShortWords === true;

    return text
        .toLowerCase()
        .replace(/\p{L}+/gu, (word) =>
            uppercaseShort && word.length <= 2
                ? word.toUpperCase()
                : word.charAt(0).toUpperCase() + word.slice(1),
        );
}

export function ensurePeriod(text: string): string {
    const stripped = text.trim().replace(/\.+$/, '').trim();
    return `${stripped}.`;
}

const SENTENCE_SPLIT_RE =
    /(?<=[.!?])(?<!(?<!\p{L})(?:ул|с|бр|г|год|св|т\.н)[.!?])\s+/iu;

export function splitSentences(text: string): string[] {
    return text
        .split(SENTENCE_SPLIT_RE)
        .map((sentence) => sentence.trim())
        .filter(Boolean);
}

export function formatSummarySentences(sentences: readonly string[]): string {
    const [first = '', second] = sentences;
    const selected =
        second !== undefined &&
        `${first} ${second}`.length > 280 &&
        first.length >= 40
            ? [first]
            : sentences.slice(0, 2);

    return ensurePeriod(selected.join(' '));
}

export function scanCapitalizedList(
    tail: string,
    options?: { stopWords?: ReadonlySet<string> },
): string[] {
    const stopWords = options?.stopWords;
    const words = tail.split(/\s+/u);
    const items: string[] = [];
    let current: string[] = [];

    for (let i = 0; i < words.length; i++) {
        const word = words[i] ?? '';
        const trimmed = word.replace(/[.,;:]+$/u, '');
        if (trimmed === '') break;
        if (stopWords?.has(trimmed) === true) break;

        if (trimmed === 'и' || trimmed === 'И') {
            const next = (words[i + 1] ?? '').replace(/[.,;:]+$/u, '');
            if (/^\p{Lu}\p{L}+/u.test(next) && !stopWords?.has(next)) {
                current.push('и');
                continue;
            }
            break;
        }

        if (!/^\p{Lu}\p{L}+/u.test(trimmed)) break;

        current.push(trimmed);
        if (trimmed !== word) {
            items.push(current.join(' '));
            current = [];
        }
    }

    if (current.length > 0) items.push(current.join(' '));
    return items.map((item) => capitalizeFirst(item));
}

export function formatMacedonianList(items: readonly string[]): string | null {
    if (items.length === 0) return null;

    const last = items.at(-1);
    if (last === undefined) return null;

    const head = items.slice(0, -1).join(', ');
    const joiner = /\sи\s/u.test(last) ? ', ' : ' и ';
    return `${head ? `${head}${joiner}` : ''}${last}`;
}

export function dropLeadingHeader(raw: string): string {
    const blocks = raw.split(/<\/p\s*>|<br\s*\/?>/gi);
    const texts = blocks.map((block) => decodeHtmlText(block));
    const first = texts.findIndex((text) => text.length > 0);
    if (first === -1) return raw;

    let start = first;
    while (
        start < texts.length &&
        !/[.!?]/u.test(texts[start] ?? '') &&
        texts.slice(start + 1).some((text) => text.length > 0)
    ) {
        const next = texts.findIndex(
            (text, index) => index > start && text.length > 0,
        );
        if (next === -1) return raw;
        start = next;
    }
    return start === first ? raw : blocks.slice(start).join(' ');
}

export function formatDecimalComma(value: number, decimals: number): string {
    return value.toFixed(decimals).replace('.', ',');
}

export function formatPercentComma(value: number): string {
    return `${Number.isInteger(value) ? value : formatDecimalComma(value, 1)}%`;
}

export function decodeHtmlText(raw: string): string {
    return raw
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#8211;|&ndash;/gi, '–')
        .replace(/&#8212;|&mdash;/gi, '—')
        .replace(/&nbsp;|&#160;/gi, ' ')
        .replace(/&amp;|&#038;/gi, '&')
        .replace(/&quot;|&#8220;|&#8221;|&ldquo;|&rdquo;|&#8222;/gi, '"')
        .replace(/&#8216;|&#8217;|&lsquo;|&rsquo;/gi, "'")
        .replace(/&hellip;|&#8230;/gi, '...')
        .replace(/&lt;|&#60;/gi, '<')
        .replace(/&gt;|&#62;/gi, '>')
        .replace(/\(\s+/g, '(')
        .replace(/\s+\)/g, ')')
        .replace(/\s+,/g, ',')
        .replace(/,(?!\s|\d)/g, ', ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function normalizePlaceName(text: string): string {
    return text
        .normalize('NFD')
        .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
        .normalize('NFC')
        .toUpperCase()
        .replace(/CH/g, 'C')
        .replace(/SH/g, 'S')
        .replace(/TS/g, 'C')
        .replace(/ZH/g, 'Z')
        .replace(/GJ/g, 'G')
        .replace(/KJ/g, 'K')
        .replace(/LJ/g, 'L')
        .replace(/NJ/g, 'N')
        .replace(/DZ/g, 'D')
        .replace(/\s*-\s*/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
}

const SHARED_NOUN_DIRECTIONAL_RE =
    /^(Долно|Горно|Старо|Ново|Мало|Големо)\s+и\s+(Долно|Горно|Старо|Ново|Мало|Големо)\s+(.+)$/iu;

export function expandPlaceList(items: readonly string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    const push = (part: string): void => {
        const key = part.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        result.push(part);
    };

    for (const item of items) {
        for (const rawPart of item.split(',')) {
            const trimmed = rawPart.trim();
            if (!trimmed) continue;
            const directional = trimmed.match(SHARED_NOUN_DIRECTIONAL_RE);
            if (directional) {
                const first = directional[1] ?? '';
                const second = directional[2] ?? '';
                const noun = directional[3] ?? '';
                push(`${first} ${noun}`);
                push(`${second} ${noun}`);
            } else {
                for (const part of trimmed.split(/\s+и\s+/iu)) {
                    const clean = part.trim();
                    if (clean) push(clean);
                }
            }
        }
    }
    return result;
}
