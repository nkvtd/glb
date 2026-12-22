import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PlaceResolver } from '../src/modules/scraping/place-resolver.js';
import { createPlaceResolverDb, type PlaceResolverRow } from './util/fakes.js';

const rows: PlaceResolverRow[] = [
    // Skipped rows: missing municipality, NaN lng, infinite lat.
    {
        osmId: 'skip-no-muni',
        kind: 'settlement',
        name: 'Без Општина',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: null,
        lng: 21.43,
        lat: 42.0,
    },
    {
        osmId: 'skip-nan-lng',
        kind: 'settlement',
        name: 'Лош Лнг',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: Number.NaN,
        lat: 42.13,
    },
    {
        osmId: 'skip-inf-lat',
        kind: 'settlement',
        name: 'Лош Лат',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.71,
        lat: Number.POSITIVE_INFINITY,
    },
    // Аеродром (MK0080901)
    {
        osmId: 'place-centar-aerodrom',
        kind: 'settlement',
        name: 'Центар',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0080901',
        lng: 21.46,
        lat: 41.99,
    },
    {
        osmId: 'street-jane-sandanski',
        kind: 'street',
        name: 'бул. Јане Сандански',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0080901',
        lng: 21.46,
        lat: 41.98,
    },
    {
        osmId: 'street-treta-makedonska-brigada',
        kind: 'street',
        name: 'Трета Македонска Бригада',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0080901',
        lng: 21.48,
        lat: 41.99,
    },
    {
        osmId: 'nbhd-jane-sandanski',
        kind: 'neighborhood',
        name: 'Јане Сандански',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0080901',
        lng: 21.47,
        lat: 41.98,
    },
    // Куманово (MK0070300)
    {
        osmId: 'place-centar-kumanovo',
        kind: 'settlement',
        name: 'Центар',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.71,
        lat: 42.13,
    },
    {
        osmId: 'street-114',
        kind: 'street',
        name: 'ул. 114',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.72,
        lat: 42.14,
    },
    {
        osmId: 'nbhd-karposh-kumanovo',
        kind: 'neighborhood',
        name: 'Карпош',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.73,
        lat: 42.14,
    },
    {
        osmId: 'street-partizanska',
        kind: 'street',
        name: 'Партизанска',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.74,
        lat: 42.13,
    },
    {
        osmId: 'nbhd-vera-kotorka',
        kind: 'neighborhood',
        name: 'Вера Которка',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.75,
        lat: 42.12,
    },
    {
        osmId: 'place-tromegja',
        kind: 'settlement',
        name: 'н.м . Тромеѓа',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.69,
        lat: 42.15,
    },
    {
        osmId: 'place-palestina',
        kind: 'settlement',
        name: 'Палестина',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.7,
        lat: 42.13,
    },
    {
        osmId: 'street-40',
        kind: 'street',
        name: 'ул. 40',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.71,
        lat: 42.14,
    },
    {
        osmId: 'street-mosa-pijade',
        kind: 'street',
        name: 'Моша Пијаде',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.72,
        lat: 42.13,
    },
    {
        osmId: 'street-prof-mijalkovikj',
        kind: 'street',
        name: 'Проф. Мијалковиќ',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.76,
        lat: 42.13,
    },
    {
        osmId: 'street-treta-makedonska-udarna-brigada',
        kind: 'street',
        name: 'Трета Македонска Ударна Бригада',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0070300',
        lng: 21.77,
        lat: 42.13,
    },
    // Карпош (MK0080907)
    {
        osmId: 'place-vodno',
        kind: 'settlement',
        name: 'Водно',
        nameMk: null,
        nameEn: 'Vodno',
        altNames: [],
        municipalityCode: 'MK0080907',
        lng: 21.39,
        lat: 41.97,
    },
    {
        osmId: 'place-stara-skopska-carshija',
        kind: 'settlement',
        name: 'Стара Скопска Чаршија',
        nameMk: null,
        nameEn: null,
        altNames: ['Стара Чаршија'],
        municipalityCode: 'MK0080907',
        lng: 21.43,
        lat: 42.0,
    },
    {
        osmId: 'nbhd-karposh-2',
        kind: 'neighborhood',
        name: 'Карпош 2',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0080907',
        lng: 21.4,
        lat: 42.0,
    },
    {
        osmId: 'nbhd-karposh',
        kind: 'neighborhood',
        name: 'Карпош',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0080907',
        lng: 21.4,
        lat: 42.01,
    },
    {
        osmId: 'place-vlae-2',
        kind: 'settlement',
        name: 'Влае 2',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0080907',
        lng: 21.4,
        lat: 42.02,
    },
    // Кисела Вода (MK0080905)
    {
        osmId: 'nbhd-naselba-drachevo',
        kind: 'neighborhood',
        name: 'Населба Драчево',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0080905',
        lng: 21.5,
        lat: 41.96,
    },
    // Велес (MK0130300)
    {
        osmId: 'street-kiril-i-metodij',
        kind: 'street',
        name: 'ул. Св. Кирил и Методиј',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0130300',
        lng: 21.78,
        lat: 41.72,
    },
    // Охрид (MK0060300)
    {
        osmId: 'place-ohrid',
        kind: 'settlement',
        name: 'Охрид',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0060300',
        lng: 20.8,
        lat: 41.12,
    },
    {
        osmId: 'street-klenoec',
        kind: 'street',
        name: 'Кленоец',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0060300',
        lng: 20.81,
        lat: 41.12,
    },
    {
        osmId: 'street-joakim-osogovski',
        kind: 'street',
        name: 'ул. Св. Јоаким Осоговски',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0060300',
        lng: 20.82,
        lat: 41.12,
    },
    // Прилеп (MK0110300)
    {
        osmId: 'place-prilep',
        kind: 'settlement',
        name: 'Прилеп',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0110300',
        lng: 21.55,
        lat: 41.35,
    },
    {
        osmId: 'street-kej-9-septemvri',
        kind: 'street',
        name: 'Кеј 9-ти Септември',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0110300',
        lng: 21.55,
        lat: 41.34,
    },
    {
        osmId: 'street-jordan-grabuloski',
        kind: 'street',
        name: 'Јордан Грабулоски',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0110300',
        lng: 21.56,
        lat: 41.34,
    },
    {
        osmId: 'street-lazo-filipovski',
        kind: 'street',
        name: 'Лазо Филиповски',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0110300',
        lng: 21.57,
        lat: 41.34,
    },
    {
        osmId: 'street-slavko-nedikj',
        kind: 'street',
        name: 'Славко Недиќ',
        nameMk: null,
        nameEn: null,
        altNames: ['Славко Недик'],
        municipalityCode: 'MK0110300',
        lng: 21.58,
        lat: 41.34,
    },
    {
        osmId: 'street-ruda',
        kind: 'street',
        name: 'Руда',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0110300',
        lng: 21.59,
        lat: 41.34,
    },
    {
        osmId: 'street-stefan-lazarova',
        kind: 'street',
        name: 'Стефан Лазарова',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0110300',
        lng: 21.6,
        lat: 41.34,
    },
    {
        osmId: 'street-stefan-lazarovi',
        kind: 'street',
        name: 'Стефан Лазарови',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0110300',
        lng: 21.61,
        lat: 41.34,
    },
    {
        osmId: 'street-12',
        kind: 'street',
        name: 'ул. 12',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0110300',
        lng: 21.62,
        lat: 41.34,
    },
    // Дебрца (MK0060403)
    {
        osmId: 'place-podmolje',
        kind: 'settlement',
        name: 'Подмоље',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0060403',
        lng: 20.83,
        lat: 41.3,
    },
    // Илинден (MK0081100)
    {
        osmId: 'place-miladinovci',
        kind: 'settlement',
        name: 'Миладиновци',
        nameMk: null,
        nameEn: null,
        altNames: [],
        municipalityCode: 'MK0081100',
        lng: 21.63,
        lat: 41.99,
    },
];

describe('PlaceResolver', () => {
    it('loads the index once and skips rows with missing municipality or non-finite coordinates', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();
        await resolver.init();

        assert.equal(mock.selectCount, 1);
        assert.equal(
            resolver.resolve('MK0070300', 'Без Општина, Куманово'),
            null,
        );
        assert.equal(resolver.resolve('MK0070300', 'Лош Лнг, Куманово'), null);
        assert.equal(resolver.resolve('MK0070300', 'Лош Лат, Куманово'), null);
    });

    it('resolves exact Cyrillic, Latin nameEn, altNames, and scopes by municipality bucket', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0080907', 'Водно, Карпош')?.osmId,
            'place-vodno',
        );
        assert.equal(
            resolver.resolve('MK0080907', 'Vodno, Карпош')?.osmId,
            'place-vodno',
        );
        assert.equal(
            resolver.resolve('MK0080907', 'Стара Чаршија, Карпош')?.osmId,
            'place-stara-skopska-carshija',
        );
        assert.equal(
            resolver.resolve('MK0080901', 'Центар, Аеродром')?.osmId,
            'place-centar-aerodrom',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'Центар, Куманово')?.osmId,
            'place-centar-kumanovo',
        );
    });

    it('twin-registers prefixed neighborhood names so both prefixed and bare labels resolve', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0080905', 'Драчево, Кисела Вода')?.osmId,
            'nbhd-naselba-drachevo',
        );
        assert.equal(
            resolver.resolve('MK0080905', 'нас. Драчево, Кисела Вода')?.osmId,
            'nbhd-naselba-drachevo',
        );
    });

    it('prefers the hinted street over a same-named neighborhood', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0080901', 'бул. Јане Сандански, Аеродром')
                ?.osmId,
            'street-jane-sandanski',
        );
    });

    it('strips explicit house numbers before matching a prefixed street', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve(
                'MK0070300',
                'ул. 114 бр. 6, нас. Карпош, Куманово',
            )?.osmId,
            'street-114',
        );
    });

    it('falls through to a later specific segment when the street misses', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve(
                'MK0070300',
                'ул. Непостоечка бр. 9, нас. Карпош, Куманово',
            )?.osmId,
            'nbhd-karposh-kumanovo',
        );
    });

    it('falls back to a street by stripping a trailing bare house number', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0070300', 'Партизанска 15, Карпош')?.osmId,
            'street-partizanska',
        );
    });

    it('strips repeated street prefixes in the bare house number fallback', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0070300', 'ул. ул. Партизанска 15, Куманово')
                ?.osmId,
            'street-partizanska',
        );
    });

    it('resolves settlement labels with spaced dots and their prefix-stripped twins', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0070300', 'н.м . Тромеѓа, Куманово')?.osmId,
            'place-tromegja',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'Тромеѓа, Куманово')?.osmId,
            'place-tromegja',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'м.в . Палестина, Куманово')?.osmId,
            'place-palestina',
        );
    });

    it('strips repeated street prefixes before matching', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0070300', 'ул. ул. Моша Пијаде, Куманово')
                ?.osmId,
            'street-mosa-pijade',
        );
    });

    it('splits inline secondary prefixes and tries each half in order', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve(
                'MK0070300',
                'нас. Долно Којнаре м.в. Палестина, Куманово',
            )?.osmId,
            'place-palestina',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'ул. 40 нас. Карпош, Куманово')
                ?.osmId,
            'street-40',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'ул. 41 нас. Карпош, Куманово')
                ?.osmId,
            'nbhd-karposh-kumanovo',
        );
    });

    it('strips Cyrillic-letter-suffixed bare house numbers', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0070300', 'Партизанска 4а, Куманово')?.osmId,
            'street-partizanska',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'Партизанска 4ќ, Куманово')?.osmId,
            'street-partizanska',
        );
    });

    it('resolves numbered neighborhoods exactly and never matches a plain neighborhood via the bare-number fallback', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0080907', 'Карпош 2, Карпош')?.osmId,
            'nbhd-karposh-2',
        );
        assert.equal(resolver.resolve('MK0080907', 'Карпош 99, Карпош'), null);
        assert.equal(
            resolver.resolve('MK0080907', 'Влае 2, Карпош')?.osmId,
            'place-vlae-2',
        );
    });

    it('strips parenthetical annotations before matching', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve(
                'MK0070300',
                'нас. Вера Которка (индустриска зона), Куманово',
            )?.osmId,
            'nbhd-vera-kotorka',
        );
    });

    it('allows street names containing и in a single specific segment', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0130300', 'ул. Св. Кирил и Методиј, Велес')
                ?.osmId,
            'street-kiril-i-metodij',
        );
    });

    it('returns null for municipality-wide single-segment labels', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(resolver.resolve('MK0060300', 'Охрид'), null);
        assert.equal(resolver.resolve('MK0110300', 'Прилеп'), null);
    });

    it('does not fall back to the trailing municipality segment', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0060300', 'Елшани и Велестово, Охрид'),
            null,
        );
        assert.equal(
            resolver.resolve('MK0060300', 'Непостоечко Село, Охрид'),
            null,
        );
    });

    it('rejects multi-village comma lists joined with и', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve(
                'MK0060403',
                'Подмоље, Оровник, Горенци, Требеништа и Волино, Дебрца',
            ),
            null,
        );
        assert.equal(
            resolver.resolve(
                'MK0081100',
                'Миладиновци, Бујковци, Текија и Дељадровци, Илинден',
            ),
            null,
        );
    });

    it('returns null for empty arguments or an unknown municipality code', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(resolver.resolve(null, 'Водно, Карпош'), null);
        assert.equal(resolver.resolve('MK0080907', null), null);
        assert.equal(resolver.resolve('UNKNOWN', 'Водно, Карпош'), null);
    });

    it('folds Latin homoglyphs inside Cyrillic labels while leaving pure Latin untouched', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        // Latin 'e' inside the Cyrillic street name.
        assert.equal(
            resolver.resolve('MK0060300', 'улица „Клено\u0065ц“, Охрид')?.osmId,
            'street-klenoec',
        );
        assert.equal(
            resolver.resolve('MK0080907', 'Vodno, Карпош')?.osmId,
            'place-vodno',
        );
    });

    it('strips an unclosed parenthetical split across comma segments', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0070300', 'ул. Моша Пијаде (потег, Куманово')
                ?.osmId,
            'street-mosa-pijade',
        );
    });

    it('folds ordinal suffixes and spelled-out ordinals symmetrically', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve(
                'MK0080901',
                'булевар 3-та Македонска Бригада, Аеродром',
            )?.osmId,
            'street-treta-makedonska-brigada',
        );
        assert.equal(
            resolver.resolve('MK0110300', 'Кеј 9ти Септември, Прилеп')?.osmId,
            'street-kej-9-septemvri',
        );
    });

    it('registers and retries honorific-stripped keys', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0060300', 'ул. Јоаким Осоговски, Охрид')?.osmId,
            'street-joakim-osogovski',
        );
        assert.equal(
            resolver.resolve('MK0060300', 'ул. Св. Јоаким Осоговски, Охрид')
                ?.osmId,
            'street-joakim-osogovski',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'ул. Проф. Мијалковиќ, Куманово')
                ?.osmId,
            'street-prof-mijalkovikj',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'ул. Професор Мијалковиќ, Куманово')
                ?.osmId,
            'street-prof-mijalkovikj',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'ул. Мијалковиќ, Куманово')?.osmId,
            'street-prof-mijalkovikj',
        );
    });

    it('resolves municipality-scoped place aliases', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0070300', 'бул. 3 МУБ бр. 156, Куманово')
                ?.osmId,
            'street-treta-makedonska-udarna-brigada',
        );
        assert.equal(
            resolver.resolve('MK0070300', 'бул. МУБ, Куманово')?.osmId,
            'street-treta-makedonska-udarna-brigada',
        );
    });

    it('falls back to a unique bounded-Levenshtein match', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(
            resolver.resolve('MK0110300', 'ул. Славк Недиќ, Прилеп')?.osmId,
            'street-slavko-nedikj',
        );
        assert.equal(
            resolver.resolve('MK0110300', 'ул. Јордан Јрабулоски, Прилеп')
                ?.osmId,
            'street-jordan-grabuloski',
        );
        assert.equal(
            resolver.resolve('MK0110300', 'ул. Лазо Филипоски, Прилеп')?.osmId,
            'street-lazo-filipovski',
        );
    });

    it('guards the Levenshtein fallback by key length, letters, and osmId uniqueness', async () => {
        const mock = createPlaceResolverDb(rows);
        const resolver = new PlaceResolver(mock.db);
        await resolver.init();

        assert.equal(resolver.resolve('MK0110300', 'ул. Руди, Прилеп'), null);
        assert.equal(resolver.resolve('MK0110300', 'ул. 11, Прилеп'), null);
        assert.equal(
            resolver.resolve('MK0110300', 'ул. Стефан Лазаров, Прилеп'),
            null,
        );
        assert.equal(
            resolver.resolve('MK0110300', 'ул. Славко Недич, Прилеп')?.osmId,
            'street-slavko-nedikj',
        );
    });
});
