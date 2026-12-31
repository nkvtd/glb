import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { vodovodSkopjeResponseSchema } from '../src/core/validation/vodovod-skopje.js';
import { EsmHeatingStrategy } from '../src/modules/scraping/strategies/esm-heating.strategy.js';
import { EvnStrategy } from '../src/modules/scraping/strategies/evn.strategy.js';
import { MeteoalarmStrategy } from '../src/modules/scraping/strategies/meteoalarm.strategy.js';
import { OpstinaDebrcaStrategy } from '../src/modules/scraping/strategies/opstina-debrca.strategy.js';
import { OpstinaDelcevoStrategy } from '../src/modules/scraping/strategies/opstina-delcevo.strategy.js';
import { OpstinaGevgelijaStrategy } from '../src/modules/scraping/strategies/opstina-gevgelija.strategy.js';
import { OpstinaIlindenStrategy } from '../src/modules/scraping/strategies/opstina-ilinden.strategy.js';
import { OpstinaKrivogastaniStrategy } from '../src/modules/scraping/strategies/opstina-krivogastani.strategy.js';
import { OpstinaOhridStrategy } from '../src/modules/scraping/strategies/opstina-ohrid.strategy.js';
import { OpstinaStrumicaStrategy } from '../src/modules/scraping/strategies/opstina-strumica.strategy.js';
import { OpstinaVelesStrategy } from '../src/modules/scraping/strategies/opstina-veles.strategy.js';
import { hashExternalId } from '../src/modules/scraping/strategies/util/hash.js';
import { VodovodKumanovoStrategy } from '../src/modules/scraping/strategies/vodovod-kumanovo.strategy.js';
import { VodovodPrilepStrategy } from '../src/modules/scraping/strategies/vodovod-prilep.strategy.js';
import { VodovodSkopjeStrategy } from '../src/modules/scraping/strategies/vodovod-skopje.strategy.js';
import { at, present } from './util/assertions.js';
import { localCalendarDate, withFrozenClock } from './util/clock.js';
import {
    createFakeMunicipalityResolver,
    createFakePlaceResolver,
    createStandardFakeMunicipalityResolver,
} from './util/fakes.js';
import { jsonResponse, textResponse, withFetch } from './util/fetch-mock.js';
import {
    alert,
    debrcaPost,
    delcevoRestoredPost,
    delcevoRoadPost,
    delcevoWaterPost,
    esmHeatingMultiMunicipalityPost,
    esmHeatingPartialPost,
    esmHeatingPost,
    esmHeatingRestorationPost,
    esmHeatingScheduledPost,
    esmHeatingScheduledRestorationPost,
    gevgelijaPost,
    ilindenPost,
    krivogastaniPost,
    krivogastaniPowerPost,
    kumanovoPost,
    ohridPost,
    prilepPost,
    strumicaAllClearPost,
    strumicaPost,
    velesPost,
} from './util/fixtures.js';

const resolver = createStandardFakeMunicipalityResolver();

// Wall-clock-dependent strategies are frozen at a fixed mid-day instant so
// "today" in Europe/Skopje never drifts across a midnight boundary mid-test.
const frozenNow = new Date('2026-11-18T12:00:00.000Z');

function makeVodovodFeature(
    attributes: Record<string, unknown> = {},
    geometry: { x: number; y: number } | null = null,
) {
    return at(
        vodovodSkopjeResponseSchema.parse({
            features: [
                {
                    attributes: {
                        idINT: 10,
                        Opstina: 'КАРПОШ',
                        Ulica: 'Партизанска',
                        vidDefektName: 'Дефект на мрежа',
                        status: 0,
                        acceptanceDate: Date.now() - 60_000,
                        ...attributes,
                    },
                    geometry,
                },
            ],
        }).features,
        0,
    );
}

describe('EvnStrategy', () => {
    const strategy = new EvnStrategy(
        'http://evn.test',
        '*/30 * * * *',
        resolver,
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () =>
                    jsonResponse([
                        {
                            prekinID: '1',
                            kecId: 1,
                            tipPrekin: 'Test',
                            nasMesto: 'A',
                            adresa: 'B',
                            pocetok: '2026-10-25T00:00:00Z',
                            kraj: '2026-10-25T01:00:00Z',
                            napNivo: 'НН',
                        },
                    ]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK upstream responses', async () => {
            await withFetch(
                async () => textResponse('upstream down', 503),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 503: upstream down/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('formats locations, prose descriptions, externalId hash, and statuses', async () => {
            await withFrozenClock(frozenNow, async () => {
                const now = Date.now();
                const raw = [
                    {
                        prekinID: '100',
                        kecId: 1,
                        tipPrekin: 'Планирани прекини',
                        nasMesto: 'АЕРОДРОМ-СКОПЈЕ-ЈАНЕ САНДАНСКИ (123)',
                        adresa: 'бул. Јане Сандански,ул. Островска.',
                        pocetok: new Date(now - 3600_000),
                        kraj: new Date(now + 3600_000),
                        napNivo: 'НН',
                    },
                    {
                        prekinID: '101',
                        kecId: 2,
                        tipPrekin: 'Планирани прекини',
                        nasMesto: 'МАВРОВО-РОСТУШЕ',
                        adresa: 'Корисниците во с. Ростуше ќе останат без напојување',
                        pocetok: new Date(now + 3600_000),
                        kraj: new Date(now + 7200_000),
                        napNivo: 'СН',
                    },
                ];

                const parsed = await strategy.parse(raw);
                assert.equal(parsed.length, 2);

                const first = at(parsed, 0);
                assert.equal(first.externalId.length, 32);
                assert.equal(first.locationLabel, 'Јане Сандански, Аеродром');
                assert.equal(first.municipalityCode, 'MK0080901');
                assert.equal(first.status, 'ongoing');
                assert.equal(
                    first.description,
                    'Без електрична енергија ќе останат корисниците во: бул. Јане Сандански, ул. Островска.',
                );

                const second = at(parsed, 1);
                assert.equal(
                    second.locationLabel,
                    'Ростуше, Маврово и Ростуша',
                );
                assert.equal(second.municipalityCode, 'MK0060401');
                assert.equal(second.status, 'scheduled');
                assert.equal(
                    second.description,
                    'Корисниците во с. Ростуше ќе останат без напојување.',
                );

                const stable = await strategy.parse(raw);
                assert.equal(at(stable, 0).externalId, first.externalId);
                const changed = await strategy.parse([
                    { ...at(raw, 0), kraj: new Date(now + 2 * 3600_000) },
                ]);
                assert.notEqual(at(changed, 0).externalId, first.externalId);
            });
        });

        it('handles malformed date ranges, ended items, simple locations and place fallback', async () => {
            await withFrozenClock(frozenNow, async () => {
                const now = Date.now();
                const placeFallbackCalls: string[] = [];
                const fallbackStrategy = new EvnStrategy(
                    'http://evn.test',
                    '*/30 * * * *',
                    createFakeMunicipalityResolver({
                        text: (text) => {
                            placeFallbackCalls.push(text ?? '');
                            return text === 'НЕПОЗНАТО-СКОПЈЕ'
                                ? {
                                      code: 'MK0080901',
                                      nameMk: 'Аеродром',
                                      nameEn: 'Aerodrom',
                                      regionCode: 'MK008',
                                  }
                                : null;
                        },
                    }),
                    createFakePlaceResolver(),
                );
                const parsed = await fallbackStrategy.parse([
                    {
                        prekinID: '200',
                        kecId: 1,
                        tipPrekin: 'Test',
                        nasMesto: 'БИТОЛА',
                        adresa: 'ул. Тест',
                        pocetok: new Date(now - 3_600_000),
                        kraj: new Date(now - 1_800_000),
                        napNivo: 'НН',
                    },
                    {
                        prekinID: '201',
                        kecId: 1,
                        tipPrekin: 'Test',
                        nasMesto: 'ВЕЛЕС-ВЕЛЕС',
                        adresa: 'ул. Тест',
                        pocetok: new Date(now - 1_000),
                        kraj: new Date(now - 2_000),
                        napNivo: 'НН',
                    },
                    {
                        prekinID: '202',
                        kecId: 1,
                        tipPrekin: 'Test',
                        nasMesto: 'НЕПОЗНАТО-СКОПЈЕ',
                        adresa: 'ул. Тест',
                        pocetok: new Date(now - 1_000),
                        kraj: new Date(now + 1_000),
                        napNivo: 'НН',
                    },
                ]);
                assert.equal(at(parsed, 0).locationLabel, 'ул. Тест, Битола');
                assert.equal(at(parsed, 0).status, 'ended');
                assert.equal(at(parsed, 1).locationLabel, 'ул. Тест, Велес');
                assert.equal(at(parsed, 1).endsAt, null);
                assert.equal(at(parsed, 1).status, 'ongoing');
                assert.equal(at(parsed, 2).municipalityCode, 'MK0080901');
                assert.equal(
                    placeFallbackCalls.at(-1),
                    'НЕПОЗНАТО-СКОПЈЕ',
                    'uses the raw place after the formatted location misses',
                );
            });
        });
    });

    describe('parse() address extraction', () => {
        const makeItem = (nasMesto: string, adresa: string) => ({
            prekinID: '300',
            kecId: 3,
            tipPrekin: 'Планирани прекини',
            nasMesto,
            adresa,
            pocetok: new Date('2026-11-18T10:00:00.000Z'),
            kraj: new Date('2026-11-18T12:00:00.000Z'),
            napNivo: 'НН',
        });
        const parseAddress = (
            nasMesto: string,
            adresa: string,
            placeResolver = createFakePlaceResolver(),
        ) =>
            new EvnStrategy(
                'http://evn.test',
                '*/30 * * * *',
                resolver,
                placeResolver,
            ).parse([makeItem(nasMesto, adresa)]);

        it('fans out multiple streets into one row per place with distinct externalIds', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'ЦЕНТАР-СКОПЈЕ-ЦЕНТАР',
                    'БЕЗ НАПОЈУВАЊЕ ЌЕ БИДАТ КОРИСНИЦИТЕ НА УЛ. АТАНАС КАРАТОШО И НА УЛ. ЉУБО ЗДРАВКОВСКИ-ОРЛОВ.',
                );
                assert.equal(parsed.length, 2);
                const first = at(parsed, 0);
                const second = at(parsed, 1);
                assert.equal(
                    first.locationLabel,
                    'ул. Атанас Каратошо, Центар',
                );
                assert.equal(
                    second.locationLabel,
                    'ул. Љубо Здравковски-Орлов, Центар',
                );
                assert.equal(first.externalId.length, 32);
                assert.equal(second.externalId.length, 32);
                assert.notEqual(first.externalId, second.externalId);
            });
        });

        it('fans out multiple villages and strips the village prefix', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'БРВЕНИЦА',
                    'С.РАДИОВЦЕ, С.ЖЕРОВЈАНЕ',
                );
                assert.equal(parsed.length, 2);
                assert.equal(at(parsed, 0).locationLabel, 'Радиовце, Брвеница');
                assert.equal(
                    at(parsed, 1).locationLabel,
                    'Жеровјане, Брвеница',
                );
                assert.notEqual(
                    at(parsed, 0).externalId,
                    at(parsed, 1).externalId,
                );
            });
        });

        it('keeps numbered streets while stripping bare and dotted house numbers', async () => {
            await withFrozenClock(frozenNow, async () => {
                const numbered = await parseAddress('ТЕТОВО', 'ДЕЛ ОД УЛ.146');
                assert.equal(numbered.length, 1);
                assert.equal(at(numbered, 0).locationLabel, 'ул. 146, Тетово');

                const boulevard = await parseAddress(
                    'АЕРОДРОМ-СКОПЈЕ-АЕРОДРОМ',
                    'БУЛЕВАР 3-ТА МАКЕДОНСКА БРИГАДА 47',
                );
                assert.equal(boulevard.length, 1);
                assert.equal(
                    at(boulevard, 0).locationLabel,
                    'булевар 3-та Македонска Бригада, Аеродром',
                );
            });
        });

        it('drops qualifiers, parentheticals and explicit house numbers', async () => {
            await withFrozenClock(frozenNow, async () => {
                const qualifier = await parseAddress(
                    'КИЧЕВО',
                    'УЛ.ХРИСТО ТАТАРЧЕВ СО ПОДУЛИЦИ 1,3,5',
                );
                assert.equal(qualifier.length, 1);
                assert.equal(
                    at(qualifier, 0).locationLabel,
                    'ул. Христо Татарчев, Кичево',
                );

                const parenthetical = await parseAddress(
                    'КИЧЕВО',
                    'УЛ.ОРЦЕ НИКОЛОВ БР.135 (САМО ЗГРАДАТА)',
                );
                assert.equal(parenthetical.length, 1);
                assert.equal(
                    at(parenthetical, 0).locationLabel,
                    'ул. Орце Николов, Кичево',
                );

                const parentheticalWithoutHouseNumber = await parseAddress(
                    'КИЧЕВО',
                    'УЛ. ОРЦЕ НИКОЛОВ 12 (САМО ЗГРАДАТА)',
                );
                assert.equal(parentheticalWithoutHouseNumber.length, 1);
                assert.equal(
                    at(parentheticalWithoutHouseNumber, 0).locationLabel,
                    'ул. Орце Николов, Кичево',
                );
            });
        });

        it('collapses village names equal to the municipality and falls back on landmarks', async () => {
            await withFrozenClock(frozenNow, async () => {
                const selfVillage = await parseAddress(
                    'БОГОВИЊЕ',
                    'БЕЗ НАПОЈУВАЊЕ ДЕЛ ОД С.БОГОВИЊЕ',
                );
                assert.equal(selfVillage.length, 1);
                assert.equal(at(selfVillage, 0).locationLabel, 'Боговиње');

                const landmark = await parseAddress(
                    'БОГОВИЊЕ',
                    'ОБЈЕКТ НА БП МУАМЕТ',
                );
                assert.equal(landmark.length, 1);
                assert.equal(at(landmark, 0).locationLabel, 'Боговиње');
            });
        });

        it('resolves each extracted location through PlaceResolver', async () => {
            await withFrozenClock(frozenNow, async () => {
                const calls: string[] = [];
                const parsed = await parseAddress(
                    'БИТОЛА',
                    'ул. Тест',
                    createFakePlaceResolver((_code, label) => {
                        calls.push(label ?? '');
                        return label === 'ул. Тест, Битола'
                            ? {
                                  osmId: 'way/1',
                                  kind: 'street',
                                  name: 'Тест',
                                  lng: 21.3,
                                  lat: 41.1,
                              }
                            : null;
                    }),
                );
                assert.ok(calls.includes('ул. Тест, Битола'));
                assert.equal(parsed.length, 1);
                assert.equal(at(parsed, 0).geom, 'SRID=4326;POINT(21.3 41.1)');
            });
        });

        it('splits и-joined streets when the connector is дел од', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'КРИВА ПАЛАНКА',
                    'УЛ. ПАРТИЗАНСКА И ДЕЛ ОД УЛ.МОША ПИЈАДЕ',
                );
                assert.equal(parsed.length, 2);
                const first = at(parsed, 0);
                const second = at(parsed, 1);
                assert.equal(
                    first.locationLabel,
                    'ул. Партизанска, Крива Паланка',
                );
                assert.equal(
                    second.locationLabel,
                    'ул. Моша Пијаде, Крива Паланка',
                );
                assert.notEqual(first.externalId, second.externalId);
            });
        });

        it('keeps a trailing dot on a numbered street and spaces св.', async () => {
            await withFrozenClock(frozenNow, async () => {
                const numbered = await parseAddress('ТЕТОВО', 'УЛ.146.');
                assert.equal(numbered.length, 1);
                assert.equal(at(numbered, 0).locationLabel, 'ул. 146, Тетово');

                const spaced = await parseAddress(
                    'КРИВА ПАЛАНКА',
                    'УЛ.СВ.ЈОАКИМ ОСОГОВСКИ',
                );
                assert.equal(spaced.length, 1);
                assert.equal(
                    at(spaced, 0).locationLabel,
                    'ул. Св. Јоаким Осоговски, Крива Паланка',
                );
            });
        });

        it('fans out unprefixed comma-separated street lists', async () => {
            await withFrozenClock(frozenNow, async () => {
                const list = await parseAddress(
                    'КРИВА ПАЛАНКА',
                    'УЛ. РАМПО СТОЈАНОСКИ, ДИНАРА, ЈОРДАН ЈРАБУЛОСКИ',
                );
                assert.equal(list.length, 3);
                const labels = [
                    'ул. Рампо Стојаноски, Крива Паланка',
                    'ул. Динара, Крива Паланка',
                    'ул. Јордан Јрабулоски, Крива Паланка',
                ];
                for (const [index, label] of labels.entries()) {
                    assert.equal(at(list, index).locationLabel, label);
                }

                const delOd = await parseAddress(
                    'КРИВА ПАЛАНКА',
                    'УЛ. МИТКО ЦВЕТАНОСКИ, ДЕЛ ОД ПИРИНСКА',
                );
                assert.equal(delOd.length, 2);
                assert.equal(
                    at(delOd, 0).locationLabel,
                    'ул. Митко Цветаноски, Крива Паланка',
                );
                assert.equal(
                    at(delOd, 1).locationLabel,
                    'ул. Пиринска, Крива Паланка',
                );
            });
        });

        it('parses embedded prefixed streets in unprefixed segments without mangling or dropping them', async () => {
            await withFrozenClock(frozenNow, async () => {
                const expected = [
                    'ул. Партизанска, Крива Паланка',
                    'ул. Моша Пијаде, Крива Паланка',
                ];
                const delOd = await parseAddress(
                    'КРИВА ПАЛАНКА',
                    'УЛ. ПАРТИЗАНСКА, ДЕЛ ОД УЛ.МОША ПИЈАДЕ',
                );
                assert.equal(delOd.length, 2);
                assert.deepEqual(
                    delOd.map((row) => row.locationLabel),
                    expected,
                );
                assert.notEqual(
                    at(delOd, 0).externalId,
                    at(delOd, 1).externalId,
                );

                const andOn = await parseAddress(
                    'КРИВА ПАЛАНКА',
                    'УЛ. ПАРТИЗАНСКА, И НА УЛ.МОША ПИЈАДЕ',
                );
                assert.equal(andOn.length, 2);
                assert.deepEqual(
                    andOn.map((row) => row.locationLabel),
                    expected,
                );
                assert.notEqual(
                    at(andOn, 0).externalId,
                    at(andOn, 1).externalId,
                );

                const skipped = await parseAddress(
                    'ЦЕНТАР-СКОПЈЕ-ЦЕНТАР',
                    'УЛ. ГЕОРГИ СКРИЖЕВСКИ, ОБЈЕКТИТЕ ОКОЛУ ЗУР МАРКЕТ',
                );
                assert.equal(skipped.length, 1);
                assert.equal(
                    at(skipped, 0).locationLabel,
                    'ул. Георги Скрижевски, Центар',
                );
            });
        });

        it('does not fan out house numbers or prose after a street list', async () => {
            await withFrozenClock(frozenNow, async () => {
                const houseNumbers = await parseAddress(
                    'ЦЕНТАР-СКОПЈЕ-ЦЕНТАР',
                    'УЛ. ГЕОРГИ СКРИЖЕВСКИ БР.7А, БР.9',
                );
                assert.equal(houseNumbers.length, 1);
                assert.equal(
                    at(houseNumbers, 0).locationLabel,
                    'ул. Георги Скрижевски, Центар',
                );

                const prose = await parseAddress(
                    'АЕРОДРОМ-СКОПЈЕ-АЕРОДРОМ',
                    'ДЕЛ ОД УЛИЦА МИТЕ БОГОЕВСКИ, ОБЈЕКТИТЕ ОКОЛУ ЗУР МАРКЕТ',
                );
                assert.equal(prose.length, 1);
                assert.equal(
                    at(prose, 0).locationLabel,
                    'улица Мите Богоевски, Аеродром',
                );
            });
        });

        it('does not double-prefix duplicate prefixed streets inside a street list', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'ПРИЛЕП',
                    'УЛ. ПАРТИЗАНСКА, ДЕЛ ОД УЛ. ПАРТИЗАНСКА',
                );
                assert.equal(parsed.length, 1);
                assert.equal(
                    at(parsed, 0).locationLabel,
                    'ул. Партизанска, Прилеп',
                );
            });
        });

        it('fans out multiple villages when the base label carries the municipality', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'КРИВА ПАЛАНКА-УЗЕМ',
                    'ДЕЛ ОД С.УЗЕМ, С.КОСТУР И ГРАНИЧЕН ПРЕМИН ДЕВЕ БАИР',
                );
                assert.equal(parsed.length, 2);
                assert.deepEqual(
                    parsed.map((row) => row.locationLabel),
                    ['Узем, Крива Паланка', 'Костур, Крива Паланка'],
                );
                assert.notEqual(
                    at(parsed, 0).externalId,
                    at(parsed, 1).externalId,
                );
            });
        });

        it('fans out two prefixed villages in a comma-base address', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'КОЧАНИ-ГРДОВЦИ',
                    'С.ГРДОВЦИ, С.ПРИБАЧЕВО',
                );
                assert.equal(parsed.length, 2);
                assert.deepEqual(
                    parsed.map((row) => row.locationLabel),
                    ['Грдовци, Кочани', 'Прибачево, Кочани'],
                );
                assert.notEqual(
                    at(parsed, 0).externalId,
                    at(parsed, 1).externalId,
                );
            });
        });

        it('drops commercial entries when fanning out comma-base villages', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'КОЧАНИ-ОРИЗАРИ (КОЧАНИ)',
                    'С.ОРИЗАРИ, С.ПРЕСЕКА, БЕНЗИНСКА СТАНИЦА ФИЛИПОВ ПЕТРОЛ, ГРАДЕЖНА ФИРМА ГРАНИТ',
                );
                assert.equal(parsed.length, 2);
                assert.deepEqual(
                    parsed.map((row) => row.locationLabel),
                    ['Оризари, Кочани', 'Пресека, Кочани'],
                );
            });
        });

        it('drops bare commercial rows in a no-comma с.-prefixed village list', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'КОЧАНИ',
                    'С.ОРИЗАРИ, БЕНЗИНСКА СТАНИЦА ФИЛИПОВ ПЕТРОЛ',
                );
                assert.equal(parsed.length, 1);
                assert.equal(at(parsed, 0).locationLabel, 'Оризари, Кочани');
            });
        });

        it('fans out a с.-prefixed village list without the municipality suffix', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'ЦЕНТАР ЖУПА',
                    'С.МАЛ ПАПРАДНИК, ГОЛЕМ ПАПРАДНИК, ПРАЛЕНИК, ЏЕПИШТЕ И ОТИШАНИ',
                );
                assert.equal(parsed.length, 5);
                assert.deepEqual(
                    parsed.map((row) => row.locationLabel),
                    [
                        'Мал Папрадник, Центар Жупа',
                        'Голем Папрадник, Центар Жупа',
                        'Праленик, Центар Жупа',
                        'Џепиште, Центар Жупа',
                        'Отишани, Центар Жупа',
                    ],
                );
            });
        });

        it('fans out a селата-anchored village list up to the trailing clause', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'РАДОВИШ',
                    'ВО И ОКОЛУ СЕЛАТА ОРАОВИЦА, ПОДАРЕШ, ЈАРГУЛИЦА, ПОКРАЈЧЕВО, ЗЛЕОВО И ВОСАНЦИ, КАКО И БП ЕУРОПЕТРОЛ',
                );
                assert.equal(parsed.length, 6);
                assert.deepEqual(
                    parsed.map((row) => row.locationLabel),
                    [
                        'Ораовица, Радовиш',
                        'Подареш, Радовиш',
                        'Јаргулица, Радовиш',
                        'Покрајчево, Радовиш',
                        'Злеово, Радовиш',
                        'Восанци, Радовиш',
                    ],
                );
            });
        });

        it('falls back to the base label when a селата tail is prose starting with ќе', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await parseAddress(
                    'РАДОВИШ',
                    'Корисниците од селата ќе останат без напојување',
                );
                assert.equal(parsed.length, 1);
                assert.equal(at(parsed, 0).locationLabel, 'Радовиш');
            });
        });

        it('keeps the legacy externalId for a single village in a comma-base address', async () => {
            await withFrozenClock(frozenNow, async () => {
                const item = makeItem('КОЧАНИ-ГРДОВЦИ', 'С.ГРДОВЦИ');
                const parsed = await parseAddress(item.nasMesto, item.adresa);
                assert.equal(parsed.length, 1);
                const row = at(parsed, 0);
                assert.equal(row.locationLabel, 'Грдовци, Кочани');
                assert.equal(
                    row.externalId,
                    hashExternalId(
                        item.kecId,
                        item.tipPrekin,
                        item.nasMesto,
                        item.adresa,
                        item.pocetok.toISOString(),
                        item.kraj.toISOString(),
                        item.napNivo,
                    ),
                );
            });
        });
    });
});

describe('VodovodSkopjeStrategy', () => {
    const strategy = new VodovodSkopjeStrategy(
        'http://vodovod.test',
        '*/30 * * * *',
        resolver,
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () =>
                    jsonResponse({
                        features: [
                            {
                                attributes: {
                                    idINT: 2,
                                    Opstina: 'Карпош',
                                    Ulica: 'Тест',
                                    vidDefektName: 'Дефект',
                                    status: 0,
                                    acceptanceDate: 1_761_000_000_000,
                                },
                                geometry: null,
                            },
                        ],
                    }),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: provider error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('filters РАЗ test entries, handles ESRI dates, sewage unblocking, and urgency', async () => {
            await withFrozenClock(frozenNow, async () => {
                const now = Date.now();
                const raw = [
                    {
                        attributes: {
                            idINT: 1,
                            Opstina: 'КАРПОШ',
                            Ulica: 'Партизанска',
                            vidDefektName: 'Дефект',
                            status: 0,
                            acceptanceDate: now - 1000,
                            title: 'РАЗ',
                        },
                        geometry: { x: 21.42, y: 42.0 },
                    },
                    {
                        attributes: {
                            idINT: 2,
                            archiveNumber: 'A-1',
                            Opstina: 'КАРПОШ',
                            Ulica: '“Партизанска”',
                            adresaBrojDefekt: '15',
                            lokacija: 'до маркет',
                            vidDefektId: 1,
                            vidDefektName: 'затната канализација',
                            vidIntervencijaId: 2,
                            vidIntervencijaName:
                                'Канализација - цистерна за отпушување',
                            defectInfo: 'прелива',
                            itnostString: 'итно',
                            izvesteniPrekin: null,
                            status: 0,
                            statusVreme: null,
                            acceptanceDate: now - 3600_000,
                            datumZatvorenaVoda: null,
                            datumPustenaVoda: null,
                            zatvorenaVodaTip: null,
                            prekinStrujaHidrofor: 1,
                            naprevenUvid: 1,
                            title: 'Редовен',
                        },
                        geometry: { x: 21.42, y: 42.0 },
                    },
                    {
                        attributes: {
                            idINT: 3,
                            Opstina: 'АЕРОДРОМ',
                            Ulica: 'Булевар АВНОЈ',
                            vidDefektName: 'дефект на мрежа',
                            status: 2,
                            acceptanceDate: now - 7200_000,
                            statusVreme: now - 1800_000,
                            datumZatvorenaVoda: null,
                            datumPustenaVoda: null,
                        },
                        geometry: null,
                    },
                ];

                const features = vodovodSkopjeResponseSchema.parse({
                    features: raw,
                }).features;
                const parsed = await strategy.parse(features);
                assert.equal(parsed.length, 2);

                const openSewer = at(parsed, 0);
                assert.equal(openSewer.externalId, '2');
                assert.equal(openSewer.status, 'ongoing');
                assert.equal(openSewer.locationLabel, 'Партизанска 15, Карпош');
                assert.equal(openSewer.geom, 'SRID=4326;POINT(21.42 42)');
                assert.match(
                    present(openSewer.description),
                    /цистерна за отпушување со итен приоритет/,
                );

                const closedWater = at(parsed, 1);
                assert.equal(closedWater.externalId, '3');
                assert.equal(closedWater.status, 'ended');
                assert.ok(closedWater.endsAt instanceof Date);
            });
        });

        it('covers cancellation, future starts, end-date guards, prose branches and coordinate fallback', async () => {
            await withFrozenClock(frozenNow, async () => {
                const now = Date.now();
                const dateCases = await strategy.parse([
                    makeVodovodFeature({
                        idINT: 20,
                        status: 1,
                        statusVreme: now - 10_000,
                    }),
                    makeVodovodFeature({
                        idINT: 21,
                        acceptanceDate: now + 60_000,
                    }),
                    makeVodovodFeature({
                        idINT: 22,
                        datumZatvorenaVoda: now + 60_000,
                        datumPustenaVoda: now,
                    }),
                ]);
                assert.equal(at(dateCases, 0).status, 'ended');
                assert.equal(at(dateCases, 1).status, 'scheduled');
                assert.equal(at(dateCases, 2).endsAt, null);
                assert.equal(at(dateCases, 2).status, 'scheduled');

                const proseCases = await strategy.parse([
                    makeVodovodFeature({
                        idINT: 23,
                        vidDefektName: 'Пукната цевка',
                        vidIntervencijaName: 'Поправка',
                    }),
                    makeVodovodFeature({
                        idINT: 24,
                        vidDefektName: 'затната мрежа',
                        vidIntervencijaName: 'интервенција отпушување',
                    }),
                ]);
                assert.match(
                    present(at(proseCases, 0).description),
                    /Пријавен е проблем \(пукната цевка\)/,
                );
                assert.match(
                    present(at(proseCases, 0).description),
                    /Екипите вршат интервенција на водоводната мрежа/,
                );
                assert.match(
                    present(at(proseCases, 1).description),
                    /интервенција на канализациската мрежа/,
                );

                const coordinateStrategy = new VodovodSkopjeStrategy(
                    'http://vodovod.test',
                    '*/30 * * * *',
                    createFakeMunicipalityResolver({
                        text: () => null,
                        coords: {
                            code: 'MK0080907',
                            nameMk: 'Карпош',
                            nameEn: 'Karposh',
                            regionCode: 'MK008',
                        },
                    }),
                    createFakePlaceResolver(),
                );
                const coordinateReport = at(
                    await coordinateStrategy.parse([
                        makeVodovodFeature(
                            { idINT: 25, Opstina: 'НЕПОЗНАТО' },
                            { x: 21.42, y: 42 },
                        ),
                    ]),
                    0,
                );
                assert.equal(coordinateReport.municipalityCode, 'MK0080907');
            });
        });
    });
});

describe('VodovodKumanovoStrategy', () => {
    const strategy = new VodovodKumanovoStrategy(
        'https://vodovod-kumanovo.test/wp-json/wp/v2/posts',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([kumanovoPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: provider error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('parses daily <li> defect and intervention items, deduplicates within post, and resolves Kumanovo', async () => {
            await withFrozenClock(frozenNow, async () => {
                const todaySkopje = localCalendarDate(new Date());
                const raw = [
                    {
                        id: 8015,
                        date: `${todaySkopje}T07:54:14`,
                        link: 'https://vodovod-kumanovo.com.mk/post-8015/',
                        title: {
                            rendered:
                                'Дефекти и интервенции на водоводна мрежа на ден 22.10.2026год.',
                        },
                        content: {
                            rendered: [
                                '<ul>',
                                '<li>ул. 114 бр. 6, нас. Карпош &#8211; дефект на водоводна мрежа.</li>',
                                '<li>ул. 114 бр. 6, нас. Карпош – дефект на водоводна мрежа</li>',
                                '<li>Б.С. Лук-оил (Романовски пат &#8211; муслимански гробишта ) &#8211; замена на овален затворач во водомерна шахта.</li>',
                                '<li>ул. Козјачка, нас. Вера Которка ( индустриска зона) -времено стопирање на приклучок поради изведба на ископ.</li>',
                                '</ul>',
                            ].join('\n'),
                        },
                    },
                    {
                        id: 8010,
                        date: '2026-10-19T07:58:11',
                        link: 'https://vodovod-kumanovo.com.mk/post-8010/',
                        title: {
                            rendered:
                                'Дефекти и интервенции на водоводна мрежа на ден 19.10.2026год.',
                        },
                        content: {
                            rendered:
                                '<ul><li>ул. Среќко Пужаљка &#8211; дефект на водоводна мрежа.</li></ul>',
                        },
                    },
                ];

                const parsed = await strategy.parse(raw);
                assert.equal(parsed.length, 4);

                const first = at(parsed, 0);
                assert.equal(first.externalId.length, 32);
                assert.equal(first.source, 'vodovod-kumanovo');
                assert.equal(first.category, 'water');
                assert.equal(first.municipalityCode, 'MK0070300');
                assert.equal(
                    first.locationLabel,
                    'ул. 114 бр. 6, нас. Карпош, Куманово',
                );
                assert.equal(first.title, 'Дефект: ул. 114 бр. 6, нас. Карпош');
                assert.equal(
                    first.description,
                    'ул. 114 бр. 6, нас. Карпош – дефект на водоводна мрежа.',
                );
                assert.equal(first.status, 'ongoing');
                assert.equal(first.rawPayload.postId, 8015);
                assert.equal(first.rawPayload.items.length, 3);

                const second = at(parsed, 1);
                assert.equal(
                    second.title,
                    'Интервенција: Б.С. Лук-оил (Романовски пат – муслимански гробишта)',
                );
                assert.equal(
                    second.locationLabel,
                    'Б.С. Лук-оил (Романовски пат – муслимански гробишта), Куманово',
                );

                const third = at(parsed, 2);
                assert.equal(
                    third.title,
                    'Интервенција: ул. Козјачка, нас. Вера Которка (индустриска зона)',
                );
                assert.equal(
                    third.description,
                    'ул. Козјачка, нас. Вера Которка (индустриска зона) – времено стопирање на приклучок поради изведба на ископ.',
                );

                const historical = at(parsed, 3);
                assert.equal(historical.status, 'ended');
                assert.equal(
                    historical.startsAt?.toISOString(),
                    '2026-10-18T22:00:00.000Z',
                );
                assert.equal(
                    historical.endsAt?.toISOString(),
                    '2026-10-19T21:59:59.999Z',
                );
            });
        });

        it('handles <p> fallback, inline/city-wide locations, scheduled dates, and invalid posts', async () => {
            await withFrozenClock(frozenNow, async () => {
                const tomorrowSkopje = localCalendarDate(
                    new Date(Date.now() + 2 * 24 * 3600_000),
                );
                const raw = [
                    {
                        id: 7907,
                        date: `${tomorrowSkopje}T07:42:42`,
                        link: 'https://vodovod-kumanovo.com.mk/post-7907/',
                        title: { rendered: 'Најава' },
                        content: {
                            rendered: [
                                '<p>&#8211; Испитување на водоводна мрежа на ул. Мавровска бр. 1 по пријава за намален притисок.</p>',
                                '<p>чистење на градски украсни фонтани</p>',
                                '<p>бул. 3 МУБ</p>',
                                '<p>ул. Народна Револуција, Куманово &#8211; дефект на водоводна мрежа.</p>',
                                '<p>&nbsp;</p>',
                            ].join('\n'),
                        },
                    },
                    {
                        id: 7908,
                        date: 'invalid-date',
                        link: 'https://vodovod-kumanovo.com.mk/post-7908/',
                        title: { rendered: 'Невалиден датум' },
                        content: {
                            rendered: '<ul><li>ул. Тест – дефект.</li></ul>',
                        },
                    },
                    {
                        id: 7909,
                        date: '2026-11-06T09:00:00',
                        link: 'https://vodovod-kumanovo.com.mk/post-7909/',
                        title: { rendered: 'Празно' },
                        content: {
                            rendered: '<p>&nbsp;</p>',
                        },
                    },
                ];

                const parsed = await strategy.parse(raw);
                assert.equal(parsed.length, 4);

                const inlineLoc = at(parsed, 0);
                assert.equal(inlineLoc.status, 'scheduled');
                assert.equal(inlineLoc.title, 'Дефект: ул. Мавровска бр. 1');
                assert.equal(
                    inlineLoc.locationLabel,
                    'ул. Мавровска бр. 1, Куманово',
                );
                assert.equal(
                    inlineLoc.description,
                    'Испитување на водоводна мрежа на ул. Мавровска бр. 1 по пријава за намален притисок.',
                );

                const cityWide = at(parsed, 1);
                assert.equal(cityWide.title, 'Интервенција: Куманово');
                assert.equal(cityWide.locationLabel, 'Куманово');
                assert.equal(
                    cityWide.description,
                    'Чистење на градски украсни фонтани.',
                );

                const streetOnly = at(parsed, 2);
                assert.equal(streetOnly.title, 'Дефект: бул. 3 МУБ');
                assert.equal(streetOnly.locationLabel, 'бул. 3 МУБ, Куманово');
                assert.equal(streetOnly.description, 'Бул. 3 МУБ.');

                const withCitySuffix = at(parsed, 3);
                assert.equal(
                    withCitySuffix.locationLabel,
                    'ул. Народна Револуција, Куманово',
                );
            });
        });

        it('fans out split multi-location items while keeping single-location ids', async () => {
            await withFrozenClock(frozenNow, async () => {
                const singleItem =
                    'ул. Св. Кирил и Методиј – дефект на водоводна мрежа.';
                const raw = [
                    {
                        id: 8020,
                        date: `${localCalendarDate(new Date())}T07:00:00`,
                        link: 'https://vodovod-kumanovo.com.mk/post-8020/',
                        title: { rendered: 'Дефекти' },
                        content: {
                            rendered: [
                                '<ul>',
                                '<li>ул. 316 бр. 7 и бул. МУБ – дефект на водоводна мрежа.</li>',
                                `<li>${singleItem}</li>`,
                                '<li>ул. Козјачка, нас. Вера Которка – дефект на водоводна мрежа.</li>',
                                '</ul>',
                            ].join('\n'),
                        },
                    },
                ];

                const parsed = await strategy.parse(raw);
                assert.equal(parsed.length, 4);

                const street = at(parsed, 0);
                assert.equal(street.title, 'Дефект: ул. 316 бр. 7');
                assert.equal(street.locationLabel, 'ул. 316 бр. 7, Куманово');
                assert.equal(
                    street.description,
                    'ул. 316 бр. 7 – дефект на водоводна мрежа.',
                );
                assert.equal(
                    street.externalId,
                    hashExternalId(
                        8020,
                        'ул. 316 бр. 7 и бул. муб – дефект на водоводна мрежа',
                        'ул. 316 бр. 7',
                    ),
                );

                const boulevard = at(parsed, 1);
                assert.equal(boulevard.title, 'Дефект: бул. МУБ');
                assert.equal(boulevard.locationLabel, 'бул. МУБ, Куманово');
                assert.equal(
                    boulevard.description,
                    'бул. МУБ – дефект на водоводна мрежа.',
                );
                assert.equal(
                    boulevard.externalId,
                    hashExternalId(
                        8020,
                        'ул. 316 бр. 7 и бул. муб – дефект на водоводна мрежа',
                        'бул. муб',
                    ),
                );
                assert.notEqual(street.externalId, boulevard.externalId);

                const single = at(parsed, 2);
                assert.equal(single.title, 'Дефект: ул. Св. Кирил и Методиј');
                assert.equal(
                    single.locationLabel,
                    'ул. Св. Кирил и Методиј, Куманово',
                );
                assert.equal(
                    single.externalId,
                    hashExternalId(
                        8020,
                        singleItem.replace(/\.$/u, '').toLowerCase(),
                    ),
                );

                const withNeighborhood = at(parsed, 3);
                assert.equal(
                    withNeighborhood.locationLabel,
                    'ул. Козјачка, нас. Вера Которка, Куманово',
                );
                assert.equal(
                    withNeighborhood.externalId,
                    hashExternalId(
                        8020,
                        'ул. козјачка, нас. вера которка – дефект на водоводна мрежа',
                    ),
                );
            });
        });

        it('joins multi-paragraph prose notices into one report and drops boilerplate rows', async () => {
            await withFrozenClock(frozenNow, async () => {
                const raw = [
                    {
                        id: 8030,
                        date: `${localCalendarDate(new Date())}T08:15:00`,
                        link: 'https://vodovod-kumanovo.com.mk/post-8030/',
                        title: { rendered: 'Известување' },
                        content: {
                            rendered: [
                                '<p>Известување.</p>',
                                '<p>Поради хиперхлоринација на водоводната мрежа, водата во Куманово не е за пиење сè до утврдување на квалитетот.</p>',
                                '<p>Потребна е претапање на водоводната мрежа. Јавете се на...</p>',
                                '<p>Со почит ЈП Водовод Куманово.</p>',
                            ].join('\n'),
                        },
                    },
                ];

                const parsed = await strategy.parse(raw);
                assert.equal(parsed.length, 1);

                const row = at(parsed, 0);
                const description = present(row.description);
                assert.ok(
                    description.includes(
                        'Поради хиперхлоринација на водоводната мрежа',
                    ),
                );
                assert.ok(
                    description.includes(
                        'Потребна е претапање на водоводната мрежа',
                    ),
                );
                const rowText = [
                    row.title,
                    description,
                    row.locationLabel,
                ].join(' ');
                assert.ok(!rowText.includes('Известување'));
                assert.ok(!rowText.includes('Со почит'));
            });
        });
    });
});

describe('VodovodPrilepStrategy', () => {
    const strategy = new VodovodPrilepStrategy(
        'https://vodovod-prilep.test/wp-json/wp/v2/posts',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([prilepPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: provider error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('stores normal daily supply as omitted, parses street outage time windows, and alerts abnormal supply', async () => {
            await withFrozenClock(frozenNow, async () => {
                const todaySkopje = localCalendarDate(new Date());
                const raw = [
                    {
                        id: 7357,
                        date: `${todaySkopje}T08:49:45`,
                        link: 'https://vodovod-prilep.mk/post-7357/',
                        title: {
                            rendered: 'ВОДОСНАБДУВАЊЕТО НА ОПШТИНА ПРИЛЕП',
                        },
                        excerpt: {
                            rendered:
                                '<p>Водоснабдувањето на ден <strong>05.11.2026</strong> [&hellip;]</p>',
                        },
                        content: {
                            rendered: [
                                '<p>Водоснабдувањето на ден <strong>05.11.2026</strong> (четврток) ќе биде нормално со здравствено исправна вода за пиење.<br>Вкупната произведена количина на вода <strong>234л/с</strong>, од кои <strong>206л/с</strong> од Студенчица,0л/с од бунари и <strong>28л/с</strong> од сопствени извори.</p>',
                                '<h2 class="wp-block-heading">Прекин во водоснабдувањето заради санација на дефекти и приклучоци во периодот од 08 до 14 часот ќе има на следните улици и делови од Општина Прилеп:</h2>',
                                '<h2 class="wp-block-heading">– ул. Лазо Филипоски</h2>',
                                '<h2 class="wp-block-heading">– ул. Лазо Филипоски.</h2>',
                                '<h2 class="wp-block-heading">– н.м. Мажучиште</h2>',
                            ].join('\n'),
                        },
                    },
                    {
                        id: 3508,
                        date: `${todaySkopje}T07:38:44`,
                        link: 'https://vodovod-prilep.mk/post-3508/',
                        title: {
                            rendered: 'ВОДОСНАБДУВАЊЕТО НА ОПШТИНА ПРИЛЕП',
                        },
                        content: {
                            rendered:
                                '<p>Водоснабдувањето на ден 23.11.2021 ќе биде нормално со здравствено исправна вода за пиење.<br>Вкупната произведена количина на вода е 247л/с, од кои 217л/с од Студенчица, 0л/с од бунари и 30л/с сопствени извори. Водоснабдувањето ќе биде нарушено во високата зона на град Прилеп.<br><br>Прекин во водоснабдувањето заради санација на дефекти во периодот од 08:30 до 15:30 часот ќе има на следните улици и делови од Општина Прилеп:<br>– Марксова</p>',
                        },
                    },
                ];

                const parsed = await strategy.parse(raw);
                assert.equal(parsed.length, 5);

                const normalSupply = at(parsed, 0);
                assert.equal(normalSupply.source, 'vodovod-prilep');
                assert.equal(normalSupply.category, 'water');
                assert.equal(normalSupply.municipalityCode, 'MK0050800');
                assert.equal(normalSupply.locationLabel, 'Прилеп');
                assert.equal(normalSupply.title, 'Водоснабдување: Прилеп');
                assert.equal(normalSupply.status, 'omitted');
                assert.deepEqual(normalSupply.rawPayload.supply, {
                    totalLs: 234,
                    studenchicaLs: 206,
                    wellsLs: 0,
                    springsLs: 28,
                });
                assert.match(
                    present(normalSupply.description),
                    /Студенчица, 0л\/с од бунари и 28л\/с од сопствени извори\.$/,
                );

                const firstStreet = at(parsed, 1);
                assert.equal(
                    firstStreet.title,
                    'Прекин во водоснабдувањето: ул. Лазо Филипоски',
                );
                assert.equal(
                    firstStreet.locationLabel,
                    'ул. Лазо Филипоски, Прилеп',
                );
                assert.equal(
                    firstStreet.description,
                    'Прекин во водоснабдувањето заради санација на дефекти и приклучоци во периодот од 08:00 до 14:00 часот на ул. Лазо Филипоски.',
                );
                assert.equal(firstStreet.rawPayload.recordType, 'outage');
                assert.equal(
                    present(firstStreet.endsAt).getTime() -
                        present(firstStreet.startsAt).getTime(),
                    6 * 3600_000,
                );

                const disruptedSupply = at(parsed, 3);
                assert.equal(
                    disruptedSupply.title,
                    'Нарушено водоснабдување: Прилеп',
                );
                assert.equal(disruptedSupply.status, 'ongoing');

                const customWindowStreet = at(parsed, 4);
                assert.match(
                    present(customWindowStreet.description),
                    /во периодот од 08:30 до 15:30 часот на Марксова\.$/,
                );
                assert.equal(
                    present(customWindowStreet.endsAt).getTime() -
                        present(customWindowStreet.startsAt).getTime(),
                    7 * 3600_000,
                );
            });
        });

        it('parses standalone emergency notices, ignores HR/PR posts, and marks historical outages ended', async () => {
            await withFrozenClock(frozenNow, async () => {
                const todaySkopje = localCalendarDate(new Date());
                const raw = [
                    {
                        id: 7126,
                        date: `${todaySkopje}T12:40:15`,
                        link: 'https://vodovod-prilep.mk/post-7126/',
                        title: {
                            rendered: 'Известување за жителите на н.м. Ореовец',
                        },
                        content: {
                            rendered:
                                '<p>Им соопштуваме на корисниците на вода за пиење од н.м. Оревоец да не ја користат истата, поради проблеми со дистрибуцијата на електрична енергија во системот за хлорирање.</p>',
                        },
                    },
                    {
                        id: 6846,
                        date: `${todaySkopje}T10:02:38`,
                        link: 'https://vodovod-prilep.mk/post-6846/',
                        title: {
                            rendered:
                                'ЈАВЕН ПОВИК ЗА ПРИЈАВУВАЊЕ ЧЛЕН ВО НАДЗОРЕН ОДБОР',
                        },
                        content: {
                            rendered:
                                '<p>Советот на Општина Прилеп објавува јавен повик за член во Надзорен Одбор.</p>',
                        },
                    },
                    {
                        id: 7337,
                        date: '2026-10-22T07:26:31',
                        link: 'https://vodovod-prilep.mk/post-7337/',
                        title: { rendered: '' },
                        excerpt: {
                            rendered:
                                '<p>Водоснабдувањето на ден 22.10.2026 ќе биде нормално со здравствено исправна вода за пиење.</p>',
                        },
                        content: {
                            rendered: '',
                        },
                    },
                    {
                        id: 7000,
                        date: 'invalid-date',
                        link: 'https://vodovod-prilep.mk/post-7000/',
                        title: { rendered: 'Invalid' },
                        content: { rendered: '<p>Тест</p>' },
                    },
                ];

                const parsed = await strategy.parse(raw);
                assert.equal(parsed.length, 2);

                const notice = at(parsed, 0);
                assert.equal(notice.status, 'ongoing');
                assert.equal(
                    notice.title,
                    'Вонредно известување: н.м. Ореовец',
                );
                assert.equal(notice.locationLabel, 'н.м. Ореовец, Прилеп');
                assert.equal(notice.rawPayload.recordType, 'notice');

                const pastSupply = at(parsed, 1);
                assert.equal(pastSupply.status, 'ended');
                assert.equal(
                    pastSupply.startsAt?.toISOString(),
                    '2026-10-21T22:00:00.000Z',
                );
                assert.equal(
                    pastSupply.endsAt?.toISOString(),
                    '2026-10-22T21:59:59.999Z',
                );
            });
        });
    });
});

describe('OpstinaVelesStrategy', () => {
    const strategy = new OpstinaVelesStrategy(
        'https://veles.test/wp-json/wp/v2/posts',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([velesPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: provider error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('skips EVN-style power notices in every category (covered by the evn source)', async () => {
            await withFrozenClock(frozenNow, async () => {
                const evnPosts = [
                    velesPost,
                    {
                        id: 5012,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/prekin-5012/',
                        title: {
                            rendered:
                                'ПРЕКИН ВО СНАБДУВАЊЕТО СО ЕЛЕКТРИЧНА ЕНЕРГИЈА',
                        },
                        content: {
                            rendered:
                                '<p>Во с. Голо Брдо е планиран прекин во снабдувањето со електрична енергија од 08:00 до 12:00 часот на 22 ноември 2026.</p>',
                        },
                    },
                    {
                        id: 5013,
                        date: '2026-11-18T07:00:00',
                        date_gmt: '2026-11-18T06:00:00',
                        link: 'https://www.veles.gov.mk/normalizirano-5013/',
                        title: { rendered: 'ИЗВЕСТУВАЊЕ' },
                        content: {
                            rendered:
                                '<p>Прекинот во снабдувањето со електрична енергија на ул. Мито Хаџивасилев е нормализиран.</p>',
                        },
                    },
                ];
                assert.deepEqual(await strategy.parse(evnPosts), []);
            });
        });

        it('classifies open-ended water bans and dated network works, skipping PDF-bodied lab reports', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 5021,
                        date: '2026-11-18T10:00:00',
                        date_gmt: '2026-11-18T09:00:00',
                        link: 'https://www.veles.gov.mk/zabrana-5021/',
                        title: { rendered: 'ИЗВЕСТУВАЊЕ' },
                        content: {
                            rendered:
                                '<p>Информираме дека водата не е за пиење сè до укинување на забраната поради хидрантска интервенција во с. Раштани. Со почит, Општина Велес</p>',
                        },
                    },
                    {
                        id: 5022,
                        date: '2026-11-17T09:00:00',
                        date_gmt: '2026-11-17T08:00:00',
                        link: 'https://veles.gov.mk/izveshtaj-5022/',
                        title: {
                            rendered: 'ИЗВЕШТАЈ ОД ТЕСТИРАЊЕ НА ВОДА ЗА ПИЕЊЕ',
                        },
                        content: {
                            rendered:
                                '<p>Објавен е извештај од лабораториското тестирање на безбедноста на водата за пиење од Акумулација Младост.</p><p><a href="https://www.veles.gov.mk/wp-content/uploads/2026/11/izvestaj voda.pdf">Извештај (PDF)</a></p>',
                        },
                    },
                    {
                        id: 5023,
                        date: '2026-11-16T08:30:00',
                        date_gmt: '2026-11-16T07:30:00',
                        link: 'https://www.veles.gov.mk/vodovod-5023/',
                        title: { rendered: 'СООПШТЕНИЕ' },
                        content: {
                            rendered:
                                '<p>Поради реконструкција на водоводната мрежа на ул. Јане Сандански, водоснабдувањето ќе биде отежнато на 19.11.2026 година.</p>',
                        },
                    },
                ]);
                assert.equal(parsed.length, 2);

                const ban = at(parsed, 0);
                assert.equal(ban.title, 'Забрана за вода за пиење: Раштани');
                assert.equal(ban.rawPayload.title, 'ИЗВЕСТУВАЊЕ');
                assert.equal(ban.locationLabel, 'Раштани, Велес');
                assert.equal(ban.status, 'ongoing');
                assert.equal(ban.endsAt, null);
                assert.equal(
                    ban.startsAt?.toISOString(),
                    '2026-11-18T09:00:00.000Z',
                );
                assert.doesNotMatch(present(ban.description), /Со\s+почит/iu);
                assert.deepEqual(Object.keys(ban.rawPayload).sort(), [
                    'date',
                    'dateGmt',
                    'link',
                    'postId',
                    'title',
                ]);
                assert.doesNotMatch(present(ban.description), /\.pdf/iu);

                const works = at(parsed, 1);
                assert.equal(
                    works.title,
                    'Реконструкција на водоводна мрежа: ул. Јане Сандански',
                );
                assert.equal(works.status, 'scheduled');
                assert.equal(
                    works.startsAt?.toISOString(),
                    '2026-11-18T23:00:00.000Z',
                );
                assert.equal(
                    works.endsAt?.toISOString(),
                    '2026-11-19T22:59:59.999Z',
                );
            });
        });

        it('classifies road notices from body text with multi-day and undated windows', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 5031,
                        date: '2026-11-17T10:00:00',
                        date_gmt: '2026-11-17T09:00:00',
                        link: 'https://www.veles.gov.mk/soobshtenie-5031/',
                        title: { rendered: 'ИЗВЕСТУВАЊЕ' },
                        content: {
                            rendered:
                                '<p>Поради асфалтерски работи, времен режим на сообраќај ќе биде воведен во периодот од 08:00 часот на ден 20.11.2026 до 17:00 часот на ден 21.11.2026 на ул. Партизанска.</p>',
                        },
                    },
                    {
                        id: 5032,
                        date: '2026-11-18T08:45:00',
                        date_gmt: '2026-11-18T07:45:00',
                        link: 'https://www.veles.gov.mk/rekonstrukcija-5032/',
                        title: {
                            rendered:
                                'ГРАДЕЖНИ АКТИВНОСТИ НА ПАТНАТА МРЕЖА ВО ВЕЛЕС',
                        },
                        content: {
                            rendered:
                                '<p>Започнаа градежни активности на улица Гоце Делчев и сообраќајот ќе биде отежнат во зоната на работите.</p>',
                        },
                    },
                ]);
                assert.equal(parsed.length, 2);

                const regime = at(parsed, 0);
                assert.equal(
                    regime.title,
                    'Времен режим на сообраќај: ул. Партизанска',
                );
                assert.equal(regime.locationLabel, 'ул. Партизанска, Велес');
                assert.equal(regime.status, 'scheduled');
                assert.equal(
                    regime.startsAt?.toISOString(),
                    '2026-11-20T07:00:00.000Z',
                );
                assert.equal(
                    regime.endsAt?.toISOString(),
                    '2026-11-21T16:00:00.000Z',
                );

                const undated = at(parsed, 1);
                assert.equal(
                    undated.title,
                    'Реконструкција на улица: улица Гоце Делчев',
                );
                assert.equal(undated.locationLabel, 'улица Гоце Делчев, Велес');
                assert.equal(undated.status, 'ongoing');
                assert.equal(undated.endsAt, null);
                assert.equal(
                    undated.startsAt?.toISOString(),
                    '2026-11-18T07:45:00.000Z',
                );
            });
        });

        it('skips non-utility noise in both categories', async () => {
            await withFrozenClock(frozenNow, async () => {
                const noisePosts = [
                    {
                        id: 5041,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/dup-5041/',
                        title: { rendered: 'ЈАВЕН УВИД НА ДУП' },
                        content: {
                            rendered:
                                '<p>Се објавува јавен увид на ДУП за урбанистички план во кој е предвидена реконструкција на водоводната мрежа.</p>',
                        },
                    },
                    {
                        id: 5042,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/povik-5042/',
                        title: {
                            rendered: 'ЈАВЕН ПОВИК ЗА ИЗБОР НА ИЗВЕДУВАЧ',
                        },
                        content: {
                            rendered:
                                '<p>Општина Велес објавува тендер за избор на изведувач за асфалтирање на локални патишта.</p>',
                        },
                    },
                    {
                        id: 5043,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/deratizacija-5043/',
                        title: { rendered: 'ДЕРАТИЗАЦИЈА И ДЕЗИНСЕКЦИЈА' },
                        content: {
                            rendered:
                                '<p>Во периодот од 20.11.2026 до 25.11.2026 ќе се изведува дератизација, дезинфекција и дезинсекција во реонот на трафостаница Велес.</p>',
                        },
                    },
                ];

                assert.deepEqual(await strategy.parse(noisePosts), []);
            });
        });

        it('keeps pothole posts, horizontal marking, and interrupted-traffic notices with date-only multi-day windows', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 5051,
                        date: '2026-11-18T09:30:00',
                        date_gmt: '2026-11-18T08:30:00',
                        link: 'https://www.veles.gov.mk/dupka-5051/',
                        title: { rendered: 'Дупка на коловозот' },
                        content: {
                            rendered:
                                '<p>Поради дупка на коловозот на ул. Партизанска, сообраќајот е отежнат.</p>',
                        },
                    },
                    {
                        id: 5052,
                        date: '2026-11-18T10:00:00',
                        date_gmt: '2026-11-18T09:00:00',
                        link: 'https://www.veles.gov.mk/beleme-5052/',
                        title: {
                            rendered:
                                'ХОРИЗОНТАЛНО БЕЛЕЊЕ НА УЛИЦИТЕ НИЗ ГРАДОТ',
                        },
                        content: {
                            rendered:
                                '<p>Хоризонталното бележење на улиците низ градот ќе се изведува од 20.11.2026 до 25.11.2026.</p>',
                        },
                    },
                    {
                        id: 5053,
                        date: '2026-11-18T11:00:00',
                        date_gmt: '2026-11-18T10:00:00',
                        link: 'https://www.veles.gov.mk/prekinat-5053/',
                        title: {
                            rendered:
                                'Прекинат сообраќајот во Градски парк поради дефект на подземна инсталација',
                        },
                        content: {
                            rendered:
                                '<p>Прекинат сообраќајот во Градски парк поради дефект на подземна инсталација.</p>',
                        },
                    },
                ]);
                assert.equal(parsed.length, 3);

                const pothole = at(parsed, 0);
                assert.equal(pothole.category, 'road');
                assert.equal(
                    pothole.title,
                    'Сообраќајно известување: ул. Партизанска',
                );
                assert.equal(pothole.locationLabel, 'ул. Партизанска, Велес');
                assert.equal(pothole.status, 'ongoing');

                const marking = at(parsed, 1);
                assert.equal(
                    marking.title,
                    'Хоризонтално бележење на улици: Велес',
                );
                assert.equal(marking.locationLabel, 'Велес');
                assert.equal(marking.status, 'scheduled');
                assert.equal(
                    marking.startsAt?.toISOString(),
                    '2026-11-19T23:00:00.000Z',
                );
                assert.equal(
                    marking.endsAt?.toISOString(),
                    '2026-11-25T22:59:59.999Z',
                );

                const interrupted = at(parsed, 2);
                assert.equal(interrupted.category, 'road');
                assert.equal(interrupted.locationLabel, 'Велес');
                assert.equal(interrupted.status, 'ongoing');
            });
        });

        it('extracts Св. streets, village lists and transformer stations, and skips title-only lab reports', async () => {
            await withFrozenClock(frozenNow, async () => {
                const waterParsed = await strategy.parse([
                    {
                        id: 5061,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/sv-kiril-5061/',
                        title: { rendered: 'ул. Св. Кирил и Методиј' },
                        content: {
                            rendered:
                                '<p>Поради реконструкција на водоводната мрежа на ул. Св. Кирил и Методиј, водоснабдувањето ќе биде отежнато.</p>',
                        },
                    },
                    {
                        id: 5062,
                        date: '2026-11-18T09:10:00',
                        date_gmt: '2026-11-18T08:10:00',
                        link: 'https://www.veles.gov.mk/ivankovci-5062/',
                        title: { rendered: 'ВО СЕЛАТА ИВАНКОВЦИ И КУМАРИНО' },
                        content: {
                            rendered:
                                '<p>Поради реконструкција на водоводната мрежа, водоснабдувањето во селата Иванковци и Кумарино ќе биде отежнато.</p>',
                        },
                    },
                    {
                        id: 5063,
                        date: '2026-11-17T09:00:00',
                        date_gmt: '2026-11-17T08:00:00',
                        link: 'https://www.veles.gov.mk/izvestaj-5063/',
                        title: {
                            rendered: 'ИЗВЕШТАЈ ОД ТЕСТИРАЊЕ НА ВОДА ЗА ПИЕЊЕ',
                        },
                        content: {
                            rendered:
                                "<p><a href='/downloads/2026/izvestaj voda.pdf&amp;x=1'>Прочитајте го документот</a></p>",
                        },
                    },
                ]);
                assert.equal(waterParsed.length, 3);

                const svStreet = at(waterParsed, 0);
                assert.equal(
                    svStreet.title,
                    'Реконструкција на водоводна мрежа: ул. Св. Кирил и Методиј',
                );
                assert.equal(
                    svStreet.locationLabel,
                    'ул. Св. Кирил и Методиј, Велес',
                );
                assert.equal(svStreet.status, 'ongoing');
                assert.equal(svStreet.externalId, hashExternalId(5061));

                const ivankovci = at(waterParsed, 1);
                assert.equal(ivankovci.locationLabel, 'Иванковци, Велес');
                assert.equal(
                    ivankovci.title,
                    'Реконструкција на водоводна мрежа: Иванковци',
                );
                assert.equal(
                    ivankovci.externalId,
                    hashExternalId(5062, 'иванковци'),
                );

                const kumarino = at(waterParsed, 2);
                assert.equal(kumarino.locationLabel, 'Кумарино, Велес');
                assert.equal(
                    kumarino.title,
                    'Реконструкција на водоводна мрежа: Кумарино',
                );
                assert.equal(
                    kumarino.externalId,
                    hashExternalId(5062, 'кумарино'),
                );
                assert.notEqual(ivankovci.externalId, kumarino.externalId);

                assert.deepEqual(Object.keys(svStreet.rawPayload).sort(), [
                    'date',
                    'dateGmt',
                    'link',
                    'postId',
                    'title',
                ]);
                assert.doesNotMatch(present(svStreet.description), /\.pdf/iu);
            });
        });

        it('skips PDF-bodied water lab/testing reports', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 5081,
                        date: '2026-11-17T09:00:00',
                        date_gmt: '2026-11-17T08:00:00',
                        link: 'https://veles.gov.mk/izveshtaj-5081/',
                        title: {
                            rendered:
                                'ИЗВЕШТАЈ БЕЗБЕДНОСТ НА ВОДА ЗА ПИЕЊЕ ОД АКУМУЛАЦИЈА МЛАДОСТ',
                        },
                        content: {
                            rendered:
                                '<p>Објавен е извештај од лабораториското тестирање на безбедноста на водата за пиење од Акумулација Младост.</p><p><a href="https://www.veles.gov.mk/wp-content/uploads/2026/11/izvestaj voda.pdf">Извештај (PDF)</a></p>',
                        },
                    },
                    {
                        id: 5082,
                        date: '2026-11-16T09:00:00',
                        date_gmt: '2026-11-16T08:00:00',
                        link: 'https://veles.gov.mk/izveshtaj-5082/',
                        title: {
                            rendered: 'ИЗВЕШТАИ ОД ТЕСТИРАЊЕ НА ВОДА ЗА ПИЕЊЕ',
                        },
                        content: {
                            rendered:
                                "<p><a href='/downloads/2026/izvestaj voda.pdf&amp;x=1'>Прочитајте го документот</a></p>",
                        },
                    },
                ]);
                assert.deepEqual(parsed, []);
            });
        });

        it('keeps do-not-drink bans that cite a lab report in the body', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 5091,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/zabrana-5091/',
                        title: { rendered: 'ИЗВЕСТУВАЊЕ' },
                        content: {
                            rendered:
                                '<p>Водата не е за пиење во с. Раштани, сè до укинување на забраната, врз основа на извештајот од лабораториското тестирање.</p>',
                        },
                    },
                ]);
                assert.equal(parsed.length, 1);

                const ban = at(parsed, 0);
                assert.equal(ban.status, 'ongoing');
                assert.equal(ban.endsAt, null);
                assert.equal(ban.locationLabel, 'Раштани, Велес');
                assert.match(
                    present(ban.description),
                    /извештајот од лабораториското тестирање/,
                );
            });
        });

        it('skips cultural "дневни" posts and rejects "Повеќе" boilerplate as a location', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 5071,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/kultura-5071/',
                        title: { rendered: 'КУЛТУРНИ НАСТАНИ ВО ВЕЛЕС' },
                        content: {
                            rendered:
                                '<p>Општина Велес ги објавува дневни настани за граѓаните во градскиот парк.</p>',
                        },
                    },
                    {
                        id: 5072,
                        date: '2026-11-18T10:00:00',
                        date_gmt: '2026-11-18T09:00:00',
                        link: 'https://www.veles.gov.mk/voda-5072/',
                        title: { rendered: 'ИЗВЕСТУВАЊЕ' },
                        content: {
                            rendered:
                                '<p>Водоснабдувањето е нормализирано во с. Повеќе информации на нашиот веб-сајт.</p>',
                        },
                    },
                ]);
                assert.equal(parsed.length, 1);

                const boilerplate = at(parsed, 0);
                assert.equal(boilerplate.title, 'Водоснабдување: Велес');
                assert.equal(boilerplate.locationLabel, 'Велес');
            });
        });

        it('classifies street reconstruction titles as road even when the body mentions water pipes', async () => {
            await withFrozenClock(frozenNow, async () => {
                const posts = [
                    {
                        id: 5081,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/rekonstrukcija-5081/',
                        title: {
                            rendered:
                                'Реконструкцијата на улицата „Васил Ѓорѓов“ во завршна фаза',
                        },
                        content: {
                            rendered: [
                                '<p>Во рамките на активностите се заменуваат и водоводните траци, а сообраќајот во зоната на работите е отежнат.</p>',
                                '<noscript><a href="https://www.veles.gov.mk/galerija/slika-1.jpg"><img src="https://www.veles.gov.mk/galerija/slika-1.jpg" /></a></noscript>',
                            ].join('\n'),
                        },
                    },
                ];
                const parsed = await strategy.parse(posts);
                assert.equal(parsed.length, 1);
                assert.equal(at(parsed, 0).category, 'road');
                assert.doesNotMatch(
                    present(at(parsed, 0).description),
                    /slika-1\.jpg/,
                );

                const mixed = await strategy.parse([
                    ...posts,
                    {
                        id: 5099,
                        date: '2026-11-18T12:00:00',
                        date_gmt: '2026-11-18T11:00:00',
                        link: 'https://www.veles.gov.mk/voda-5099/',
                        title: { rendered: 'ИЗВЕСТУВАЊЕ' },
                        content: {
                            rendered:
                                '<p>Поради реконструкција на водоводната мрежа на ул. Јане Сандански, водоснабдувањето ќе биде отежнато.</p>',
                        },
                    },
                ]);
                assert.deepEqual(
                    mixed.map((row) => row.category),
                    ['road', 'water'],
                );
            });
        });

        it('parses multi-day windows joined by "па се до" and extracts "улица во село" locations', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 5082,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/beleme-5082/',
                        title: { rendered: 'ИЗВЕСТУВАЊЕ' },
                        content: {
                            rendered:
                                '<p>Поради асфалтерски работи, времен режим на сообраќај ќе биде воведен од 08:00 часот на ден 08.10.2026 па се до 21:00 часот на ден 12.10.2026 на ул. Партизанска.</p>',
                        },
                    },
                    {
                        id: 5083,
                        date: '2026-11-18T10:00:00',
                        date_gmt: '2026-11-18T09:00:00',
                        link: 'https://www.veles.gov.mk/orizari-5083/',
                        title: {
                            rendered:
                                'Реконструкција на улица во село Горно Оризари',
                        },
                        content: {
                            rendered:
                                '<p>Започна реконструкција на улица во село Горно Оризари, а сообраќајот ќе биде отежнат во зоната на работите.</p>',
                        },
                    },
                ]);
                assert.equal(parsed.length, 2);

                const multiDay = at(parsed, 0);
                assert.equal(multiDay.status, 'ended');
                assert.equal(
                    multiDay.startsAt?.toISOString(),
                    '2026-10-08T06:00:00.000Z',
                );
                assert.equal(
                    multiDay.endsAt?.toISOString(),
                    '2026-10-12T19:00:00.000Z',
                );

                const villageStreet = at(parsed, 1);
                assert.equal(
                    villageStreet.locationLabel,
                    'Горно Оризари, Велес',
                );
            });
        });

        it('formats subject-plus-location titles and strips PR boilerplate from descriptions', async () => {
            await withFrozenClock(frozenNow, async () => {
                const waterParsed = await strategy.parse([
                    {
                        id: 5101,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://www.veles.gov.mk/karaslari-5101/',
                        title: {
                            rendered:
                                'РЕКОНСТРУКЦИЈА НА ВОДОВОДНАТА ЛИНИЈА ВО СЕЛО КАРАСЛАРИ',
                        },
                        content: {
                            rendered:
                                '<p>Поради реконструкција на водоводната линија во село Караслари, водоснабдувањето ќе биде отежнато на 19.11.2026 година.</p>',
                        },
                    },
                ]);
                assert.equal(waterParsed.length, 1);
                assert.equal(
                    at(waterParsed, 0).title,
                    'Реконструкција на водоводна мрежа: Караслари',
                );

                const roadParsed = await strategy.parse([
                    {
                        id: 5102,
                        date: '2026-11-18T10:00:00',
                        date_gmt: '2026-11-18T09:00:00',
                        link: 'https://www.veles.gov.mk/orizari-5102/',
                        title: {
                            rendered:
                                'РЕКОНСТРУКЦИЈА НА УЛИЦА ВО СЕЛО ГОРНО ОРИЗАРИ',
                        },
                        content: {
                            rendered:
                                '<p>Започна реконструкција на улица во село Горно Оризари, а сообраќајот ќе биде отежнат во зоната на работите.</p>',
                        },
                    },
                    {
                        id: 5103,
                        date: '2026-11-18T11:00:00',
                        date_gmt: '2026-11-18T10:00:00',
                        link: 'https://www.veles.gov.mk/dzhordzhov-5103/',
                        title: {
                            rendered:
                                'РЕКОНСТРУКЦИЈА НА УЛИЦА „ВАСИЛ ЃОРЃОВ“ ВО СЕЛО КАРАСЛАРИ',
                        },
                        content: {
                            rendered: [
                                '<p>Општина Велес континуирано вложува финансиски средства во локалната патна инфраструктура.</p>',
                                '<p>Реконструкцијата се реализираше со сопствени финансиски средства на Општина Велес.</p>',
                                '<p>Со оваа активност се подобрува безбедноста на сообраќајот во село Караслари.</p>',
                                '<p>Реконструкцијата на улицата „Васил Ѓорѓов“ во с. Караслари започна на 15.11.2026 год. и ги вклучува асфалтирањето и хоризонталното бележење.</p>',
                                '<p>Сообраќајот во зоната на работите е отежнат во периодот од 20.11.2026 до 25.11.2026 година.</p>',
                                '<p>Општина Велес ги замолува граѓаните за разбирливост и трпение.</p>',
                                '<p>Со почит, Општина Велес</p>',
                            ].join('\n'),
                        },
                    },
                ]);
                assert.equal(roadParsed.length, 2);
                assert.equal(
                    at(roadParsed, 0).title,
                    'Реконструкција на улица: Горно Оризари',
                );

                const roadWorks = at(roadParsed, 1);
                assert.equal(
                    roadWorks.title,
                    'Реконструкција на улица: улица Васил Ѓорѓов',
                );
                assert.equal(
                    roadWorks.rawPayload.title,
                    'РЕКОНСТРУКЦИЈА НА УЛИЦА „ВАСИЛ ЃОРЃОВ“ ВО СЕЛО КАРАСЛАРИ',
                );
                assert.equal(
                    roadWorks.description,
                    'Реконструкцијата на улицата „Васил Ѓорѓов“ во с. Караслари започна на 15.11.2026 год. и ги вклучува асфалтирањето и хоризонталното бележење. Сообраќајот во зоната на работите е отежнат во периодот од 20.11.2026 до 25.11.2026 година.',
                );
                assert.doesNotMatch(
                    present(roadWorks.description),
                    /финансиски средства/iu,
                );
                assert.doesNotMatch(
                    present(roadWorks.description),
                    /континуирано вложува/iu,
                );
                assert.doesNotMatch(
                    present(roadWorks.description),
                    /ги замолува граѓаните/iu,
                );
            });
        });

        it('age-gates open-ended bans and undated notices at their TTL boundaries', async () => {
            await withFrozenClock(frozenNow, async () => {
                const makePost = (
                    id: number,
                    dateGmt: string,
                    body: string,
                ) => ({
                    id,
                    date: dateGmt,
                    date_gmt: dateGmt,
                    link: `https://www.veles.gov.mk/ttl-${id}/`,
                    title: { rendered: 'ИЗВЕСТУВАЊЕ' },
                    content: { rendered: body },
                });
                const banBody =
                    '<p>Информираме дека водата не е за пиење сè до укинување на забраната поради хидрантска интервенција во с. Раштани. Со почит, Општина Велес</p>';
                const undatedWaterBody =
                    '<p>Поради реконструкција на водоводната мрежа на ул. Јане Сандански, водоснабдувањето ќе биде отежнато.</p>';
                const undatedRoadBody =
                    '<p>Започнаа градежни активности на улица Гоце Делчев и сообраќајот ќе биде отежнат во зоната на работите.</p>';

                const banAtEdge = at(
                    await strategy.parse([
                        makePost(5111, '2026-11-04T12:00:00', banBody),
                    ]),
                    0,
                );
                assert.equal(banAtEdge.status, 'ongoing');
                assert.equal(banAtEdge.endsAt, null);

                const banPastEdge = at(
                    await strategy.parse([
                        makePost(5112, '2026-11-04T11:59:59.999', banBody),
                    ]),
                    0,
                );
                assert.equal(banPastEdge.status, 'ended');
                assert.equal(banPastEdge.endsAt, null);

                const waterAtEdge = at(
                    await strategy.parse([
                        makePost(5113, '2026-11-15T12:00:00', undatedWaterBody),
                    ]),
                    0,
                );
                assert.equal(waterAtEdge.status, 'ongoing');
                assert.equal(waterAtEdge.endsAt, null);

                const waterPastEdge = at(
                    await strategy.parse([
                        makePost(
                            5114,
                            '2026-11-15T11:59:59.999',
                            undatedWaterBody,
                        ),
                    ]),
                    0,
                );
                assert.equal(waterPastEdge.status, 'ended');
                assert.equal(waterPastEdge.endsAt, null);

                const roadAtEdge = at(
                    await strategy.parse([
                        makePost(5115, '2026-11-11T12:00:00', undatedRoadBody),
                    ]),
                    0,
                );
                assert.equal(roadAtEdge.status, 'ongoing');
                assert.equal(roadAtEdge.endsAt, null);

                const roadPastEdge = at(
                    await strategy.parse([
                        makePost(
                            5116,
                            '2026-11-11T11:59:59.999',
                            undatedRoadBody,
                        ),
                    ]),
                    0,
                );
                assert.equal(roadPastEdge.status, 'ended');
                assert.equal(roadPastEdge.endsAt, null);
            });
        });
    });
});

describe('OpstinaDebrcaStrategy', () => {
    const strategy = new OpstinaDebrcaStrategy(
        'https://debrca.test/wp-json/wp/v2/posts',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([debrcaPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: provider error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('maps turbidity and do-not-drink warnings onto ongoing open-ended reports', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    debrcaPost,
                    {
                        id: 10306,
                        date: '2026-11-16T17:12:42',
                        date_gmt: '2026-11-16T15:12:42',
                        link: 'https://debrca.gov.mk/izvestuvanje-matnost-trebenishta/',
                        title: {
                            rendered:
                                'Известување Поради појава на матност во водоводната мрежа во с.Требеништа водата да не се користи за пиење до стабилизирање на состојбата',
                        },
                        content: {
                            rendered:
                                '<p>Известување<br />\nПоради појава на матност во водоводната мрежа во с.Требеништа водата да не се користи за пиење до стабилизирање на состојбата.<br />\nЕкипите на Јп превземаат активности за детектирање на матноста за што се ангажирани надворешни стручни лица &#8211; хидроинжинери за проверка на состојбата на резервоарот, изворите и водоводната мрежа.<br />\nЗа наодите од стручниот извештај ќе биде објавено известување.</p>\n',
                        },
                    },
                    {
                        id: 10266,
                        date: '2026-11-15T14:33:52',
                        date_gmt: '2026-11-15T12:33:52',
                        link: 'https://debrca.gov.mk/izvestuvanje-belchishta/',
                        title: {
                            rendered:
                                'Известување до населени места Белчишта, Ботун, Лешани, Ново Село, Долно и Горно Средорече, Грко Поле',
                        },
                        content: {
                            rendered:
                                '<p><span data-olk-copy-source="MessageBody">Известување до населени места Белчишта, Ботун, Лешани, Ново Село, Долно и Горно Средорече, Грко поле дека поради дефект во централата и ископи со механизација кај централата Хец Песочан поради нивни активности, има заматеност на дел од изворите во водоснабдителниот систем Караорман. До стабилизирање на состојбата не се препорачува пиење на водата</span></p>\n',
                        },
                    },
                ]);
                assert.equal(parsed.length, 10);

                for (const report of parsed) {
                    assert.equal(report.source, 'opstina-debrca');
                    assert.equal(report.category, 'water');
                    assert.equal(report.municipalityCode, 'MK0030400');
                    assert.equal(report.status, 'ongoing');
                    assert.equal(report.endsAt, null);
                }
                assert.equal(
                    new Set(parsed.map((report) => report.externalId)).size,
                    parsed.length,
                );

                const turbidity = at(parsed, 0);
                assert.equal(turbidity.externalId.length, 32);
                assert.equal(
                    turbidity.externalId,
                    hashExternalId(10378, 'арбиново'),
                );
                assert.equal(
                    turbidity.title,
                    'Забрана за вода за пиење: Арбиново',
                );
                assert.equal(
                    turbidity.rawPayload.title,
                    'Известување до населени места Арбиново и Слатински Чифлик за заматеност за водата за пиење',
                );
                assert.equal(turbidity.locationLabel, 'Арбиново, Дебрца');
                assert.equal(
                    turbidity.startsAt?.toISOString(),
                    '2026-11-17T14:12:05.000Z',
                );
                assert.doesNotMatch(present(turbidity.description), /почит/iu);
                assert.doesNotMatch(present(turbidity.description), /ЈКП/iu);
                assert.deepEqual(Object.keys(turbidity.rawPayload).sort(), [
                    'date',
                    'dateGmt',
                    'link',
                    'postId',
                    'title',
                ]);

                const slatinskiChiflik = at(parsed, 1);
                assert.equal(
                    slatinskiChiflik.title,
                    'Забрана за вода за пиење: Слатински Чифлик',
                );
                assert.equal(
                    slatinskiChiflik.locationLabel,
                    'Слатински Чифлик, Дебрца',
                );
                assert.equal(
                    slatinskiChiflik.externalId,
                    hashExternalId(10378, 'слатински чифлик'),
                );
                assert.notEqual(
                    slatinskiChiflik.externalId,
                    turbidity.externalId,
                );

                const trebenishta = at(parsed, 2);
                assert.equal(trebenishta.externalId, hashExternalId(10306));
                assert.equal(
                    trebenishta.title,
                    'Забрана за вода за пиење: Требеништа',
                );
                assert.equal(trebenishta.locationLabel, 'Требеништа, Дебрца');
                assert.equal(
                    trebenishta.description,
                    'Известување Поради појава на матност во водоводната мрежа во с.Требеништа водата да не се користи за пиење до стабилизирање на состојбата.',
                );

                const belchishtaVillages = [
                    'Белчишта',
                    'Ботун',
                    'Лешани',
                    'Ново Село',
                    'Долно Средорече',
                    'Горно Средорече',
                    'Грко Поле',
                ];
                for (const [index, village] of belchishtaVillages.entries()) {
                    const row = at(parsed, 3 + index);
                    assert.equal(
                        row.title,
                        `Забрана за вода за пиење: ${village}`,
                    );
                    assert.equal(row.locationLabel, `${village}, Дебрца`);
                    assert.equal(
                        row.externalId,
                        hashExternalId(10266, village.toLowerCase()),
                    );
                }
            });
        });

        it('parses pump and pipe defect outages with village lists and cleans Outlook signatures', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 10298,
                        date: '2026-11-16T10:47:45',
                        date_gmt: '2026-11-16T08:47:45',
                        link: 'https://debrca.gov.mk/izvestuvanje-prekin-podmolje/',
                        title: {
                            rendered:
                                'Известување за прекин во водоснабдување поради дефект на водоводна пумпна станица Св.Еразмо',
                        },
                        content: {
                            rendered:
                                '<p>Се известуваат жителите на с.Подмоље, с.Оровник, с.Горенци, с.Требеништа и с.Волино дека поради дефект на водоводна цевка ф315 ќе има намален притисок и прекин на водоснабдувањето.</p>\n<p>&nbsp;</p>\n<p>&nbsp;</p>\n<p>Со почит,</p>\n<p>&nbsp;</p>\n<p>ЈКП Дебрца</p>\n',
                        },
                    },
                ]);
                assert.equal(parsed.length, 5);

                const outage = at(parsed, 0);
                assert.equal(outage.status, 'ongoing');
                assert.equal(outage.endsAt, null);
                assert.equal(
                    outage.title,
                    'Прекин во водоснабдувањето: Подмоље',
                );
                assert.equal(outage.locationLabel, 'Подмоље, Дебрца');
                assert.equal(
                    outage.externalId,
                    hashExternalId(10298, 'подмоље'),
                );
                assert.equal(
                    outage.description,
                    'Се известуваат жителите на с.Подмоље, с.Оровник, с.Горенци, с.Требеништа и с.Волино дека поради дефект на водоводна цевка ф315 ќе има намален притисок и прекин на водоснабдувањето.',
                );
                const outageVillages = [
                    'Подмоље',
                    'Оровник',
                    'Горенци',
                    'Требеништа',
                    'Волино',
                ];
                for (const [index, village] of outageVillages.entries()) {
                    const row = at(parsed, index);
                    assert.equal(
                        row.title,
                        `Прекин во водоснабдувањето: ${village}`,
                    );
                    assert.equal(row.locationLabel, `${village}, Дебрца`);
                    assert.equal(
                        row.externalId,
                        hashExternalId(10298, village.toLowerCase()),
                    );
                }
                assert.equal(
                    new Set(parsed.map((row) => row.externalId)).size,
                    parsed.length,
                );
            });
        });

        it('emits no standalone rows for water-safe lab verdicts even when they cite a date', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 10336,
                        date: '2026-10-30T13:46:08',
                        date_gmt: '2026-10-30T12:46:08',
                        link: 'https://debrca.gov.mk/soobshtenie-kvalitet-voda/',
                        title: {
                            rendered:
                                'Соопштение за испитување на квалитетот на водата од водоводните системи за селата Волино, Горенци, Мешеишта, Оровник, Подмоље и Требеништа',
                        },
                        content: {
                            rendered:
                                '<p>Врз основа на извршените испитувања на 29.10.2026 година на квалитетот на водата за пиење од водоводните системи во селата Волино, Горенци, Мешеишта, Оровник, Подмоље и Требеништа и добиените лабораториски резултати, констатирано е дека водата од наведените водоводни системи е <strong>здравствено исправна и безбедна за консумирање</strong>.</p>\n<p>Граѓаните од овие населени места можат слободно да ја користат водата за пиење и за секојдневните потреби.</p>\n<p>Прилог детални извештаи по населени места:</p>\n<p><a href="https://debrca.gov.mk/wp-content/uploads/2026/10/подмоље.pdf" target="_blank" rel="noopener">подмоље</a></p>\n<p style="text-align: right;">Општина Дебрца</p>\n',
                        },
                    },
                ]);
                assert.deepEqual(parsed, []);
            });
        });

        it('closes matching village bans with a newer water-safe lab verdict without emitting all-clear rows', async () => {
            await withFrozenClock(
                new Date('2026-11-20T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        {
                            id: 10378,
                            date: '2026-11-17T15:12:05',
                            date_gmt: '2026-11-17T14:12:05',
                            link: 'https://debrca.gov.mk/ban-arbinovo-volino-trebenishta/',
                            title: {
                                rendered:
                                    'Известување до населени места Арбиново, Волино и Требеништа за заматеност за водата за пиење',
                            },
                            content: {
                                rendered:
                                    '<p>Поради заматеност, водата да не се користи за пиење до стабилизирање на состојбата.</p><p>Прилог детални извештаи по населени места:</p><p><a href="https://debrca.gov.mk/wp-content/uploads/2026/11/arbinovo.pdf">arbinovo</a></p>',
                            },
                        },
                        {
                            id: 10390,
                            date: '2026-11-19T10:00:00',
                            date_gmt: '2026-11-19T09:00:00',
                            link: 'https://debrca.gov.mk/safe-volino-trebenishta/',
                            title: {
                                rendered:
                                    'Соопштение за испитување на квалитетот на водата за селата Волино и Требеништа',
                            },
                            content: {
                                rendered:
                                    '<p>Врз основа на испитувањата од 18.11.2026, водата е здравствено исправна и безбедна за пиење.</p>',
                            },
                        },
                    ]);
                    assert.equal(parsed.length, 3);

                    const arbinovo = at(parsed, 0);
                    assert.equal(arbinovo.locationLabel, 'Арбиново, Дебрца');
                    assert.equal(arbinovo.status, 'ongoing');
                    assert.equal(arbinovo.endsAt, null);
                    assert.doesNotMatch(
                        present(arbinovo.description),
                        /\.pdf/iu,
                    );
                    assert.doesNotMatch(
                        present(arbinovo.description),
                        /Прилог\s+детални\s+извештаи/iu,
                    );

                    for (const [index, village] of [
                        'Волино',
                        'Требеништа',
                    ].entries()) {
                        const row = at(parsed, 1 + index);
                        assert.equal(row.locationLabel, `${village}, Дебрца`);
                        assert.equal(row.status, 'ended');
                        assert.equal(
                            row.endsAt?.toISOString(),
                            '2026-11-19T09:00:00.000Z',
                        );
                    }
                },
            );
        });

        it('closes village bans with a newer municipality-wide verdict, ignores older verdicts, and stays ban-dominant on mixed text', async () => {
            await withFrozenClock(
                new Date('2026-11-20T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        {
                            id: 10401,
                            date: '2026-11-15T10:00:00',
                            date_gmt: '2026-11-15T09:00:00',
                            link: 'https://debrca.gov.mk/old-all-clear/',
                            title: {
                                rendered: 'Соопштение за квалитетот на водата',
                            },
                            content: {
                                rendered:
                                    '<p>Водата во општината е здравствено исправна.</p>',
                            },
                        },
                        {
                            id: 10402,
                            date: '2026-11-17T10:00:00',
                            date_gmt: '2026-11-17T09:00:00',
                            link: 'https://debrca.gov.mk/ban-mixed/',
                            title: {
                                rendered:
                                    'Известување за заматеност во с.Волино',
                            },
                            content: {
                                rendered:
                                    '<p>Водата од главниот систем е здравствено исправна, но водата во с.Волино да не се користи за пиење до стабилизирање на состојбата.</p>',
                            },
                        },
                    ]);
                    assert.equal(parsed.length, 1);
                    assert.equal(at(parsed, 0).status, 'ongoing');
                    assert.equal(at(parsed, 0).endsAt, null);

                    const closed = await strategy.parse([
                        {
                            id: 10402,
                            date: '2026-11-17T10:00:00',
                            date_gmt: '2026-11-17T09:00:00',
                            link: 'https://debrca.gov.mk/ban-mixed/',
                            title: {
                                rendered:
                                    'Известување за заматеност во с.Волино',
                            },
                            content: {
                                rendered:
                                    '<p>Поради заматеност, водата во с.Волино да не се користи за пиење до стабилизирање на состојбата.</p>',
                            },
                        },
                        {
                            id: 10403,
                            date: '2026-11-18T10:00:00',
                            date_gmt: '2026-11-18T09:00:00',
                            link: 'https://debrca.gov.mk/muni-all-clear/',
                            title: {
                                rendered: 'Соопштение за квалитетот на водата',
                            },
                            content: {
                                rendered:
                                    '<p>Водата во општината е здравствено исправна.</p>',
                            },
                        },
                    ]);
                    assert.equal(closed.length, 1);
                    assert.equal(at(closed, 0).status, 'ended');
                    assert.equal(
                        at(closed, 0).endsAt?.toISOString(),
                        '2026-11-18T09:00:00.000Z',
                    );
                },
            );
        });

        it('parses explicit body dates into real windows with derived statuses', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 10200,
                        date: '2026-11-05T09:00:00',
                        date_gmt: '2026-11-05T08:00:00',
                        link: 'https://debrca.gov.mk/prekin-mesheishta/',
                        title: { rendered: 'Известување за саниран дефект' },
                        content: {
                            rendered:
                                '<p>Прекинот во водоснабдувањето за жителите на с.Мешеишта на ден 05.11.2026 година од 08:00 до 14:00 часот е отстранет.</p>\n',
                        },
                    },
                    {
                        id: 10201,
                        date: '2026-10-20T09:00:00',
                        date_gmt: '2026-10-20T07:00:00',
                        link: 'https://debrca.gov.mk/matnost-zlesti/',
                        title: {
                            rendered: 'Известување за заматеност на водата',
                        },
                        content: {
                            rendered:
                                '<p>ВО ПЕРИОДОТ ОД 20.10.2026 ДО 25.10.2026 година жителите на с.Злести не смеат да ја користат водата за пиење поради заматеност.</p>\n',
                        },
                    },
                    {
                        id: 10202,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://debrca.gov.mk/najava-prekin-pesochan/',
                        title: {
                            rendered: 'Најава на прекин во водоснабдувањето',
                        },
                        content: {
                            rendered:
                                '<p>Прекин во водоснабдувањето за жителите на с.Песочан на ден 20.11.2026 од 08:00 до 12:00 часот.</p>\n',
                        },
                    },
                ]);
                assert.equal(parsed.length, 3);

                const singleDay = at(parsed, 0);
                assert.equal(singleDay.status, 'ended');
                assert.equal(
                    singleDay.startsAt?.toISOString(),
                    '2026-11-05T07:00:00.000Z',
                );
                assert.equal(
                    singleDay.endsAt?.toISOString(),
                    '2026-11-05T13:00:00.000Z',
                );
                assert.equal(singleDay.locationLabel, 'Мешеишта, Дебрца');

                const period = at(parsed, 1);
                assert.equal(period.status, 'ended');
                assert.equal(
                    period.startsAt?.toISOString(),
                    '2026-10-19T22:00:00.000Z',
                );
                assert.equal(
                    period.endsAt?.toISOString(),
                    '2026-10-25T22:59:59.999Z',
                );
                assert.equal(period.locationLabel, 'Злести, Дебрца');

                const upcoming = at(parsed, 2);
                assert.equal(upcoming.status, 'scheduled');
                assert.equal(
                    upcoming.startsAt?.toISOString(),
                    '2026-11-20T07:00:00.000Z',
                );
                assert.equal(
                    upcoming.endsAt?.toISOString(),
                    '2026-11-20T11:00:00.000Z',
                );
                assert.equal(upcoming.locationLabel, 'Песочан, Дебрца');
            });
        });

        it('skips waste collection, fire appeals, and PR/governance noise', async () => {
            await withFrozenClock(frozenNow, async () => {
                const noisePosts = [
                    {
                        id: 10243,
                        date: '2026-09-09T08:59:21',
                        date_gmt: '2026-09-09T06:59:21',
                        link: 'https://debrca.gov.mk/kanti-za-odpad/',
                        title: {
                            rendered:
                                'Набавени 250 канти за комунален отпад со волумен 240л',
                        },
                        content: {
                            rendered:
                                '<p>Денес до општина Дебрца се доставени 250 канти со зафатнина од 240 литри, наменети за чистење на водоводните шахти.</p>\n',
                        },
                    },
                    {
                        id: 10325,
                        date: '2026-10-19T08:55:44',
                        date_gmt: '2026-10-19T06:55:44',
                        link: 'https://debrca.gov.mk/apel-požari/',
                        title: {
                            rendered:
                                'ОТВОРЕН АПЕЛ И СООПШТЕНИЕ ДО ЈАВНОСТА ПОРАДИ ОПАСНОСТА ОД ПОЖАРИ',
                        },
                        content: {
                            rendered:
                                '<p>Противпожарните екипи дејствуваат крај водоводните инсталации за да ги заштитат изворите.</p>\n',
                        },
                    },
                    {
                        id: 10294,
                        date: '2026-10-05T09:10:24',
                        date_gmt: '2026-10-05T07:10:24',
                        link: 'https://debrca.gov.mk/javen-povik-upraven-odbor/',
                        title: {
                            rendered:
                                'ЈАВЕН ПОВИК за избор на членови на Управен одбор на ЈПКД „Дебрца“ с.Белчишта',
                        },
                        content: {
                            rendered:
                                '<p>Советот на општина Дебрца објавува јавен повик за избор на членови на Управен одбор, задолжен и за водоводните системи.</p>\n',
                        },
                    },
                    {
                        id: 9461,
                        date: '2026-08-04T15:03:35',
                        date_gmt: '2026-08-04T13:03:35',
                        link: 'https://debrca.gov.mk/novo-komunalno-vozilo/',
                        title: {
                            rendered: 'Набавено целосно ново комунално возило',
                        },
                        content: {
                            rendered:
                                '<p>Возилото ќе служи за одржување на водоснабдителните системи во општината.</p>\n',
                        },
                    },
                    {
                        id: 9400,
                        date: '2026-08-04T14:50:00',
                        date_gmt: '2026-08-04T12:50:00',
                        link: 'https://debrca.gov.mk/nov-traktor/',
                        title: {
                            rendered: 'Набавен нов трактор за комунални работи',
                        },
                        content: {
                            rendered:
                                '<p>Тракторот ќе се користи за одржување на водоснабдителните системи.</p>\n',
                        },
                    },
                    {
                        id: 10309,
                        date: '2026-10-15T07:50:29',
                        date_gmt: '2026-10-15T05:50:29',
                        link: 'https://debrca.gov.mk/raschistuvanje-kanali/',
                        title: {
                            rendered:
                                'Интензивно се расчистуваат каналите, речните корита во општина Дебрца',
                        },
                        content: {
                            rendered:
                                '<p>Во цела општина ги чистиме каналите крај водоводната мрежа.</p>\n',
                        },
                    },
                    {
                        id: 9386,
                        date: '2026-08-04T14:45:51',
                        date_gmt: '2026-08-04T12:45:51',
                        link: 'https://debrca.gov.mk/mashina-kanalizacija/',
                        title: {
                            rendered:
                                'Набавена нова машина за чистење на канализациони системи',
                        },
                        content: {
                            rendered:
                                '<p>Машината е наменета за чистење и одржување на канализационите системи и водоводните шахти.</p>\n',
                        },
                    },
                ];

                assert.deepEqual(await strategy.parse(noisePosts), []);
            });
        });

        it('cleans Outlook entities, strips signatures, and falls back to a municipality-wide label', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 10260,
                        date: '2026-11-18T09:00:00',
                        date_gmt: '2026-11-18T08:00:00',
                        link: 'https://debrca.gov.mk/defekt-cevka/',
                        title: {
                            rendered: 'Известување за намален притисок',
                        },
                        content: {
                            rendered:
                                '<p>Поради дефект на водоводната цевка &#8211; ф315 ќе има намален притисок во поголемиот дел од општината.</p>\n<p>&nbsp;</p>\n<p>Со Почит,</p>\n<p>&nbsp;</p>\n<p>ЈКП ДЕБРЦА</p>\n',
                        },
                    },
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(
                    report.title,
                    'Прекин во водоснабдувањето: Дебрца',
                );
                assert.equal(report.locationLabel, 'Дебрца');
                assert.equal(report.status, 'ongoing');
                assert.equal(report.endsAt, null);
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-11-18T08:00:00.000Z',
                );
                assert.match(present(report.description), /цевка – ф315/);
                assert.doesNotMatch(present(report.description), /ЈКП/iu);
            });
        });

        it('keeps open-ended bans ongoing at exactly 14d and ends them at 14d + 1ms', async () => {
            await withFrozenClock(frozenNow, async () => {
                const atTtl = await strategy.parse([
                    {
                        id: 10350,
                        date: '2026-11-04T14:00:00',
                        date_gmt: '2026-11-04T12:00:00',
                        link: 'https://debrca.gov.mk/matnost-grko-pole-ban/',
                        title: {
                            rendered:
                                'Известување водата да не се користи за пиење до стабилизирање на состојбата',
                        },
                        content: {
                            rendered:
                                '<p>Поради заматеност на водата, водата да не се користи за пиење до стабилизирање на состојбата.</p>\n',
                        },
                    },
                ]);
                assert.equal(at(atTtl, 0).status, 'ongoing');

                const pastTtl = await strategy.parse([
                    {
                        id: 10351,
                        date: '2026-11-04T13:59:59.999',
                        date_gmt: '2026-11-04T11:59:59.999',
                        link: 'https://debrca.gov.mk/matnost-grko-pole-ban-2/',
                        title: {
                            rendered:
                                'Известување водата да не се користи за пиење до стабилизирање на состојбата',
                        },
                        content: {
                            rendered:
                                '<p>Поради заматеност на водата, водата да не се користи за пиење до стабилизирање на состојбата.</p>\n',
                        },
                    },
                ]);
                const report = at(pastTtl, 0);
                assert.equal(report.status, 'ended');
                assert.equal(report.endsAt, null);
            });
        });

        it('keeps undated water outages ongoing at exactly 3d and ends them at 3d + 1ms', async () => {
            await withFrozenClock(frozenNow, async () => {
                const atTtl = await strategy.parse([
                    {
                        id: 10352,
                        date: '2026-11-15T14:00:00',
                        date_gmt: '2026-11-15T12:00:00',
                        link: 'https://debrca.gov.mk/prekin-volino-ban/',
                        title: {
                            rendered:
                                'Известување за намален притисок и прекин на водоснабдувањето',
                        },
                        content: {
                            rendered:
                                '<p>Поради дефект на водоводна цевка ќе има намален притисок и прекин на водоснабдувањето.</p>\n',
                        },
                    },
                ]);
                assert.equal(at(atTtl, 0).status, 'ongoing');

                const pastTtl = await strategy.parse([
                    {
                        id: 10353,
                        date: '2026-11-15T13:59:59.999',
                        date_gmt: '2026-11-15T11:59:59.999',
                        link: 'https://debrca.gov.mk/prekin-volino-ban-2/',
                        title: {
                            rendered:
                                'Известување за намален притисок и прекин на водоснабдувањето',
                        },
                        content: {
                            rendered:
                                '<p>Поради дефект на водоводна цевка ќе има намален притисок и прекин на водоснабдувањето.</p>\n',
                        },
                    },
                ]);
                const report = at(pastTtl, 0);
                assert.equal(report.status, 'ended');
                assert.equal(report.endsAt, null);
            });
        });
    });
});

describe('MeteoalarmStrategy', () => {
    const strategy = new MeteoalarmStrategy(
        'http://meteoalarm.test',
        '*/15 * * * *',
        resolver,
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse({ warnings: [alert] }),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: provider error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('ignores ?????? strings, maps awareness params, and fans out NUTS3 regions via resolveRegion', async () => {
            await withFrozenClock(frozenNow, async () => {
                const now = Date.now();
                const raw = [
                    {
                        uuid: 'u-1',
                        alert: {
                            identifier: 'ALERT-1',
                            sender: 'uhmr@meteo.gov.mk',
                            sent: new Date(now - 600_000),
                            status: 'Actual',
                            msgType: 'Alert',
                            info: [
                                {
                                    language: 'en-GB',
                                    category: ['Met'],
                                    event: 'Thunderstorm',
                                    responseType: ['Monitor'],
                                    onset: new Date(now - 300_000),
                                    expires: new Date(now + 3600_000),
                                    parameter: [
                                        {
                                            valueName: 'awareness_level',
                                            value: '2; yellow; Moderate',
                                        },
                                        {
                                            valueName: 'awareness_type',
                                            value: '3; Thunderstorm',
                                        },
                                    ],
                                    area: [
                                        {
                                            areaDesc: 'Skopje region',
                                            geocode: [
                                                {
                                                    valueName: 'NUTS3',
                                                    value: 'MK008',
                                                },
                                            ],
                                        },
                                    ],
                                },
                                {
                                    language: 'mk-MKD',
                                    category: ['Met'],
                                    event: 'Thunderstorm',
                                    responseType: ['Monitor'],
                                    headline: '??????',
                                    description: '??????',
                                    parameter: [],
                                    area: [
                                        {
                                            areaDesc: 'Skopje region',
                                            geocode: [],
                                        },
                                    ],
                                },
                            ],
                        },
                    },
                ];

                const parsed = await strategy.parse(raw);
                // MK008 fans out into Аеродром (MK0080901) and Гази Баба (MK0080904)
                assert.equal(parsed.length, 2);

                const firstAlert = at(parsed, 0);
                assert.match(firstAlert.externalId, /^[0-9a-f]{32}$/);
                assert.equal(firstAlert.locationLabel, 'Аеродром');
                assert.equal(firstAlert.title, 'Грмежи и невреме: Аеродром');
                assert.equal(firstAlert.status, 'ongoing');
                assert.doesNotMatch(present(firstAlert.description), /\?\?\?/);

                const secondAlert = at(parsed, 1);
                assert.match(secondAlert.externalId, /^[0-9a-f]{32}$/);
                assert.equal(secondAlert.locationLabel, 'Гази Баба');
                assert.equal(secondAlert.title, 'Грмежи и невреме: Гази Баба');

                const rePushed = await strategy.parse([
                    at(raw, 0),
                    {
                        uuid: 'u-2',
                        alert: { ...at(raw, 0).alert, identifier: 'ALERT-2' },
                    },
                ]);
                assert.equal(rePushed.length, 4);
                assert.equal(at(rePushed, 0).externalId, firstAlert.externalId);
                assert.equal(
                    at(rePushed, 1).externalId,
                    secondAlert.externalId,
                );
                assert.equal(at(rePushed, 2).externalId, firstAlert.externalId);
                assert.equal(
                    at(rePushed, 3).externalId,
                    secondAlert.externalId,
                );

                const ignored = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: { ...at(raw, 0).alert, status: 'Test' },
                    },
                ]);
                assert.deepEqual(ignored, []);

                const scheduled = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: {
                            ...at(raw, 0).alert,
                            info: [
                                {
                                    ...at(at(raw, 0).alert.info, 0),
                                    onset: new Date(Date.now() + 3600_000),
                                    expires: new Date(Date.now() + 7200_000),
                                },
                            ],
                        },
                    },
                ]);
                assert.equal(at(scheduled, 0).status, 'scheduled');

                const canceled = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: { ...at(raw, 0).alert, msgType: 'Cancel' },
                    },
                ]);
                assert.equal(at(canceled, 0).status, 'ended');

                const expired = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: {
                            ...at(raw, 0).alert,
                            info: [
                                {
                                    ...at(at(raw, 0).alert.info, 0),
                                    onset: new Date(Date.now() - 7200_000),
                                    expires: new Date(Date.now() - 3600_000),
                                },
                            ],
                        },
                    },
                ]);
                assert.equal(at(expired, 0).status, 'ended');

                const green = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: {
                            ...at(raw, 0).alert,
                            info: [
                                {
                                    ...at(at(raw, 0).alert.info, 0),
                                    parameter: [
                                        {
                                            valueName: 'awareness_level',
                                            value: '1; green; Green',
                                        },
                                    ],
                                },
                            ],
                        },
                    },
                ]);
                assert.equal(at(green, 0).status, 'omitted');

                const fallbackInfo = at(at(raw, 0).alert.info, 1);
                const infoFallback = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: {
                            ...at(raw, 0).alert,
                            info: [fallbackInfo],
                        },
                    },
                ]);
                assert.equal(
                    at(infoFallback, 0).startsAt?.getTime(),
                    now - 600_000,
                );
                assert.match(at(infoFallback, 0).externalId, /^[0-9a-f]{32}$/);

                const validMacedonianText = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: {
                            ...at(raw, 0).alert,
                            info: [
                                at(at(raw, 0).alert.info, 0),
                                {
                                    ...fallbackInfo,
                                    description: 'Внимавајте на силен ветер.',
                                },
                            ],
                        },
                    },
                ]);
                assert.match(
                    present(at(validMacedonianText, 0).description),
                    /Внимавајте на силен ветер\./,
                );

                const validTextWithoutPeriod = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: {
                            ...at(raw, 0).alert,
                            info: [
                                at(at(raw, 0).alert.info, 0),
                                {
                                    ...fallbackInfo,
                                    description: 'Внимавајте на силен ветер',
                                },
                            ],
                        },
                    },
                ]);
                assert.match(
                    present(at(validTextWithoutPeriod, 0).description),
                    /Внимавајте на силен ветер\./,
                );

                const baseEnglishInfo = at(at(raw, 0).alert.info, 0);
                const { onset: _onset, ...withoutOnset } = baseEnglishInfo;
                const effectiveTime = new Date(Date.now() + 3600_000);
                const effectiveFallback = await strategy.parse([
                    {
                        ...at(raw, 0),
                        alert: {
                            ...at(raw, 0).alert,
                            info: [
                                {
                                    ...withoutOnset,
                                    effective: effectiveTime,
                                    expires: new Date(
                                        effectiveTime.getTime() - 1,
                                    ),
                                },
                            ],
                        },
                    },
                ]);
                assert.equal(
                    at(effectiveFallback, 0).startsAt?.getTime(),
                    effectiveTime.getTime(),
                );
                assert.equal(at(effectiveFallback, 0).endsAt, null);

                for (const [levelCode, expectedColor] of [
                    ['3', 'портокалово'],
                    ['4', 'црвено'],
                ] as const) {
                    const coloredAlert = await strategy.parse([
                        {
                            ...at(raw, 0),
                            alert: {
                                ...at(raw, 0).alert,
                                info: [
                                    {
                                        ...baseEnglishInfo,
                                        parameter: [
                                            {
                                                valueName: 'awareness_level',
                                                value: `${levelCode}; color; label`,
                                            },
                                            {
                                                valueName: 'awareness_type',
                                                value: '4; Fog',
                                            },
                                        ],
                                    },
                                ],
                            },
                        },
                    ]);
                    assert.ok(
                        at(coloredAlert, 0).title.startsWith('Густа магла'),
                    );
                    assert.match(
                        present(at(coloredAlert, 0).description),
                        new RegExp(expectedColor),
                    );
                }

                const fallbackTranslations = [
                    ['Strong wind', 'Силен ветер'],
                    ['Heavy rain', 'Обилни врнежи од дожд'],
                    ['Snow and ice', 'Снег и голомразица'],
                    ['Dense fog', 'Густа магла'],
                    ['High temperature', 'Високи температури'],
                    ['Low temperature', 'Ниски температури'],
                    ['Flood', 'Опасност од поплави'],
                    ['Forest fire', 'Опасност од шумски пожари'],
                    ['Other hazard', 'Метеоролошко предупредување'],
                ] as const;
                for (const [eventName, expectedTitle] of fallbackTranslations) {
                    const translated = await strategy.parse([
                        {
                            ...at(raw, 0),
                            alert: {
                                ...at(raw, 0).alert,
                                info: [
                                    {
                                        ...at(at(raw, 0).alert.info, 0),
                                        event: eventName,
                                        parameter: [],
                                    },
                                ],
                            },
                        },
                    ]);
                    assert.ok(
                        at(translated, 0).title.startsWith(expectedTitle),
                    );
                }
            });
        });
    });
});

describe('OpstinaIlindenStrategy', () => {
    const strategy = new OpstinaIlindenStrategy(
        'https://ilinden.test/wp-json/wp/v2/posts',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    const water3553 = {
        id: 3553,
        date: '2026-07-29T13:21:28',
        date_gmt: '2026-07-29T11:21:28',
        link: 'https://ilinden.gov.mk/izvestuvanje-3553/',
        title: {
            rendered: 'ИЗВЕСТУВАЊЕ  ЗА ПРЕКИН НА ВОДОСНАБДУВАЊЕТО',
        },
        content: {
            rendered:
                '<p>Се известуваат граѓаните од населените места Миладиновци, Бујковци, Текија и Дељадровци дека на ден 30.07.2026 година (четврток), во периодот од 05:00 до 20:00 часот, ќе останат без вода за пиење поради дислокација на дел од главниот цевковод на водоводниот систем ОКТА, која ќе ја изведува фирмата Жикол ДООЕЛ заради проширување на наплатната рампа „Миладиновци“ од страна на Јавното претпријатие за државни патишта.</p>',
        },
    };

    const road4244 = {
        id: 4244,
        date: '2026-09-30T15:51:45',
        date_gmt: '2026-09-30T13:51:45',
        link: 'https://ilinden.gov.mk/izvestuvanje-4244/',
        title: {
            rendered:
                'Известување за поставување втор асфалтен слој на улица „9“',
        },
        content: {
            rendered:
                '<p>Ве известуваме дека почнувајќи од утре 01.10.2026 година ( четврток ) и во наредните денови петок и сабота, со почеток од 9 часот ќе се изведуваат градежни работи за поставување на втор слој асфалт на улица „9“ на потегот од Халк банка до кружниот тек во Илинден.</p>\n<p><!--more--></p>\n<p>За таа цел улицата ќе биде етапно затворена за сообраќај и ќе има поставено сообраќајна сигнализација за пренасочување на сообраќајот кон алтернативни улици.</p>',
        },
    };

    const makePost = (id: number, title: string, body: string) => ({
        id,
        date: '2026-11-18T09:00:00',
        date_gmt: '2026-11-18T08:00:00',
        link: `https://ilinden.gov.mk/post-${id}/`,
        title: { rendered: title },
        content: { rendered: body },
    });

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([ilindenPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('maps post 3785 onto a full-day ended water report', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([ilindenPost]);
                assert.equal(parsed.length, 2);

                const report = at(parsed, 0);
                assert.equal(report.source, 'opstina-ilinden');
                assert.equal(report.category, 'water');
                assert.equal(report.status, 'ended');
                assert.equal(report.municipalityCode, 'MK0080700');
                assert.equal(report.locationLabel, 'Илинден');
                assert.equal(
                    report.title,
                    'Прекин во водоснабдувањето: Илинден',
                );
                assert.equal(
                    report.rawPayload.title,
                    'ИЗВЕСТУВАЊЕ ЗА ПРЕКИН ВО ВОДОСНАБДУВАЊЕ',
                );
                assert.equal(
                    report.externalId,
                    hashExternalId(3785, 'илинден'),
                );
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-08-18T22:00:00.000Z',
                );
                assert.equal(
                    report.endsAt?.toISOString(),
                    '2026-08-19T21:59:59.999Z',
                );

                const pustaKula = at(parsed, 1);
                assert.equal(pustaKula.locationLabel, 'Пуста Кула, Илинден');
                assert.equal(
                    pustaKula.title,
                    'Прекин во водоснабдувањето: Пуста Кула',
                );
                assert.equal(
                    pustaKula.externalId,
                    hashExternalId(3785, 'пуста кула'),
                );
                assert.notEqual(pustaKula.externalId, report.externalId);
            });
        });

        it('parses a timed single-day window and fans out a settlement list', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([water3553]);
                assert.equal(parsed.length, 4);
                const villages = [
                    'Миладиновци',
                    'Бујковци',
                    'Текија',
                    'Дељадровци',
                ];
                for (const [index, village] of villages.entries()) {
                    const row = at(parsed, index);
                    assert.equal(row.status, 'ended');
                    assert.equal(row.locationLabel, `${village}, Илинден`);
                    assert.equal(
                        row.title,
                        `Прекин во водоснабдувањето: ${village}`,
                    );
                    assert.equal(
                        row.externalId,
                        hashExternalId(3553, village.toLowerCase()),
                    );
                    assert.equal(
                        row.startsAt?.toISOString(),
                        '2026-07-30T03:00:00.000Z',
                    );
                    assert.equal(
                        row.endsAt?.toISOString(),
                        '2026-07-30T18:00:00.000Z',
                    );
                }
                assert.equal(
                    new Set(parsed.map((row) => row.externalId)).size,
                    parsed.length,
                );
            });
        });

        it('spans the weekday tail after "наредните денови" for road works', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([road4244]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.source, 'opstina-ilinden');
                assert.equal(report.category, 'road');
                assert.equal(report.status, 'ended');
                assert.equal(report.locationLabel, 'Илинден');
                assert.equal(report.title, 'Реконструкција на улица: Илинден');
                assert.equal(report.externalId, hashExternalId(4244));
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-09-30T22:00:00.000Z',
                );
                assert.equal(
                    report.endsAt?.toISOString(),
                    '2026-10-03T21:59:59.999Z',
                );
            });
        });

        it('marks future-dated water notices as scheduled', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        9001,
                        'ИЗВЕСТУВАЊЕ ЗА ПРЕКИН ВО ВОДОСНАБДУВАЊЕ',
                        '<p>Корисниците во н.м.Илинден на ден 25.12.2026 година ќе останат без вода.</p>',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'scheduled');
                assert.equal(report.locationLabel, 'Илинден');
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-12-24T23:00:00.000Z',
                );
            });
        });

        it('skips municipal noise in both category instances', async () => {
            await withFrozenClock(frozenNow, async () => {
                const noisePosts = [
                    makePost(
                        3901,
                        'Известување – терестично прскање против комарци',
                        '<p>Ќе се изврши прскање против комарци на ден 02.09.2026 год.</p>',
                    ),
                    makePost(
                        3590,
                        'Известување &#8211; терестично прскање против комарци',
                        '<p>Ќе се изврши прскање против комарци на ден 06.08.2026 год.</p>',
                    ),
                    makePost(
                        4520,
                        'Граѓаните на Илинден активно вклучени во креирањето на Буџетот за 2027 година',
                        '<p>Општина Илинден го подготвува буџетот.</p>',
                    ),
                    makePost(
                        4410,
                        'Општина Илинден со нов ГИС портал',
                        '<p>Порталот е достапен онлајн.</p>',
                    ),
                    makePost(
                        3717,
                        'ОБЈАВА за отуѓување на градежно земјиште',
                        '<p>Објавата е достапна во прилог.</p>',
                    ),
                    makePost(
                        2843,
                        'ЈАВЕН ПОВИК ЗА ДОСТАВА НА ПОНУДИ',
                        '<p>Општина Илинден објавува јавен повик.</p>',
                    ),
                    makePost(
                        3079,
                        'ИЗВЕСТУВАЊЕ',
                        '<p>Јавниот повик за субвенционирање на инвертер клими се затвора.</p>',
                    ),
                    makePost(
                        3541,
                        'И годинава најуспешните спортисти ќе добијат финансиска поддршка',
                        '<p>Општина Илинден објави јавен повик за спортисти.</p>',
                    ),
                    makePost(
                        2676,
                        'Општина Илинден објавува повик за членови на Локално собрание за млади',
                        '<p>Рокот за аплицирање е отворен.</p>',
                    ),
                    makePost(
                        2383,
                        'Во петок ќе се одржи крводарителна акција',
                        '<p>Акцијата ќе се одржи во Домот на култура.</p>',
                    ),
                    makePost(
                        2578,
                        'Потпишан меморандум за одржување на регионален економски саем',
                        '<p>Меморандумот е потпишан.</p>',
                    ),
                    makePost(
                        2542,
                        'Општина Илинден објавува повик за доставување идеи, предлози и иницијативи',
                        '<p>Предлозите се доставуваат писмено.</p>',
                    ),
                ];

                assert.deepEqual(await strategy.parse(noisePosts), []);
            });
        });

        it('emits both a water and a road report from one payload', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([ilindenPost, road4244]);
                assert.equal(parsed.length, 3);

                const water = at(parsed, 0);
                assert.equal(water.source, 'opstina-ilinden');
                assert.equal(water.category, 'water');

                const road = at(parsed, 2);
                assert.equal(road.source, 'opstina-ilinden');
                assert.equal(road.category, 'road');
            });
        });

        it('age-gates undated notices at their category TTL boundaries', async () => {
            await withFrozenClock(frozenNow, async () => {
                const undatedWaterTitle =
                    'ИЗВЕСТУВАЊЕ ЗА ПРЕКИН ВО ВОДОСНАБДУВАЊЕ';
                const undatedWaterBody =
                    '<p>Поради дефект на главниот цевковод, корисниците во н.м.Илинден остануваат без вода.</p>';
                const undatedRoadTitle =
                    'Известување за реконструкција на улица';
                const undatedRoadBody =
                    '<p>Сообраќајот е отежнат поради градежни работи.</p>';

                const waterAtEdge = at(
                    await strategy.parse([
                        {
                            ...makePost(
                                9101,
                                undatedWaterTitle,
                                undatedWaterBody,
                            ),
                            date: '2026-11-15T12:00:00',
                            date_gmt: '2026-11-15T12:00:00',
                        },
                    ]),
                    0,
                );
                assert.equal(waterAtEdge.status, 'ongoing');
                assert.equal(waterAtEdge.endsAt, null);

                const waterPastEdge = at(
                    await strategy.parse([
                        {
                            ...makePost(
                                9102,
                                undatedWaterTitle,
                                undatedWaterBody,
                            ),
                            date: '2026-11-15T11:59:59.999',
                            date_gmt: '2026-11-15T11:59:59.999',
                        },
                    ]),
                    0,
                );
                assert.equal(waterPastEdge.status, 'ended');
                assert.equal(waterPastEdge.endsAt, null);

                const roadAtEdge = at(
                    await strategy.parse([
                        {
                            ...makePost(
                                9103,
                                undatedRoadTitle,
                                undatedRoadBody,
                            ),
                            date: '2026-11-11T12:00:00',
                            date_gmt: '2026-11-11T12:00:00',
                        },
                    ]),
                    0,
                );
                assert.equal(roadAtEdge.status, 'ongoing');
                assert.equal(roadAtEdge.endsAt, null);

                const roadPastEdge = at(
                    await strategy.parse([
                        {
                            ...makePost(
                                9104,
                                undatedRoadTitle,
                                undatedRoadBody,
                            ),
                            date: '2026-11-11T11:59:59.999',
                            date_gmt: '2026-11-11T11:59:59.999',
                        },
                    ]),
                    0,
                );
                assert.equal(roadPastEdge.status, 'ended');
                assert.equal(roadPastEdge.endsAt, null);
            });
        });

        it('strips HTML artifacts and caps descriptions at two sentences', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        ...road4244,
                        content: {
                            rendered:
                                '<p>Поради&nbsp;работи&nbsp;на улицата сообраќајот е отежнат.\u00a0Екипите работат во наредните денови петок и сабота.</p>\n<p><!--more--></p>\n<p>Трета реченица што не треба да се појави.</p>',
                        },
                    },
                ]);
                assert.equal(parsed.length, 1);

                const description = present(at(parsed, 0).description);
                assert.doesNotMatch(description, /more/u);
                assert.doesNotMatch(description, /\u00a0/u);
                assert.doesNotMatch(description, /&nbsp;/u);
                assert.doesNotMatch(description, /Трета реченица/u);
                assert.ok(description.endsWith('.'));
                assert.ok(description.split(/(?<=[.!?])\s+/u).length <= 2);
            });
        });
    });
});

describe('OpstinaOhridStrategy', () => {
    const strategy = new OpstinaOhridStrategy(
        'https://ohrid.test/wp-json/wp/v2/posts?categories=10',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    const makePost = (
        id: number,
        title: string,
        body: string,
        dateGmt = '2026-11-18T08:00:00',
    ) => ({
        id,
        date: dateGmt,
        date_gmt: dateGmt,
        link: `https://ohrid.gov.mk/post-${id}/`,
        title: { rendered: title },
        content: { rendered: body },
    });

    const openicaPost = {
        id: 46627,
        date: '2026-11-12T17:20:14',
        date_gmt: '2026-11-12T16:20:14',
        link: 'https://ohrid.gov.mk/zabrana-za-koristenje-na-vodata-vo-openica/',
        title: {
            rendered: 'ЗАБРАНА ЗА КОРИСТЕЊЕ НА ВОДАТА ВО ОПЕНИЦА',
        },
        content: {
            rendered: [
                '<h2 class="elementor-heading-title elementor-size-default">ЗАБРАНА ЗА КОРИСТЕЊЕ НА ВОДАТА ВО ОПЕНИЦА</h2>',
                '<p>По извршените лабораториски анализи на водата од водоснабдителниот објект – извори во село Опеница, преку ЈЗУ Центар за јавно здравје Охрид, Агенцијата за храна и ветеринарство донесе решение со кое се забранува користење на водата за пиење.</p>',
                '<p>Констатирана е микробиолошка контаминација со присуство на E.coli и колиформни бактерии.</p>',
                '<p>Се наредува, МЗ од Опеница да постави јасно и видливо предупредување дека <strong>ВОДАТА НЕ Е ЗА ПИЕЊЕ.</strong></p>',
            ].join('\n'),
        },
    };

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([ohridPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: provider error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('maps the historical and fresh bans onto municipality-pinned open-ended reports', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([openicaPost, ohridPost]);
                assert.equal(parsed.length, 3);

                const fresh = at(parsed, 0);
                assert.equal(fresh.source, 'opstina-ohrid');
                assert.equal(fresh.category, 'water');
                assert.equal(fresh.municipalityCode, 'MK0031000');
                assert.equal(fresh.status, 'ongoing');
                assert.equal(fresh.endsAt, null);
                assert.equal(fresh.locationLabel, 'Опеница, Охрид');
                assert.equal(fresh.title, 'Забрана за вода за пиење: Опеница');
                assert.equal(fresh.externalId, hashExternalId(46627));
                assert.equal(
                    fresh.rawPayload.title,
                    'ЗАБРАНА ЗА КОРИСТЕЊЕ НА ВОДАТА ВО ОПЕНИЦА',
                );
                assert.equal(
                    fresh.startsAt?.toISOString(),
                    '2026-11-12T16:20:14.000Z',
                );

                for (const [index, village] of [
                    'Елшани',
                    'Велестово',
                ].entries()) {
                    const historical = at(parsed, 1 + index);
                    assert.equal(historical.status, 'ended');
                    assert.equal(historical.endsAt, null);
                    assert.equal(historical.municipalityCode, 'MK0031000');
                    assert.equal(historical.locationLabel, `${village}, Охрид`);
                    assert.equal(
                        historical.title,
                        `Забрана за вода за пиење: ${village}`,
                    );
                    assert.equal(
                        historical.externalId,
                        hashExternalId(44410, village.toLowerCase()),
                    );
                    assert.equal(
                        historical.rawPayload.title,
                        'ЗАБРАНА ЗА КОРИСТЕЊЕ НА ИЗВОРСКА ВОДА ЗА ПИЕЊЕ ВО ЕЛШАНИ И ВЕЛЕСТОВО',
                    );
                    assert.equal(
                        historical.startsAt?.toISOString(),
                        '2026-07-29T08:57:17.000Z',
                    );
                }
                assert.equal(
                    new Set(parsed.map((row) => row.externalId)).size,
                    parsed.length,
                );
            });
        });

        it('keeps open-ended bans ongoing at exactly 14d and ends them at 14d + 1ms', async () => {
            await withFrozenClock(frozenNow, async () => {
                const makePost = (id: number, dateGmt: string) => ({
                    id,
                    date: dateGmt,
                    date_gmt: dateGmt,
                    link: `https://ohrid.gov.mk/ttl-${id}/`,
                    title: {
                        rendered: 'ЗАБРАНА ЗА КОРИСТЕЊЕ НА ВОДАТА ВО ОПЕНИЦА',
                    },
                    content: {
                        rendered:
                            '<p>Се забранува користење на водата за пиење. ВОДАТА НЕ Е ЗА ПИЕЊЕ.</p>',
                    },
                });

                const atEdge = at(
                    await strategy.parse([
                        makePost(46701, '2026-11-04T12:00:00'),
                    ]),
                    0,
                );
                assert.equal(atEdge.status, 'ongoing');
                assert.equal(atEdge.endsAt, null);

                const pastEdge = at(
                    await strategy.parse([
                        makePost(46702, '2026-11-04T11:59:59.999'),
                    ]),
                    0,
                );
                assert.equal(pastEdge.status, 'ended');
                assert.equal(pastEdge.endsAt, null);
            });
        });

        it('falls back to the municipality label when the title has no location tail', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    {
                        id: 46901,
                        date: '2026-11-16T10:00:00',
                        date_gmt: '2026-11-16T09:00:00',
                        link: 'https://ohrid.gov.mk/zabrana-za-koristenje-na-vodata/',
                        title: { rendered: 'ЗАБРАНА ЗА КОРИСТЕЊЕ НА ВОДА' },
                        content: {
                            rendered:
                                '<p>По извршените лабораториски анализи, донесено е решение со кое се забранува користење на водата за пиење. Се наредува да се постави предупредување дека ВОДАТА НЕ Е ЗА ПИЕЊЕ.</p>',
                        },
                    },
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'ongoing');
                assert.equal(report.locationLabel, 'Охрид');
                assert.equal(report.title, 'Забрана за вода за пиење: Охрид');
                assert.equal(report.endsAt, null);
            });
        });

        it('skips contest, council and informational noise', async () => {
            await withFrozenClock(frozenNow, async () => {
                const makePost = (id: number, title: string) => ({
                    id,
                    date: '2026-11-13T10:10:30',
                    date_gmt: '2026-11-13T09:10:30',
                    link: `https://ohrid.gov.mk/noise-${id}/`,
                    title: { rendered: title },
                    content: {
                        rendered:
                            '<p>Општина Охрид известува за настанот на ден 20.11.2026.</p>',
                    },
                });

                const noise = [
                    makePost(
                        46696,
                        'КОНКУРС ЗА ДОДЕЛУВАЊЕ ОПШТИНСКА НАГРАДА – ПАТРОН НА ГРАДОТ „СВ. КЛИМЕНТ ОХРИДСКИ“',
                    ),
                    makePost(
                        46510,
                        'СВИКАНА ОСУМНАЕСЕТТАТА СЕДНИЦА НА СОВЕТОТ НА ОПШТИНА ОХРИД',
                    ),
                    makePost(
                        43788,
                        'ВОДАТА ВО ОХРИДСКОТО ЕЗЕРО Е БЕЗБЕДНА ЗА КАПЕЊЕ',
                    ),
                ];

                assert.deepEqual(await strategy.parse(noise), []);
            });
        });

        it('strips Elementor chrome and caps descriptions at two sentences', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([ohridPost]);
                assert.equal(parsed.length, 2);

                for (const report of parsed) {
                    assert.equal(
                        report.description,
                        'По извршените анализи на ЈЗУ "Центар за јавно здравје Охрид" од изворите во селата Елшани и Велестово, донесено е решение со кое се забранува водата да се користи за пиење. Лабораториските анализи покажеле присуство на Е.coli и Колиформни бактерии.',
                    );
                    assert.doesNotMatch(
                        present(report.description),
                        /<svg|<h2|&nbsp;|&#8220;|\u00a0|Најнови објави|јули 29/u,
                    );
                    assert.ok(present(report.description).endsWith('.'));
                }
            });
        });

        it('emits both a water and a road report from one payload', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    openicaPost,
                    makePost(
                        45514,
                        'ЗАТВОРЕНА ЗА СООБРАЌАЈ ДЕЛ ОД УЛИЦАТА „7-МИ НОЕМВРИ“',
                        '<p>Од утре 18.09.2026 година ќе биде затворен дел од улицата.</p>',
                    ),
                ]);
                assert.equal(parsed.length, 2);

                const water = at(parsed, 0);
                assert.equal(water.source, 'opstina-ohrid');
                assert.equal(water.category, 'water');

                const road = at(parsed, 1);
                assert.equal(road.source, 'opstina-ohrid');
                assert.equal(road.category, 'road');
            });
        });
    });

    describe('road parse()', () => {
        const closurePost = makePost(
            45514,
            'ЗАТВОРЕНА ЗА СООБРАЌАЈ ДЕЛ ОД УЛИЦАТА „7-МИ НОЕМВРИ“',
            '<p>Се известуваат сите учесници во сообраќајот дека од утре 18.09.2026 година (петок) целосно за сообраќај ќе биде затворен дел од улицата „7-ми Ноември“ и тоа од пресекот на оваа улица со ул. „Егејска“ па се до пресекот на оваа улица со ул. „Марко Нестороски“. Времената забрана за сообраќај ќе трае до завршување на градежните работи.</p>',
            '2026-09-17T07:07:55',
        );

        it('maps an open-ended closure onto a dated start with no end', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([closurePost]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.source, 'opstina-ohrid');
                assert.equal(report.category, 'road');
                assert.equal(report.status, 'ended');
                assert.equal(report.municipalityCode, 'MK0031000');
                assert.equal(report.externalId, hashExternalId(45514));
                assert.equal(
                    report.title,
                    'Времен режим на сообраќај: улица „7-ми Ноември“',
                );
                assert.equal(
                    report.locationLabel,
                    'улица „7-ми Ноември“, Охрид',
                );
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-09-17T22:00:00.000Z',
                );
                assert.equal(report.endsAt, null);
            });
        });

        it('marks a future-dated open-ended closure as scheduled', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        46711,
                        'ЗАТВОРЕНА ЗА СООБРАЌАЈ ДЕЛ ОД УЛИЦАТА „7-ми Ноември“',
                        '<p>Се известуваат сите учесници во сообраќајот дека од утре 19.11.2026 година ќе биде затворен дел од улицата „7-ми Ноември“ за сообраќај, па се до завршување на градежните работи.</p>',
                        '2026-11-18T08:00:00',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'scheduled');
                assert.equal(report.endsAt, null);
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-11-18T23:00:00.000Z',
                );
            });
        });

        it('ends a recent open-ended closure once the body reports it finished', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        46712,
                        'ЗАТВОРЕНА ЗА СООБРАЌАЈ ДЕЛ ОД УЛИЦАТА „Кленоец“',
                        '<p>Делот од улицата „Кленоец“ е нормализиран за сообраќај. Улицата беше затворена од 14.11.2026 година, па се до завршување на градежните работи.</p>',
                        '2026-11-17T08:00:00',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'ended');
                assert.equal(report.endsAt, null);
            });
        });

        it('decodes HTML-entity quotes before extracting the street', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        46713,
                        'ЗАТВОРЕНА ЗА СООБРАЌАЈ ДЕЛ ОД УЛИЦАТА &#8222;7-ми Ноември&#8220;',
                        '<p>Од утре 19.11.2026 година дел од улицата &#8222;7-ми Ноември&#8220; ќе биде затворен за сообраќај, па се до завршување на градежните работи.</p>',
                        '2026-11-18T08:00:00',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(
                    report.locationLabel,
                    'улица „7-ми Ноември“, Охрид',
                );
                assert.equal(
                    report.title,
                    'Времен режим на сообраќај: улица „7-ми Ноември“',
                );
            });
        });

        it('parses a multi-day closure window in local time', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        43872,
                        'ИЗВЕСТУВАЊЕ ЗА ВРЕМЕНО ЗАТВОРАЊЕ НА ДЕЛ ОД УЛИЦА „СВЕТИ КЛИМЕНТОВ УНИВЕРЗИТЕТ“',
                        '<p>Поради изведување на градежни работи за санација на дефект на канализационата мрежа, од денес 07.07.2026 година (вторник) до 13.07.2026 година (понеделник) ќе биде затворен за сообраќај дел од улицата „Свети Климентов Универзитет“ во стариот дел на градот.</p>',
                        '2026-07-07T07:43:35',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'ended');
                assert.equal(
                    report.title,
                    'Времен режим на сообраќај: улица „Свети Климентов Универзитет“',
                );
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-07-06T22:00:00.000Z',
                );
                assert.equal(
                    report.endsAt?.toISOString(),
                    '2026-07-13T21:59:59.999Z',
                );
            });
        });

        it('parses a single-day closure with an hour range', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        45422,
                        'ИЗВЕСТУВАЊЕ ЗА ВРЕМЕН РЕЖИМ НА СООБРАЌАЈ',
                        '<p>Се известуваат сите учесници во сообраќајот дека на ден 12.09.2026 година (Сабота), во периодот од 18:00 до 24:00 часот поради одржување настан „НОЌ НА МУЗЕИ : ОХРИД ГРАД – МУЗЕЈ 2026“ за сообраќај ќе биде затворен дел од ул. „Цар Самоил“ (од рампата на градскиот плоштад до крстосницата ул. „Цар Самоил“ со ул. „Коста Абраш“).</p>',
                        '2026-09-11T08:06:43',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'ended');
                assert.equal(
                    report.title,
                    'Времен режим на сообраќај: улица „Цар Самоил“',
                );
                assert.equal(report.locationLabel, 'улица „Цар Самоил“, Охрид');
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-09-12T16:00:00.000Z',
                );
                assert.equal(
                    report.endsAt?.toISOString(),
                    '2026-09-12T22:00:00.000Z',
                );
            });
        });

        it('parses a start time as the beginning of the rest of the day', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        45117,
                        'ИЗВЕСТУВАЊЕ ЗА АСФАЛТИРАЊЕ НА ДЕЛ ОД УЛИЦА „КЛЕНОЕЦ“',
                        '<p>Општина Охрид ги известува граѓаните дека утре 20.08.2026 година (четврток), со почеток во 10:30 часот, ќе започнат работи за асфалтирање на дел од улицата „Кленоец“, од влезот на Касарната до Леарница. Делницата ќе биде затворена за сообраќај.</p>',
                        '2026-08-19T07:38:37',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'ended');
                assert.equal(
                    report.title,
                    'Реконструкција на улица: улица „Кленоец“',
                );
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-08-20T08:30:00.000Z',
                );
                assert.equal(
                    report.endsAt?.toISOString(),
                    '2026-08-20T21:59:59.999Z',
                );
            });
        });

        it('classifies a generic title through the body and falls back to the publish date', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        44228,
                        'ИЗВЕСТУВАЊЕ – ВЕЛГОШТИ',
                        '<p>Ги известуваме жителите на село Велгошти и сите оние кои гравитираат во тој дел, денес и во наредните неколку денови ќе се вршат градежни активности на патниот правец од пресекот со улицата „15ти Корпус“ до Велгошти. За таа цел Ве известуваме да бидете внимателни при движењето по оваа улица.</p>',
                        '2026-07-21T07:19:09',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'ended');
                assert.equal(report.title, 'Сообраќајно известување: Велгошти');
                assert.equal(report.locationLabel, 'Велгошти, Охрид');
                assert.equal(report.endsAt, null);
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-07-21T07:19:09.000Z',
                );
            });
        });

        it('maps an open-ended dated closure past the 7d TTL onto ended', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        43795,
                        'ЗАТВОРЕНА ЗА СООБРАЌАЈ ДЕЛ ОД УЛИЦАТА „КЛЕНОЕЦ“',
                        '<p>на 03.07.2026 година (утре) ќе биде затворен за сообраќај дел од улицата „Кленоец“, на потегот од крстосницата со улица „Железничка“ до влезот на поранешната касарна. Улицата ќе биде затворена од 09:30 часот, па се до завршување на градежните активности.</p>',
                        '2026-07-02T07:19:09',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'ended');
                assert.equal(
                    report.title,
                    'Времен режим на сообраќај: улица „Кленоец“',
                );
                assert.equal(report.locationLabel, 'улица „Кленоец“, Охрид');
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-07-03T07:30:00.000Z',
                );
                assert.equal(report.endsAt, null);
            });
        });

        it('treats a month-only restriction as undated and age-gates it', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        43462,
                        'ВРЕМЕНА ЗАБРАНА ЗА СООБРАЌАЈ ВО СТАРИОТ ДЕЛ ОД ГРАДОТ',
                        '<p>Поради дефект на канализационата мрежа на дел од УЗ Стар град, од утре ќе има привремен режим на сообраќајот. Градежните зафати ќе бидат на дел од улицата „Климентов Универзитет“ до пресекот со улиците „Аргин Маринчев“ и „Петар Чаулев“. Сообраќајот на овој дел ќе биде забранет од 9 до 16 јуни.</p>',
                        '2026-06-08T09:23:53',
                    ),
                ]);
                assert.equal(parsed.length, 1);

                const report = at(parsed, 0);
                assert.equal(report.status, 'ended');
                assert.equal(
                    report.title,
                    'Времен режим на сообраќај: улица „Климентов Универзитет“',
                );
                assert.equal(report.endsAt, null);
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-06-08T09:23:53.000Z',
                );
            });
        });

        it('age-gates undated road notices at exactly 7 days', async () => {
            await withFrozenClock(frozenNow, async () => {
                const body =
                    '<p>Ќе се вршат градежни активности на патниот правец до Велгошти.</p>';

                const atEdge = at(
                    await strategy.parse([
                        makePost(
                            9201,
                            'ИЗВЕСТУВАЊЕ – ВЕЛГОШТИ',
                            body,
                            '2026-11-11T12:00:00',
                        ),
                    ]),
                    0,
                );
                assert.equal(atEdge.status, 'ongoing');
                assert.equal(atEdge.endsAt, null);

                const pastEdge = at(
                    await strategy.parse([
                        makePost(
                            9202,
                            'ИЗВЕСТУВАЊЕ – ВЕЛГОШТИ',
                            body,
                            '2026-11-11T11:59:59.999',
                        ),
                    ]),
                    0,
                );
                assert.equal(pastEdge.status, 'ended');
                assert.equal(pastEdge.endsAt, null);
            });
        });

        it('rejects car-free days, shuttles, and enforcement notices', async () => {
            await withFrozenClock(frozenNow, async () => {
                const noise = [
                    makePost(
                        45594,
                        'ВТОРНИК, ДЕН БЕЗ АВТОМОБИЛИ ВО ОХРИД',
                        '<p>Утре 22.09.2026 година општина Охрид го прогласува за Ден без автомобили.</p>',
                    ),
                    makePost(
                        45201,
                        'ОРГАНИЗИРАН ПРЕВОЗ ДО СКРЕБАТНО ПО ПОВОД ПРАЗНИКОТ УСПЕНИЕ НА ПРЕСВЕТА БОГОРОДИЦА',
                        '<p>Општина Охрид организира превоз до Скребатно.</p>',
                    ),
                    makePost(
                        43843,
                        'ИЗВЕСТУВАЊЕ ЗА ИЗВЕДУВАЊЕ НА ГРАДЕЖНИ РАБОТИ',
                        '<p>Ќе се изведуваат градежни работи во дворот на ООУ „Христо Узунов“. Се бара од граѓаните да ги отстранат паркираните возила.</p>',
                    ),
                    makePost(
                        44295,
                        'ИЗВЕСТУВАЊЕ ЗА ОТСТРАНУВАЊЕ НА НЕЛЕГАЛНО ИЗГРАДЕНИ ГАРАЖИ',
                        '<p>Се известуваат граѓаните за отстранување на нелегално изградени гаражи.</p>',
                    ),
                ];

                assert.deepEqual(await strategy.parse(noise), []);
            });
        });
    });
});

describe('OpstinaStrumicaStrategy', () => {
    const strategy = new OpstinaStrumicaStrategy(
        'https://strumica.test/wp-json/wp/v2/posts?search=%D0%B2%D0%BE%D0%B4%D0%B0&per_page=20',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([strumicaPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('sends a browser JSON request', async () => {
            await withFetch(
                async (input, init) => {
                    assert.equal(String(input), strategy.url);
                    const headers = new Headers(init?.headers);
                    assert.equal(headers.get('accept'), 'application/json');
                    assert.match(String(headers.get('user-agent')), /Mozilla/u);
                    return jsonResponse([strumicaPost]);
                },
                async () => {
                    await strategy.fetch();
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 406),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 406: provider error/,
                    );
                },
            );
        });

        it('rejects server errors', async () => {
            await withFetch(
                async () => textResponse('server error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: server error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        const makePost = (
            id: number,
            title: string,
            body: string,
            dateGmt: string,
        ) => ({
            id,
            date: dateGmt,
            date_gmt: dateGmt,
            link: `https://strumica.gov.mk/post-${id}/`,
            title: { rendered: title },
            content: { rendered: body },
        });

        const villageBanPost = makePost(
            5253,
            'Забрана за користење на водата за пиење во Рич, Попчево, Белотино и Вељуса',
            `<p>Општина Струмица ги известува жителите на населените места Рич, Попчево,  Белотино и Вељуса дека се забранува употребата на водата за пиење од водоснабдителните објекти.</p>
<p>Ова решение е донесено од страна на Агенцијата за храна и ветеринарство врз основа на вонредниот инспекциски надзор, а при кој е констатирано отсуство на резидуалален хлор и контаминација со бактерии &#8211; индикатори на фекално загадување.</p>
<p>Забраната се однесува на водата за пиење како и нејзината употреба како вода за пиење, суровина и вода којашто доаѓа во контакт со храна во објекти во кои се врши подготовка, послужување и промет на храна и во сите јавни установи</p>
<p>Се апелира до месното население да не ја користи водата за пиење се до ново известување за исправност на истата.</p>`,
            '2026-09-17T19:04:16',
        );

        const supplyOutagePost = makePost(
            5199,
            'Известување за прекин во водоснабдувањето во населеното место Раборци',
            `<p>ИЗВЕСТУВАЊЕ<br />
за водоснабдувањето во населеното место Раборци</p>
<p>Општина Струмица и ЈПКД „Комуналец“ &#8211; Струмица ги информираат жителите на населеното место Раборци дека поради пресушување на изворот, во моментот има прекин во водоснабдувањето.</p>
<p>Со цел обезбедување на вода за жителите во наредните денови, ќе биде организирано доставување на техничка вода до населеното место.</p>
<p>За сите дополнителни информации во врска со водоснабдувањето, жителите ќе бидат навремено информирани.</p>`,
            '2026-09-11T19:23:37',
        );

        const vejusaAllClearPost = makePost(
            5052,
            'Важно известување: Водата од чесмата пред училиштето во Вељуса е безбедна за пиење',
            `<p>ИЗВЕСТУВАЊЕ за жителите на Вељуса</p>
<p>Се известуваат жителите на населеното место Вељуса дека, според последно извршената анализа на земените мостри од водата за пиење од чесмата пред училиштето, извршена од страна на Центарот за јавно здравје &#8211; Струмица, е утврдено дека водата е здравствено исправна и безбедна за пиење.</p>
<p>Врз основа на добиените резултати, се укинува претходно издадената забрана за користење на водата за пиење.<br />
Жителите на населеното место Вељуса можат непречено да ја користат водата за пиење и за останатите потреби.</p>`,
            '2026-09-03T10:49:13',
        );

        const ogledaloBanPost = makePost(
            5539,
            'Важно известување за Попчево: Водата од чесмата „Огледало“ не е за пиење, водоводната мрежа е безбедна',
            `<p>Општина Струмица ги известува жителите на населеното место Попчево дека водата од чесмата „Огледало“ којашто се наоѓа во центарот, не е исправна за пиење.</p>
<p>Во анализите од Центарот за јавно здравје &#8211; Струмица е наведено дека во земениот примерок од водата на чесмата којашто е изворска, а не од водоводната мрежа, врз основа на микробиолошкиот и физичко-хемискиот лабораториски наод, а согласно Правилникот за безбедноста на водата, НЕ Е ЗДРАВСТВЕНО ИСПРАВЕН, поради контаминација со бактерии-индикатори на фекално загадување. </p>
<p>Извршено е и испитување на примерок од вода од чесма во куќа приклучена на водоводната мрежа и истиот ОДГОВОРА на законските истручно прописи во однос на испитаните параметри. Во водата НЕМА ПРИСУСТВО на микроорганизми, физички и хемиски супстанции штетни по здравјето на човекот. Во испитаниот примерок има отсуство на резидуалален хлор. </p>
<p>Ова значи дека водата од водоводната мрежа е исправна за пиење, а од чесмата во центарот на селото не е, и се апелира до месното население да не ја користи водата од чесмата се до ново известување за исправност на истата.</p>`,
            '2026-10-06T12:10:07',
        );

        const mayorNoisePost = makePost(
            5765,
            'Градоначалникот Петар Јанков со порака за одговорност и доверба: Да работиме за подобра иднина на Македонија',
            `<p>„Ниту една држава не може да биде посилна од одговорноста на луѓето што ја водата и од довербата на граѓаните што живеат во неа“, порача градоначалникот Петар Јанков.</p>
<p>Да сакаме Македонија и да работиме за нејзината подобра иднина!</p>
<div style="width: 640px;" class="wp-video"><video class="wp-video-shortcode" width="640" height="360" controls="controls"><source type="video/mp4" src="https://strumica.gov.mk/wp-content/uploads/2026/10/video.mp4"/><a href="https://strumica.gov.mk/wp-content/uploads/2026/10/video.mp4">https://strumica.gov.mk/wp-content/uploads/2026/10/video.mp4</a></video></div>`,
            '2026-10-23T17:58:01',
        );

        const projectNoisePost = makePost(
            5309,
            'Означен почетокот на проектот FIREDEFEND за превенција и рано откривање на пожари на депониите',
            `<p>🔥Денеска беше означен почетокот на активностите во рамките на проектот FIREDEFEND &#8211; Детекција на пожари и подобрена мрежа за итни случаи.</p>
<p>Градоначалникот на Општина Струмица, Петар Јанков, истакна дека пожарите на депониите не се само проблем со отпадот, туку претставуваат ризик за воздухот, почвата и водата, здравјето на граѓаните.</p>
<p>Проектот ќе го спроведува Регионалното здружение на агенции за управување со цврст отпад од Грција и Центарот за развој на Југоисточен плански регион од Македонија.</p>`,
            '2026-09-21T19:51:12',
        );

        const ozonatorPost = makePost(
            4908,
            'По 25 години, Општина Струмица набавува нов озонатор за филтер станицата за почиста вода за пиење',
            `<p>По повеќе од 25 години, за прв пат, општина Струмица ќе набави нов озонатор за филтер станицата. Со оваа иницијатива на градоначалникот Петар Јанков и реализација на ЈПКД „Комуналец“ граѓаните на Струмица ќе добијат почиста и поквалитетна вода за пиење. Вредноста на озонаторот е 30 милиони денари средства обезбедени со измена и дополнување на  општинскиот буџет за 2026 година, а Одлуката за тоа беше донесена на денешната 14-та седница на Советот на општина Струмица.</p>
<p>-На денешната седница имавме ребаланс на буџетот... истите се прераспределени во Програмата за комунални услуги и тие средства ќе бидат наменети за ЈПКД „Комуналец“.</p>`,
            '2026-08-20T14:11:40',
        );

        it('keeps an open-ended village ban ongoing as a water report', async () => {
            await withFrozenClock(
                new Date('2026-09-20T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([villageBanPost]);
                    assert.equal(parsed.length, 4);

                    for (const [index, village] of [
                        'Рич',
                        'Попчево',
                        'Белотино',
                        'Вељуса',
                    ].entries()) {
                        const report = at(parsed, index);
                        assert.equal(report.source, 'opstina-strumica');
                        assert.equal(report.category, 'water');
                        assert.equal(report.municipalityCode, 'MK0041000');
                        assert.equal(report.status, 'ongoing');
                        assert.equal(report.endsAt, null);
                        assert.equal(
                            report.startsAt?.toISOString(),
                            '2026-09-17T19:04:16.000Z',
                        );
                        assert.equal(report.externalId.length, 32);
                        assert.equal(
                            report.externalId,
                            hashExternalId(5253, village.toLowerCase()),
                        );
                        assert.equal(
                            report.title,
                            `Забрана за вода за пиење: ${village}`,
                        );
                        assert.equal(
                            report.locationLabel,
                            `${village}, Струмица`,
                        );
                    }
                    assert.equal(
                        new Set(parsed.map((row) => row.externalId)).size,
                        parsed.length,
                    );
                },
            );
        });

        it('keeps a supply outage ongoing with the settlement label', async () => {
            await withFrozenClock(
                new Date('2026-09-12T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([supplyOutagePost]);
                    assert.equal(parsed.length, 1);

                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.equal(report.endsAt, null);
                    assert.equal(
                        report.title,
                        'Прекин во водоснабдувањето: Раборци',
                    );
                    assert.equal(report.locationLabel, 'Раборци, Струмица');
                    assert.equal(report.externalId, hashExternalId(5199));
                },
            );
        });

        it('extracts lowercase and capitalised named fountains with their settlement', async () => {
            await withFrozenClock(
                new Date('2026-10-07T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        ogledaloBanPost,
                        makePost(
                            90044,
                            'Известување за водата во Попчево',
                            'Општина Струмица известува за жителите на населеното место Попчево: Чесмата „Огледало“ во центарот на селото, водата не е исправна за пиење.',
                            '2026-10-06T14:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 2);

                    for (const report of parsed) {
                        assert.equal(report.status, 'ongoing');
                        assert.equal(
                            report.title,
                            'Забрана за вода за пиење: чесма „Огледало“, Попчево',
                        );
                        assert.equal(
                            report.locationLabel,
                            'чесма „Огледало“, Попчево, Струмица',
                        );
                    }
                },
            );
        });

        it('handles the upstream чешма spelling and negated health verdicts', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90030,
                            'Важно известување: Водата за пиење во Вељуса не е здравствено исправна',
                            'Се известуваат жителите на населеното место Вељуса дека водата од чешмата пред училиштето во Вељуса не е здравствено исправна за пиење. Забраната важи се до нови анализи.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.equal(
                        report.title,
                        'Забрана за вода за пиење: Вељуса',
                    );
                    assert.equal(report.locationLabel, 'Вељуса, Струмица');
                },
            );
        });

        it('treats a ban as dominant over an incidental safe-network clause', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90040,
                            'Известување за водата во Попчево',
                            'Општина Струмица известува дека водоводната мрежа е безбедна за пиење, а водата од чесмата „Огледало“ не е исправна за пиење. Се забранува користењето на водата од чесмата.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.match(report.title, /^Забрана за вода за пиење: /u);
                },
            );
        });

        it('emits no standalone rows for a bare all-clear that only says the water is safe to drink', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90042,
                            'Водата е безбедна и исправна за пиење',
                            'Општина Струмица известува дека водата е безбедна и исправна за пиење.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    assert.deepEqual(parsed, []);
                },
            );
        });

        it('keeps a project-framed supply outage instead of treating it as noise', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90043,
                            'Известување за водоснабдување',
                            'Во рамките на проектот за реконструкција на водоводот, поради дефект на водоводот има прекин во водоснабдувањето во населено место Раборци.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.equal(
                        report.title,
                        'Прекин во водоснабдувањето: Раборци',
                    );
                },
            );
        });

        it('emits no standalone rows for all-clear lab verdicts', async () => {
            await withFrozenClock(
                new Date('2026-10-23T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        strumicaAllClearPost,
                        vejusaAllClearPost,
                    ]);
                    assert.deepEqual(parsed, []);
                },
            );
        });

        it('drops mayor PR and FIREDEFEND project noise', async () => {
            await withFrozenClock(
                new Date('2026-10-24T12:00:00.000Z'),
                async () => {
                    assert.deepEqual(
                        await strategy.parse([mayorNoisePost]),
                        [],
                    );
                    assert.deepEqual(
                        await strategy.parse([projectNoisePost]),
                        [],
                    );
                    const parsed = await strategy.parse([
                        mayorNoisePost,
                        projectNoisePost,
                    ]);
                    assert.deepEqual(parsed, []);
                },
            );
        });

        it('closes a stadium ban when a newer stadium all-clear is in the batch', async () => {
            await withFrozenClock(
                new Date('2026-10-23T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        strumicaPost,
                        strumicaAllClearPost,
                    ]);
                    assert.equal(parsed.length, 1);

                    const ban = at(parsed, 0);
                    assert.equal(ban.status, 'ended');
                    assert.equal(ban.externalId, hashExternalId(5307));
                    assert.equal(
                        present(ban.endsAt).getTime(),
                        new Date('2026-10-22T08:45:51.000Z').getTime(),
                    );
                    assert.equal(ban.locationLabel, 'Стадионот, Струмица');
                },
            );
        });

        it('does not let an older all-clear close a newer ban', async () => {
            await withFrozenClock(
                new Date('2026-09-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        villageBanPost,
                        vejusaAllClearPost,
                    ]);
                    assert.equal(parsed.length, 4);

                    for (const index of [0, 1, 2, 3]) {
                        const ban = at(parsed, index);
                        assert.equal(ban.status, 'ongoing');
                        assert.equal(ban.endsAt, null);
                    }
                },
            );
        });

        it('does not close a ban for one village with an all-clear for another', async () => {
            await withFrozenClock(
                new Date('2026-11-13T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90001,
                            'Забрана за користење на водата за пиење во Рич',
                            'Општина Струмица соопштува дека се забранува употребата на вода за пиење.',
                            '2026-11-10T10:00:00',
                        ),
                        makePost(
                            90002,
                            'Водата од чесмата во Попчево е безбедна за пиење',
                            'Водата од чесмата во Попчево е здравствено исправна и безбедна за пиење.',
                            '2026-11-12T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);

                    const ban = at(parsed, 0);
                    assert.equal(ban.status, 'ongoing');
                    assert.equal(ban.endsAt, null);
                },
            );
        });

        it('closes a village warning with a newer municipality-wide all-clear', async () => {
            await withFrozenClock(
                new Date('2026-11-13T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90003,
                            'Забрана за користење на водата во Рич',
                            'Општина Струмица соопштува дека се забранува употребата на вода за пиење.',
                            '2026-11-10T10:00:00',
                        ),
                        makePost(
                            90004,
                            'Водата во општината е здравствено исправна',
                            'Вода за пиење е здравствено исправна и безбедна.',
                            '2026-11-12T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);

                    const ban = at(parsed, 0);
                    assert.equal(ban.status, 'ended');
                    assert.equal(
                        present(ban.endsAt).getTime(),
                        new Date('2026-11-12T10:00:00.000Z').getTime(),
                    );
                },
            );
        });

        it('treats a retired past-tense ban reference as an all-clear and closes the older ban', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90050,
                            'Новите анализи потврдија: Водата од локалните чешми во Рич и Белотино е безбедна за пиење',
                            'Се известуваат жителите дека водата е здравствено исправна и безбедна за пиење. Забраната важеше само за локалните чешми во двете населените места.',
                            '2026-11-17T10:00:00',
                        ),
                        makePost(
                            90051,
                            'Забрана за користење на водата за пиење во Рич и Белотино',
                            'Општина Струмица соопштува дека се забранува употребата на вода за пиење во Рич и Белотино.',
                            '2026-11-10T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 2);

                    for (const [index, village] of [
                        'Рич',
                        'Белотино',
                    ].entries()) {
                        const ban = at(parsed, index);
                        assert.equal(ban.status, 'ended');
                        assert.equal(
                            present(ban.endsAt).getTime(),
                            new Date('2026-11-17T10:00:00.000Z').getTime(),
                        );
                        assert.equal(ban.locationLabel, `${village}, Струмица`);
                        assert.equal(
                            ban.externalId,
                            hashExternalId(90051, village.toLowerCase()),
                        );
                    }
                },
            );
        });

        it('keeps a present-tense ban active instead of treating it as a lift', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90052,
                            'Известување за водата во Рич',
                            'Забраната важи само за локалните чешми во двете населени места, водата не е исправна за пиење.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.match(report.title, /^Забрана за вода за пиење: /u);
                },
            );
        });

        it('closes an older ban when a newer all-clear is a superset of its places', async () => {
            await withFrozenClock(
                new Date('2026-11-13T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90060,
                            'Забрана за користење на водата за пиење во Рич',
                            'Општина Струмица соопштува дека се забранува употребата на вода за пиење.',
                            '2026-11-10T10:00:00',
                        ),
                        makePost(
                            90061,
                            'Водата во Рич и Белотино е безбедна за пиење',
                            'Водата од чешмата во Рич и Белотино е здравствено исправна и безбедна за пиење.',
                            '2026-11-12T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);

                    const ban = at(parsed, 0);
                    assert.equal(ban.status, 'ended');
                    assert.equal(
                        present(ban.endsAt).getTime(),
                        new Date('2026-11-12T10:00:00.000Z').getTime(),
                    );
                },
            );
        });

        it('partially lifts a wider ban only for the matching village', async () => {
            await withFrozenClock(
                new Date('2026-11-13T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90062,
                            'Забрана за користење на водата за пиење во Рич и Попчево',
                            'Општина Струмица соопштува дека се забранува употребата на вода за пиење.',
                            '2026-11-10T10:00:00',
                        ),
                        makePost(
                            90063,
                            'Водата во Рич е безбедна за пиење',
                            'Водата од чешмата во Рич е здравствено исправна и безбедна за пиење.',
                            '2026-11-12T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 2);

                    const ricBan = at(parsed, 0);
                    assert.equal(ricBan.locationLabel, 'Рич, Струмица');
                    assert.equal(ricBan.status, 'ended');
                    assert.equal(
                        present(ricBan.endsAt).getTime(),
                        new Date('2026-11-12T10:00:00.000Z').getTime(),
                    );

                    const popcevoBan = at(parsed, 1);
                    assert.equal(popcevoBan.locationLabel, 'Попчево, Струмица');
                    assert.equal(popcevoBan.status, 'ongoing');
                    assert.equal(popcevoBan.endsAt, null);
                },
            );
        });

        it('falls through во Општина and во Центарот to the municipality label', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90064,
                            'Известување за водата',
                            'Општина Струмица известува дека водата испитана во Центарот за јавно здравје и во Општина Струмица не е исправна за пиење.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.locationLabel, 'Струмица');
                    assert.equal(
                        report.title,
                        'Забрана за вода за пиење: Струмица',
                    );
                },
            );
        });

        it('treats a fall-through all-clear as municipality-wide', async () => {
            await withFrozenClock(
                new Date('2026-11-13T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90065,
                            'Забрана за користење на водата за пиење во Рич',
                            'Општина Струмица соопштува дека се забранува употребата на вода за пиење.',
                            '2026-11-10T10:00:00',
                        ),
                        makePost(
                            90066,
                            'Водата е здравствено исправна',
                            'Водата испитана во Центарот за јавно здравје е здравствено исправна и безбедна за пиење.',
                            '2026-11-12T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);

                    const ban = at(parsed, 0);
                    assert.equal(ban.status, 'ended');
                    assert.equal(
                        present(ban.endsAt).getTime(),
                        new Date('2026-11-12T10:00:00.000Z').getTime(),
                    );
                },
            );
        });

        it('keeps a water ban whose body only mentions the mayor', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90067,
                            'Забрана за користење на водата за пиење во Рич',
                            'Градоначалникот изјави дека водата не е исправна за пиење.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.equal(report.title, 'Забрана за вода за пиење: Рич');
                },
            );
        });

        it('builds a scheduled window for a future single-day outage', async () => {
            await withFrozenClock(frozenNow, async () => {
                const parsed = await strategy.parse([
                    makePost(
                        90068,
                        'Најава за прекин во водоснабдувањето',
                        'Прекин во водоснабдувањето во Рич на ден 20.11.2026 од 08:00 до 14:00 часот.',
                        '2026-11-17T10:00:00',
                    ),
                ]);
                const report = at(parsed, 0);
                assert.equal(report.status, 'scheduled');
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-11-20T07:00:00.000Z',
                );
                assert.equal(
                    report.endsAt?.toISOString(),
                    '2026-11-20T13:00:00.000Z',
                );
            });
        });

        it('derives an ended window for a past single-day outage', async () => {
            await withFrozenClock(
                new Date('2026-11-21T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90069,
                            'Известување за прекин во водоснабдувањето',
                            'Прекин во водоснабдувањето во Рич на ден 20.11.2026 од 08:00 до 14:00 часот.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ended');
                    assert.equal(
                        report.endsAt?.toISOString(),
                        '2026-11-20T13:00:00.000Z',
                    );
                },
            );
        });

        it('keeps an outage window ongoing while it is in progress', async () => {
            await withFrozenClock(
                new Date('2026-11-20T10:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90070,
                            'Известување за прекин во водоснабдувањето',
                            'Прекин во водоснабдувањето во Рич на ден 20.11.2026 од 08:00 до 14:00 часот.',
                            '2026-11-14T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.equal(
                        report.startsAt?.toISOString(),
                        '2026-11-20T07:00:00.000Z',
                    );
                    assert.equal(
                        report.endsAt?.toISOString(),
                        '2026-11-20T13:00:00.000Z',
                    );
                },
            );
        });

        it('forces a dated outage ended when closed wording is present', async () => {
            await withFrozenClock(
                new Date('2026-11-20T10:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90071,
                            'Известување за прекин во водоснабдувањето',
                            'Прекин во водоснабдувањето во Рич на ден 20.11.2026 од 08:00 до 14:00 часот е завршен.',
                            '2026-11-14T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ended');
                    assert.equal(
                        report.endsAt?.toISOString(),
                        '2026-11-20T13:00:00.000Z',
                    );
                },
            );
        });

        it('does not close a village ban with a newer fountain all-clear', async () => {
            await withFrozenClock(
                new Date('2026-11-13T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90090,
                            'Забрана за користење на водата за пиење во Попчево',
                            'Општина Струмица соопштува дека се забранува употребата на вода за пиење.',
                            '2026-11-10T10:00:00',
                        ),
                        makePost(
                            90091,
                            'Водата од чесмата „Огледало“ во Попчево е безбедна за пиење',
                            'Водата од чесмата „Огледало“ во Попчево е здравствено исправна и безбедна за пиење.',
                            '2026-11-12T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);

                    const ban = at(parsed, 0);
                    assert.equal(ban.status, 'ongoing');
                    assert.equal(ban.endsAt, null);
                },
            );
        });

        it('does not close a fountain ban with a newer village all-clear', async () => {
            await withFrozenClock(
                new Date('2026-10-08T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        ogledaloBanPost,
                        makePost(
                            90092,
                            'Водата во Попчево е безбедна за пиење',
                            'Водата во Попчево е здравствено исправна и безбедна за пиење.',
                            '2026-10-07T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);

                    const ban = at(parsed, 0);
                    assert.equal(ban.status, 'ongoing');
                    assert.equal(ban.endsAt, null);
                },
            );
        });

        it('keeps a multi-day outage window ongoing mid-range', async () => {
            await withFrozenClock(
                new Date('2026-10-22T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90093,
                            'Известување за прекин во водоснабдувањето',
                            'Прекин во водоснабдувањето во Рич во периодот од 20.10.2026 до 25.10.2026.',
                            '2026-10-15T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.equal(
                        report.startsAt?.toISOString(),
                        '2026-10-19T22:00:00.000Z',
                    );
                    assert.equal(
                        report.endsAt?.toISOString(),
                        '2026-10-25T22:59:59.999Z',
                    );
                },
            );
        });

        it('ends a multi-day outage window after its end day', async () => {
            await withFrozenClock(
                new Date('2026-10-27T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90094,
                            'Известување за прекин во водоснабдувањето',
                            'Прекин во водоснабдувањето во Рич во периодот од 20.10.2026 до 25.10.2026.',
                            '2026-10-15T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ended');
                    assert.equal(
                        report.endsAt?.toISOString(),
                        '2026-10-25T22:59:59.999Z',
                    );
                },
            );
        });

        it('does not treat a prefixed забран- compound as a ban', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90095,
                            'Известување за водата во Рич',
                            'Општина Струмица соопштува дека приклучокот е одзабранет, вода за пиење.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    assert.deepEqual(parsed, []);
                },
            );
        });

        it('keeps an open-ended ban ongoing when the body quotes an incidental past date', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90100,
                            'Известување за водата во Рич',
                            'Општина Струмица известува дека водата од чесмата не е исправна за пиење. Одлуката на Агенцијата за храна и ветеринарство од 15.09.2026 година е доставена до општината.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.equal(report.endsAt, null);
                    assert.equal(
                        report.startsAt?.toISOString(),
                        '2026-11-17T10:00:00.000Z',
                    );
                },
            );
        });

        it('keeps an open-ended ban ongoing when the body quotes an incidental future date', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90101,
                            'Известување за водата во Рич',
                            'Општина Струмица известува дека водата од чесмата не е исправна за пиење. Следната анализа е закажана за 20.12.2026 година.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ongoing');
                    assert.equal(report.endsAt, null);
                    assert.equal(
                        report.startsAt?.toISOString(),
                        '2026-11-17T10:00:00.000Z',
                    );
                },
            );
        });

        it('drops a water-signal PR post with no operative classification', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([ozonatorPost]);
                    assert.deepEqual(parsed, []);
                },
            );
        });

        it('does not treat administrative nouns as locations', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90110,
                            'Известување за прекин во водоснабдувањето',
                            'Општина Струмица известува дека има прекин во водоснабдувањето, а средствата се прераспределени во Програмата за комунални услуги.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.locationLabel, 'Струмица');
                    assert.equal(
                        report.title,
                        'Прекин во водоснабдувањето: Струмица',
                    );
                },
            );
        });

        it('drops the unpunctuated ИЗВЕСТУВАЊЕ header from an outage description', async () => {
            await withFrozenClock(
                new Date('2026-09-12T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([supplyOutagePost]);
                    const description = present(at(parsed, 0).description);
                    assert.match(
                        description,
                        /^Општина Струмица и ЈПКД „Комуналец“/u,
                    );
                    assert.doesNotMatch(description, /^ИЗВЕСТУВАЊЕ/u);
                },
            );
        });

        it('drops the unpunctuated analysis header from a ban description', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90120,
                            'Новите анализи потврдија: Водата за пиење во Рич и Белотино не е исправна',
                            '<p>Новите анализи покажаа дека водата во Рич и Белотино не е исправна за пиење</p>\n<p>Од водата во населените места Рич и Белотино беа земени нови примероци и врз основа на микробиолошкиот и физичко – хемискиот лабораториски наод е утврдено дека водата не е здравствено исправна и не смее да се пие.</p>',
                            '2026-11-17T12:40:40',
                        ),
                    ]);
                    const description = present(at(parsed, 0).description);
                    assert.match(
                        description,
                        /^Од водата во населените места Рич и Белотино/u,
                    );
                    assert.doesNotMatch(
                        description,
                        /^Новите анализи покажаа/u,
                    );
                },
            );
        });

        it('keeps a single unpunctuated block as a non-empty description', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90121,
                            'Известување за водата во Рич',
                            'Општина Струмица известува дека водата не е исправна за пиење',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const description = present(at(parsed, 0).description);
                    assert.ok(description.length > 0);
                },
            );
        });

        it('keeps the punctuated prose lead for a ban description', async () => {
            await withFrozenClock(
                new Date('2026-09-22T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([strumicaPost]);
                    const description = present(at(parsed, 0).description);
                    assert.match(
                        description,
                        /^Општина Струмица ги информира граѓаните дека/u,
                    );
                },
            );
        });
        it('is idempotent across repeated parses of the same batch', async () => {
            await withFrozenClock(
                new Date('2026-10-23T12:00:00.000Z'),
                async () => {
                    const batch = [
                        strumicaPost,
                        strumicaAllClearPost,
                        villageBanPost,
                    ];
                    const first = await strategy.parse(batch);
                    const second = await strategy.parse(batch);
                    assert.deepEqual(first, second);
                },
            );
        });

        it('keeps open-ended bans ongoing at exactly 14d and ends them at 14d + 1ms', async () => {
            await withFrozenClock(frozenNow, async () => {
                const atTtl = await strategy.parse([
                    makePost(
                        90010,
                        'Забрана за користење на водата за пиење во Рич',
                        'Се забранува користењето на вода за пиење.',
                        '2026-11-04T12:00:00',
                    ),
                ]);
                assert.equal(at(atTtl, 0).status, 'ongoing');

                const pastTtl = await strategy.parse([
                    makePost(
                        90011,
                        'Забрана за користење на водата за пиење во Рич',
                        'Се забранува користењето на вода за пиење.',
                        '2026-11-04T11:59:59.999',
                    ),
                ]);
                const report = at(pastTtl, 0);
                assert.equal(report.status, 'ended');
                assert.equal(report.endsAt, null);
            });
        });

        it('keeps supply outages ongoing at exactly 3d and ends them at 3d + 1ms', async () => {
            await withFrozenClock(frozenNow, async () => {
                const atTtl = await strategy.parse([
                    makePost(
                        90012,
                        'Известување за прекин во водоснабдувањето во Раборци',
                        'Има прекин во водоснабдувањето.',
                        '2026-11-15T12:00:00',
                    ),
                ]);
                assert.equal(at(atTtl, 0).status, 'ongoing');

                const pastTtl = await strategy.parse([
                    makePost(
                        90013,
                        'Известување за прекин во водоснабдувањето во Раборци',
                        'Има прекин во водоснабдувањето.',
                        '2026-11-15T11:59:59.999',
                    ),
                ]);
                const report = at(pastTtl, 0);
                assert.equal(report.status, 'ended');
                assert.equal(report.endsAt, null);
            });
        });

        it('treats a longer ban-lift phrasing as an all-clear and closes an older ban', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90015,
                            'Забрана за користење на водата за пиење во Рич',
                            'Се забранува користењето на вода за пиење.',
                            '2026-11-15T10:00:00',
                        ),
                        makePost(
                            90014,
                            'Забрана за користење на водата за пиење во Рич',
                            'Забраната за вода за пиење е укината.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    assert.equal(parsed.length, 1);
                    const report = at(parsed, 0);
                    assert.equal(report.status, 'ended');
                    assert.equal(
                        report.endsAt?.toISOString(),
                        '2026-11-17T10:00:00.000Z',
                    );
                },
            );
        });

        it('falls back to the bare municipality label without duplicating it', async () => {
            await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                async () => {
                    const parsed = await strategy.parse([
                        makePost(
                            90020,
                            'Известување за прекин во водоснабдувањето',
                            'Општина Струмица известува дека во моментот има прекин во водоснабдувањето.',
                            '2026-11-17T10:00:00',
                        ),
                    ]);
                    const report = at(parsed, 0);
                    assert.equal(report.locationLabel, 'Струмица');
                    assert.notEqual(report.locationLabel, 'Струмица, Струмица');
                    assert.equal(
                        report.title,
                        'Прекин во водоснабдувањето: Струмица',
                    );
                },
            );
        });

        it('decodes entities, caps prose, drops the рроор artifact and keeps the raw title', async () => {
            await withFrozenClock(
                new Date('2026-09-22T12:00:00.000Z'),
                async () => {
                    const artifactBanPost = makePost(
                        5743,
                        'Водата од чесмата на Стадионот во Струмица не е исправна за пиење',
                        '<p>Општина Струмица ги информира граѓаните дека водата од чесмата на Стадионот &#8211; бушен бунар во Струмица не е исправна за пиење.<br />\nрроор</p>',
                        '2026-09-21T10:45:51',
                    );
                    const parsed = await strategy.parse([artifactBanPost]);
                    const report = at(parsed, 0);
                    const description = present(report.description);

                    assert.match(
                        description,
                        /^Општина Струмица ги информира граѓаните дека/u,
                    );
                    assert.match(description, /–/u);
                    assert.doesNotMatch(description, /&#/u);
                    assert.match(description, /\.$/u);
                    assert.doesNotMatch(description, /рроор/u);
                    assert.equal(report.municipalityCode, 'MK0041000');
                    assert.deepEqual(report.rawPayload, {
                        postId: 5743,
                        date: '2026-09-21T10:45:51',
                        dateGmt: '2026-09-21T10:45:51',
                        link: 'https://strumica.gov.mk/post-5743/',
                        title: 'Водата од чесмата на Стадионот во Струмица не е исправна за пиење',
                    });
                },
            );
        });
    });
});

describe('OpstinaKrivogastaniStrategy', () => {
    const strategy = new OpstinaKrivogastaniStrategy(
        'https://krivogastani.test/wp-json/wp/v2/posts?categories=12&per_page=50',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([krivogastaniPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('sends a browser JSON request', async () => {
            await withFetch(
                async (input, init) => {
                    assert.equal(String(input), strategy.url);
                    const headers = new Headers(init?.headers);
                    assert.equal(headers.get('accept'), 'application/json');
                    assert.match(String(headers.get('user-agent')), /Mozilla/u);
                    return jsonResponse([krivogastaniPost]);
                },
                async () => {
                    await strategy.fetch();
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 406),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 406: provider error/,
                    );
                },
            );
        });

        it('rejects server errors', async () => {
            await withFetch(
                async () => textResponse('server error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: server error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        const makePost = (
            id: number,
            title: string,
            body: string,
            dateGmt: string,
        ) => ({
            id,
            date: dateGmt,
            date_gmt: dateGmt,
            link: `https://krivogastani.gov.mk/post-${id}/`,
            title: { rendered: title },
            content: { rendered: body },
        });

        const powerPost3311 = makePost(
            3311,
            'ИЗВЕСТУВАЊЕ за прекин на електроенергетската мрежа 22.10.2026 – Дел од с. БЕЛА ЦРКВА',
            `<h4>Општина Кривогаштани ги известува жителите дека во четврток, 22.10.2026 година, поради планирани активности на електроенергетската мрежа, ќе има прекин на електричната енергија во периодот од 09:00 до 15:00 часот во дел од с. Бела Црква.</h4>
<p><strong>Ве замолуваме за разбирање и трпение. Интервенцијата на електричната мрежа се врши со цел нејзино подобрување и обезбедување поквалитетно и постабилно снабдување со електрична енергија.</strong></p>
<p><a href="https://elektrodistribucija.mk/Grid/OutagesMap.aspx">https://elektrodistribucija.mk/Grid/OutagesMap.aspx</a></p>
<p><img decoding="async" src="https://krivogastani.gov.mk/wp-content/uploads/2026/09/y7l5d-strujadepositphotos-640821630-xl.webp" /></p>`,
            '2026-10-20T13:15:43',
        );

        const powerPost3001 = makePost(
            3001,
            'Известување за прекин на електрична енергија 28.09.2026 во периодот од 07:00 до 13:00 часот',
            `<div class="xdj266r x14z9mp xat24cr x1lziwak x1vvkbs x126k92a">
<h4 dir="auto">Општина Кривогаштани ги известува жителите дека во понеделник, 28.09.2026 година, поради планирани активности на електроенергетската мрежа, ќе има прекин на електричната енергија во периодот од 07:00 до 13:00 часот.</h4>
</div>
<p>&nbsp;</p>
<p>&nbsp;</p>
<div class="xdj266r x14z9mp xat24cr x1lziwak x1vvkbs x126k92a">
<div dir="auto"></div>
</div>
<div class="x14z9mp xat24cr x1lziwak x1vvkbs xtlvy1s x126k92a">
<div dir="auto"><strong>Ќе има прекин во следните населени места во Општина Кривогаштани: Кривогаштани, Обршани, Крушеани, , Боротино, Бела Црква, Врбјани.</strong></div>
</div>
<div dir="auto"></div>
<div dir="auto"></div>
<div class="x14z9mp xat24cr x1lziwak x1vvkbs xtlvy1s x126k92a">
<div dir="auto">Ве замолуваме за разбирање и трпение. Интервенцијата на електричната мрежа се врши со цел нејзино подобрување и обезбедување поквалитетно и постабилно снабдување со електрична енергија.</div>
</div>
</div>`,
            '2026-09-24T09:13:04',
        );

        const drainagePost = makePost(
            3319,
            'Апел до граѓаните – навремено да ги исчистат каналите и одводните површини пред своите домови',
            `<h4>Со наближувањето на претстојната есенска и зимска сезона, период во кој се зачестени врнежите од дожд и можност за зголемен водостој, апелираме до сите граѓани навремено да ги исчистат каналите и одводните површини пред своите домови.</h4>
<p><strong>Со отстранување на наносите од земја, лисја, отпад и други материјали ќе се овозможи непречено истекување на атмосферските води и ќе се намали ризикот од задржување на водата, поплавување на дворовите и оштетување на имотите.</strong><br />
<p><img fetchpriority="high" decoding="async" class="alignnone size-full wp-image-3320" src="https://krivogastani.gov.mk/wp-content/uploads/2026/10/viber_image_2026-10-22_10-02-53-870.jpg" alt="" width="1200" height="1600" /></p>`,
            '2026-10-22T08:04:43',
        );

        const pestPost = makePost(
            3041,
            'Извршена ларвицидна дезинсекција и редовна дератизација',
            `<h3>Во текот на вчерашниот ден беше извршена дополнителна ларвицидна дезинсекција и редовна дератизација.</h3>
<p>&nbsp;</p>
<p>&nbsp;</p>
<p>&nbsp;</p>`,
            '2026-09-29T08:56:06',
        );

        const publicCallPost = makePost(
            3329,
            '(РЕОБЈАВА) ЈАВЕН ПОВИК до евидентирани невработени лица со ниски квалификации',
            `<p><strong><a href="https://krivogastani.gov.mk/wp-content/uploads/2026/10/javen-povik-do-evidentirani-nevraboteni-lica-so-niski-kvalifika-1.pdf"><img decoding="async" class="alignnone wp-image-3306" src="https://krivogastani.gov.mk/wp-content/uploads/2026/10/budzhet-na-opshtina-i-gragjanski-budzhet-na-opshtina-krivogashtani-4.png" alt="" width="254" height="176" />ЈАВЕН ПОВИК до евидентирани невработени лица со ниски квалифика</a></strong></p>`,
            '2026-10-26T08:54:51',
        );

        it('maps the Kruseani potability ban onto an ongoing water report', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-08-28T12:00:00.000Z'),
                () => strategy.parse([krivogastaniPost]),
            );
            assert.equal(parsed.length, 1);
            const report = at(parsed, 0);
            assert.equal(report.source, 'opstina-krivogastani');
            assert.equal(report.category, 'water');
            assert.equal(report.municipalityCode, 'MK0050400');
            assert.equal(report.status, 'ongoing');
            assert.equal(report.endsAt, null);
            assert.equal(
                report.startsAt?.toISOString(),
                '2026-08-27T11:48:47.000Z',
            );
            assert.equal(report.externalId.length, 32);
            assert.equal(report.externalId, hashExternalId(2455));
            assert.equal(report.title, 'Забрана за вода за пиење: Крушеани');
            assert.equal(report.locationLabel, 'Крушеани, Кривогаштани');
        });

        it('keeps the ban ongoing at exactly 14d and ends it at 14d + 1ms', async () => {
            const atTtl = await withFrozenClock(
                new Date('2026-09-10T11:48:47.000Z'),
                () => strategy.parse([krivogastaniPost]),
            );
            assert.equal(at(atTtl, 0).status, 'ongoing');

            const pastTtl = await withFrozenClock(
                new Date('2026-09-10T11:48:47.001Z'),
                () => strategy.parse([krivogastaniPost]),
            );
            const report = at(pastTtl, 0);
            assert.equal(report.status, 'ended');
            assert.equal(report.endsAt, null);
        });

        it('age-gates an undated outage at 3 days', async () => {
            const post = makePost(
                91001,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека поради дефект има прекин во водоснабдувањето во населено место Боротино.',
                '2026-11-14T10:00:00',
            );
            const atTtl = await withFrozenClock(
                new Date('2026-11-17T10:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(at(atTtl, 0).status, 'ongoing');

            const pastTtl = await withFrozenClock(
                new Date('2026-11-17T10:00:00.001Z'),
                () => strategy.parse([post]),
            );
            const report = at(pastTtl, 0);
            assert.equal(report.status, 'ended');
            assert.equal(report.endsAt, null);
        });

        it('builds a scheduled window for a future dated outage', async () => {
            const post = makePost(
                91002,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека во четврток, 22.10.2026 година, поради дефект, ќе има прекин во водоснабдувањето во периодот од 09:00 до 15:00 часот во населено место Бела Црква.',
                '2026-10-20T09:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-10-20T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(report.status, 'scheduled');
            assert.equal(
                report.startsAt?.toISOString(),
                '2026-10-22T07:00:00.000Z',
            );
            assert.equal(
                report.endsAt?.toISOString(),
                '2026-10-22T13:00:00.000Z',
            );
            assert.equal(report.locationLabel, 'Бела Црква, Кривогаштани');
        });

        it('ends a past dated outage window', async () => {
            const post = makePost(
                91003,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека на 22.10.2026 година ќе има прекин во водоснабдувањето во периодот од 09:00 до 15:00 часот во населено место Бела Црква.',
                '2026-10-20T09:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-10-23T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(report.status, 'ended');
            assert.equal(
                report.endsAt?.toISOString(),
                '2026-10-22T13:00:00.000Z',
            );
        });

        it('spans a multi-day outage window across both local days', async () => {
            const post = makePost(
                91004,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека ќе има прекин во водоснабдувањето во периодот од 20.10.2026 до 25.10.2026 во населено место Бела Црква.',
                '2026-10-15T09:00:00',
            );
            const mid = await withFrozenClock(
                new Date('2026-10-22T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const midReport = at(mid, 0);
            assert.equal(midReport.status, 'ongoing');
            assert.equal(
                midReport.startsAt?.toISOString(),
                '2026-10-19T22:00:00.000Z',
            );
            assert.equal(
                midReport.endsAt?.toISOString(),
                '2026-10-25T22:59:59.999Z',
            );

            const after = await withFrozenClock(
                new Date('2026-10-27T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(at(after, 0).status, 'ended');
        });

        it('emits no standalone rows for an all-clear or ban lift', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            91005,
                            'Водата во Крушеани е безбедна и исправна за пиење',
                            'Општина Кривогаштани известува дека водата во населено место Крушеани е здравствено исправна и безбедна за пиење.',
                            '2026-11-17T10:00:00',
                        ),
                        makePost(
                            91009,
                            'Укината забраната во Крушеани',
                            'Општина Кривогаштани известува дека забраната за вода за пиење е укината.',
                            '2026-11-17T11:00:00',
                        ),
                    ]),
            );
            assert.deepEqual(parsed, []);
        });

        it('drops electricity notices before any water matching', async () => {
            for (const post of [
                powerPost3311,
                krivogastaniPowerPost,
                powerPost3001,
            ]) {
                assert.deepEqual(await strategy.parse([post]), []);
            }
            assert.deepEqual(
                await strategy.parse([
                    powerPost3311,
                    krivogastaniPowerPost,
                    powerPost3001,
                ]),
                [],
            );
        });

        it('drops drainage, pest-control and PDF-only public-call posts', async () => {
            for (const post of [drainagePost, pestPost, publicCallPost]) {
                assert.deepEqual(await strategy.parse([post]), []);
            }
        });

        it('emits exactly one row from the seven real fixtures', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-08-28T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        krivogastaniPost,
                        powerPost3311,
                        krivogastaniPowerPost,
                        powerPost3001,
                        drainagePost,
                        pestPost,
                        publicCallPost,
                    ]),
            );
            assert.equal(parsed.length, 1);
            assert.equal(at(parsed, 0).rawPayload.postId, 2455);
        });

        it('extracts a settlement after "во дел од с."', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            91006,
                            'Известување за прекин во водоснабдувањето',
                            'Општина Кривогаштани известува дека ќе има прекин во водоснабдувањето во дел од с. Бела Црква.',
                            '2026-11-17T10:00:00',
                        ),
                    ]),
            );
            assert.equal(
                at(parsed, 0).locationLabel,
                'Бела Црква, Кривогаштани',
            );
        });

        it('fans out a comma-and-и settlement list into one row per village', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            91007,
                            'Известување за прекин во водоснабдувањето',
                            'Општина Кривогаштани известува дека ќе има прекин во водоснабдувањето во следните населени места: Бела Црква, Врбјани и Воѓани.',
                            '2026-11-17T10:00:00',
                        ),
                    ]),
            );
            assert.equal(parsed.length, 3);
            const villages = ['Бела Црква', 'Врбјани', 'Воѓани'];
            for (const [index, village] of villages.entries()) {
                const row = at(parsed, index);
                assert.equal(row.locationLabel, `${village}, Кривогаштани`);
                assert.equal(
                    row.title,
                    `Прекин во водоснабдувањето: ${village}`,
                );
                assert.equal(
                    row.externalId,
                    hashExternalId(91007, village.toLowerCase()),
                );
            }
            assert.equal(
                new Set(parsed.map((row) => row.externalId)).size,
                parsed.length,
            );
        });

        it('falls back to the bare municipality label', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            91008,
                            'Известување за прекин во водоснабдувањето',
                            'Општина Кривогаштани известува дека ќе има прекин во водоснабдувањето.',
                            '2026-11-17T10:00:00',
                        ),
                    ]),
            );
            const report = at(parsed, 0);
            assert.equal(report.locationLabel, 'Кривогаштани');
            assert.equal(
                report.title,
                'Прекин во водоснабдувањето: Кривогаштани',
            );
        });

        it('cleans the prose header and keeps the raw title', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-08-28T12:00:00.000Z'),
                () => strategy.parse([krivogastaniPost]),
            );
            const report = at(parsed, 0);
            const description = present(report.description);
            assert.match(description, /^Се известуваат корисниците на/u);
            assert.doesNotMatch(description, /\u00a0/u);
            assert.doesNotMatch(description, /</u);
            assert.doesNotMatch(description, /&nbsp;/iu);
            assert.doesNotMatch(description, /https?:/iu);
            assert.match(description, /\.$/u);
            assert.deepEqual(report.rawPayload, {
                postId: 2455,
                date: '2026-08-27T13:48:47',
                dateGmt: '2026-08-27T11:48:47',
                link: 'https://krivogastani.gov.mk/javnata-cheshma-so-kisela-voda-vo-krushea/',
                title: 'Јавната чешма со кисела вода во Крушеани не е здравствено исправна за пиење',
            });
        });

        it('drops a power notice phrased only with електрична', async () => {
            const plain = makePost(
                92001,
                'Известување за прекин на електрична енергија',
                'Општина Кривогаштани известува дека ќе има прекин на електрична енергија во периодот од 09:00 до 15:00 часот.',
                '2026-10-20T09:00:00',
            );
            assert.deepEqual(await strategy.parse([plain]), []);

            const incidental = makePost(
                92002,
                'Известување за прекин на електрична енергија',
                'Општина Кривогаштани известува дека поради активности на електричната мрежа ќе има прекин, а водоснабдувањето останува стабилно.',
                '2026-10-20T09:00:00',
            );
            assert.deepEqual(await strategy.parse([incidental]), []);
        });

        it('does not treat a negated прекин as a water outage', async () => {
            const negated = makePost(
                92003,
                'Известување за водата',
                'Општина Кривогаштани известува дека нема прекин на водата во населено место Боротино.',
                '2026-11-17T10:00:00',
            );
            assert.deepEqual(await strategy.parse([negated]), []);

            const ban = makePost(
                92004,
                'Забрана за користење на водата за пиење во Крушеани',
                'Водата во населено место Крушеани не е здравствено исправна за пиење, но без прекин на водата.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([ban]),
            );
            assert.equal(
                at(parsed, 0).title,
                'Забрана за вода за пиење: Крушеани',
            );
        });

        it('parses HH.MM hour ranges', async () => {
            const post = makePost(
                92005,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека на 22.10.2026 година ќе има прекин во водоснабдувањето во периодот од 18.00 до 20.00 часот во населено место Бела Црква.',
                '2026-10-20T09:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-10-20T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(report.status, 'scheduled');
            assert.equal(
                report.startsAt?.toISOString(),
                '2026-10-22T16:00:00.000Z',
            );
            assert.equal(
                report.endsAt?.toISOString(),
                '2026-10-22T18:00:00.000Z',
            );
        });

        it('prefers a single-place anchor over a body list', async () => {
            const post = makePost(
                92006,
                'Известување за прекин во водоснабдувањето во населено место Крушеани',
                'Општина Кривогаштани известува дека ќе има прекин во водоснабдувањето во следните населени места: Бела Црква, Врбјани и Воѓани.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(at(parsed, 0).locationLabel, 'Крушеани, Кривогаштани');
        });

        it('canonicalises known settlement names in a village list', async () => {
            const post = makePost(
                92007,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека ќе има прекин во водоснабдувањето во следните населени места: ПАШИНО РУВЦИ, ОБРШАНИ, КРУШЕАНИ.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(parsed.length, 3);
            const labels = [
                'Пашино Рувци, Кривогаштани',
                'Обршани, Кривогаштани',
                'Крушеани, Кривогаштани',
            ];
            for (const [index, label] of labels.entries()) {
                assert.equal(at(parsed, index).locationLabel, label);
            }
        });

        it('canonicalises each village of an ALL-CAPS comma-and-и list', async () => {
            const post = makePost(
                92017,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека ќе има прекин во водоснабдувањето во следните населени места: ПАШИНО РУВЦИ, ОБРШАНИ И КРУШЕАНИ.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(parsed.length, 3);
            const labels = [
                'Пашино Рувци, Кривогаштани',
                'Обршани, Кривогаштани',
                'Крушеани, Кривогаштани',
            ];
            for (const [index, label] of labels.entries()) {
                assert.equal(at(parsed, index).locationLabel, label);
            }
        });

        it('does not truncate a village list at a doubled comma', async () => {
            const post = makePost(
                92008,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека ќе има прекин во водоснабдувањето во следните населени места: Кривогаштани, Обршани, Крушеани, , Боротино, Бела Црква, Врбјани.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(parsed.length, 6);
            const labels = [
                'Кривогаштани',
                'Обршани, Кривогаштани',
                'Крушеани, Кривогаштани',
                'Боротино, Кривогаштани',
                'Бела Црква, Кривогаштани',
                'Врбјани, Кривогаштани',
            ];
            const villages = [
                'Кривогаштани',
                'Обршани',
                'Крушеани',
                'Боротино',
                'Бела Црква',
                'Врбјани',
            ];
            for (const [index, village] of villages.entries()) {
                const row = at(parsed, index);
                assert.equal(row.locationLabel, labels[index]);
                assert.equal(
                    row.externalId,
                    hashExternalId(92008, village.toLowerCase()),
                );
            }
            assert.equal(
                new Set(parsed.map((row) => row.externalId)).size,
                parsed.length,
            );
        });
        it('keeps a ban dominant when the network water is called safe', async () => {
            const post = makePost(
                92010,
                'Известување за водата во Рич',
                'Општина Кривогаштани известува дека водоводната мрежа е безбедна за пиење, а водата од чесмата во населено место Крушеани не е исправна за пиење.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(report.status, 'ongoing');
            assert.equal(report.endsAt, null);
            assert.equal(report.title, 'Забрана за вода за пиење: Крушеани');
        });

        it('keeps a water outage whose body mentions a power cut', async () => {
            const post = makePost(
                92011,
                'Известување за прекин во водоснабдувањето во населено место Обршани',
                'Поради прекин на електрична енергија не работи пумпата и во моментот има прекин во водоснабдувањето во населено место Обршани.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(parsed.length, 1);
            const report = at(parsed, 0);
            assert.equal(report.title, 'Прекин во водоснабдувањето: Обршани');
            assert.equal(report.locationLabel, 'Обршани, Кривогаштани');
            assert.equal(report.status, 'ongoing');
            assert.equal(report.endsAt, null);
        });

        it('ends an undated outage whose body says it is finished', async () => {
            const post = makePost(
                92013,
                'Известување за водата во Врбјани',
                'Општина Кривогаштани известува дека во моментот има прекин во водоснабдувањето во населено место Врбјани. Снабдувањето е нормализирано.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(report.status, 'ended');
            assert.equal(report.endsAt, null);
        });

        it('ends a dated outage window when closure wording is present', async () => {
            const post = makePost(
                92014,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека на 22.10.2026 година ќе има прекин во водоснабдувањето во периодот од 09:00 до 15:00 часот во населено место Бела Црква. Прекинот е завршен.',
                '2026-10-20T09:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-10-20T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(report.status, 'ended');
            assert.equal(
                report.endsAt?.toISOString(),
                '2026-10-22T13:00:00.000Z',
            );
        });

        it('keeps prose inside links and strips bare URLs', async () => {
            const withLink = makePost(
                92015,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека има прекин во водоснабдувањето во населено место Боротино. <a href="https://krivogastani.gov.mk/wp-content/uploads/2026/10/izvestuvanie.pdf">дополнителни информации</a>',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([withLink]),
            );
            const description = present(at(parsed, 0).description);
            assert.match(description, /дополнителни информации/u);
            assert.doesNotMatch(description, /https?:/iu);
            assert.doesNotMatch(description, /\.pdf/iu);
            assert.doesNotMatch(description, /</u);

            const urlText = makePost(
                92016,
                'Известување за прекин во водоснабдувањето',
                'Општина Кривогаштани известува дека има прекин во водоснабдувањето во населено место Боротино. Види <a href="https://x.mk/a">https://x.mk/a</a>.',
                '2026-11-17T10:00:00',
            );
            const urlParsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([urlText]),
            );
            const urlDescription = present(at(urlParsed, 0).description);
            assert.doesNotMatch(urlDescription, /https?:/iu);
            assert.doesNotMatch(urlDescription, / \./u);
            assert.doesNotMatch(urlDescription, / {2}/u);
        });
        it('is idempotent across repeated parses of the same batch', async () => {
            const batch = [
                krivogastaniPost,
                powerPost3311,
                krivogastaniPowerPost,
                drainagePost,
                pestPost,
                publicCallPost,
            ];
            await withFrozenClock(
                new Date('2026-08-28T12:00:00.000Z'),
                async () => {
                    const first = await strategy.parse(batch);
                    const second = await strategy.parse(batch);
                    assert.deepEqual(first, second);
                },
            );
        });
    });
});

describe('OpstinaGevgelijaStrategy', () => {
    const strategy = new OpstinaGevgelijaStrategy(
        'https://gevgelija.test/wp-json/wp/v2/posts?per_page=50',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    describe('fetch()', () => {
        it('fetches and validates the upstream payload', async () => {
            await withFetch(
                async () => jsonResponse([gevgelijaPost]),
                async () => {
                    const result = await strategy.fetch();
                    assert.ok(Array.isArray(result));
                },
            );
        });

        it('sends a browser JSON request', async () => {
            await withFetch(
                async (input, init) => {
                    assert.equal(String(input), strategy.url);
                    const headers = new Headers(init?.headers);
                    assert.equal(headers.get('accept'), 'application/json');
                    assert.match(String(headers.get('user-agent')), /Mozilla/u);
                    return jsonResponse([gevgelijaPost]);
                },
                async () => {
                    await strategy.fetch();
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 406),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 406: provider error/,
                    );
                },
            );
        });

        it('rejects server errors', async () => {
            await withFetch(
                async () => textResponse('server error', 500),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 500: server error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        const makePost = (
            id: number,
            title: string,
            body: string,
            dateGmt: string,
        ) => ({
            id,
            date: dateGmt,
            date_gmt: dateGmt,
            link: `https://gevgelija.gov.mk/post-${id}/`,
            title: { rendered: title },
            content: { rendered: body },
        });

        const roadRegimePost = makePost(
            18687,
            '09 – 11 јули: Внимателно возење на патот Гевгелија – Смрдлива Вода поради активности за расчистување одрони',
            '\n<p class="wp-block-paragraph">ЈП „Македонија пат“- Секција Гевгелија, во координација со Општина Гевгелија, ги известува граѓаните и сите учесници во сообраќајот дека во периодот од 9 до 11 јули 2026 година се спроведуваат активности за машинско расчистување на одрони на регионалниот пат Гевгелија &#8211; Смрдлива Вода.</p>\n\n<p class="wp-block-paragraph">За непречено извршување на работите е воспоставен времен режим, при што сообраќајот се одвива наизменично по една сообраќајна лента. Се упатува апел до сите учесници во сообраќајот да се движат со зголемена внимателност и да ја приспособат брзината на движење, со цел безбедно одвивање на сообраќајот и непречено спроведување на активностите.</p>\n',
            '2026-07-09T07:58:37',
        );

        const racePost = makePost(
            14750,
            'Гевгелија во пресрет на 5. јубилејна „November Run 2025“: Апел до граѓаните да го почитуваат сообраќајниот режим',
            `\n<p class="wp-block-paragraph">Инклузивната трка, што ја организира Фондацијата „Ице Бегов“ &#8211; Скопје во соработка со АК „7 Ноември“- Гевгелија, ќе се одржи на 15 ноември (сабота), започнувајќи во 12:30 часот, по што следуваат детските трки од 13:30 до 15:00 часот. Главната трка е закажана за 16 ноември (недела), со старт во 10:00 часот.</p>\n\n\n\n<p class="wp-block-paragraph">Поради одржувањето на настанот, на 15 ноември, од 12:00 до 16:00 часот ќе бидат затворени улиците: „7 Ноември“ (од Амамот до „Кит-го“), „Димитар Влахов“ (до раскрсницата со улица „Ристо Фаршинин“), „Ристо Фаршинин“, „Скопска“ и „Гевгелиски партизански одреди“.</p>\n\n\n\n<p class="wp-block-paragraph">На 16 ноември, од 09:00 до 11:30 часот ќе бидат затворени улиците: „7 Ноември“ (од кружен тек- Алатница- „Кит-го“), „Ристо Фаршинин“, „Мирче Ацев“, „Таља Бикова“, „Слободан Митров Данко“ (од раскрсницата кај „Тајм аут“ до кружниот тек кај Полицијата), булевар „Гевгелија“, „Миле Пецанов“, „Деко Ковачев“ (од „Џуми“ до улица „Караорман“) и „Радован Ковачевиќ“.</p>`,
            '2025-11-14T16:57:00',
        );

        const waterNetworkPrPost = makePost(
            18505,
            'Нова водоводна мрежа во „Мрзенски Рид“: започна изградбата на цевководот на улица „Александар Бел“',
            'Општина Гевгелија известува дека започна изградбата на нова водоводна мрежа, со што ќе се обезбеди сигурно и квалитетно водоснабдување за жителите.',
            '2026-11-10T10:00:00',
        );

        const pestPost = makePost(
            17159,
            'Реализирано второто ларвицидно прскање против комарци во општина Гевгелија',
            'Активностите се спроведоа долж коритото на реката Вардар каде постојат поволни услови за задржување на вода и развој на комарци.',
            '2026-07-20T10:00:00',
        );

        const eWastePost = makePost(
            20670,
            'Нови специјализирани контејнери за електричен и електронски отпад на повеќе локации во Гевгелија',
            'Поставени се контејнери за електричен и електронски отпад.',
            '2026-11-01T10:00:00',
        );

        const pdfPost = makePost(
            20901,
            'Јавно излагање на проектна програма',
            '<div class="wp-block-file"><a href="https://gevgelija.gov.mk/wp-content/uploads/2026/10/oglas-javno-izlaganje-proektna-programa.pdf">oglas-javno-izlaganje-proektna-programa</a><a href="https://gevgelija.gov.mk/wp-content/uploads/2026/10/oglas-javno-izlaganje-proektna-programa.pdf" class="wp-block-file__button" download>Преземи</a></div>',
            '2026-10-20T10:00:00',
        );

        const festivalPost = makePost(
            12440,
            'Меѓународниот фестивал „Гевгелиско културно лето“ официјално затворен',
            'Фестивалот заврши со концерт.',
            '2025-08-20T10:00:00',
        );

        it('maps the Negorci fountain ban onto ongoing fan-out water reports', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-10-17T12:00:00.000Z'),
                () => strategy.parse([gevgelijaPost]),
            );
            assert.equal(parsed.length, 3);
            const villages = ['Негорци', 'Конско', 'Смрдлива Вода'];

            for (const [index, village] of villages.entries()) {
                const report = at(parsed, index);
                assert.equal(report.category, 'water');
                assert.equal(report.status, 'ongoing');
                assert.equal(report.endsAt, null);
                assert.equal(
                    report.startsAt?.toISOString(),
                    '2026-10-15T11:48:21.000Z',
                );
                assert.equal(report.municipalityCode, 'MK0040500');
                assert.equal(
                    report.title,
                    `Забрана за вода за пиење: ${village}`,
                );
                assert.equal(report.locationLabel, `${village}, Гевгелија`);
                assert.equal(
                    report.externalId,
                    hashExternalId(19732, village.toLowerCase()),
                );
            }
            assert.equal(
                new Set(parsed.map((row) => row.externalId)).size,
                parsed.length,
            );

            const report = at(parsed, 0);
            const description = present(report.description);
            assert.match(description, /^Водата од пет јавни чешми/u);
            assert.match(
                description,
                /Станува збор за природната чешма „Мурџева“ во Негорци/u,
            );
            assert.doesNotMatch(description, /</u);
            assert.doesNotMatch(description, /https?:/iu);
            assert.doesNotMatch(description, /⚠/u);
            assert.doesNotMatch(description, / {2}/u);
            assert.match(description, /\.$/u);

            assert.deepEqual(report.rawPayload, {
                postId: 19732,
                date: '2026-10-15T11:48:21',
                dateGmt: '2026-10-15T11:48:21',
                link: gevgelijaPost.link,
                title: 'Водата од пет чешми во Негорци, Конско и Смрдлива Вода не е безбедна за пиење: Поставени табли со предупредување',
            });
        });

        it('keeps the ban ongoing at exactly 14d and ends it at 14d + 1ms', async () => {
            const atTtl = await withFrozenClock(
                new Date('2026-10-29T11:48:21.000Z'),
                () => strategy.parse([gevgelijaPost]),
            );
            assert.equal(at(atTtl, 0).status, 'ongoing');

            const pastTtl = await withFrozenClock(
                new Date('2026-10-29T11:48:21.001Z'),
                () => strategy.parse([gevgelijaPost]),
            );
            const report = at(pastTtl, 0);
            assert.equal(report.status, 'ended');
            assert.equal(report.endsAt, null);
        });

        it('keeps a ban dominant when the network water is called safe', async () => {
            const post = makePost(
                92020,
                'Известување за водата',
                'Општина Гевгелија известува дека водоводната мрежа е безбедна за пиење, а водата од чешмата „Мурџева“ во Негорци не е исправна за пиење.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(report.status, 'ongoing');
            assert.equal(report.title, 'Забрана за вода за пиење: Негорци');
            assert.equal(report.locationLabel, 'Негорци, Гевгелија');
        });

        it('emits no standalone rows for an all-clear or ban lift', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            92021,
                            'Водата во Негорци е здравствено исправна',
                            'Општина Гевгелија известува дека водата во Негорци е здравствено исправна и безбедна за пиење.',
                            '2026-11-17T10:00:00',
                        ),
                        makePost(
                            92029,
                            'Укината забраната во Негорци',
                            'Општина Гевгелија известува дека забраната за вода за пиење е укината.',
                            '2026-11-17T11:00:00',
                        ),
                    ]),
            );
            assert.deepEqual(parsed, []);
        });

        it('maps the regional road regime onto a timed road report', async () => {
            const inside = await withFrozenClock(
                new Date('2026-07-10T12:00:00.000Z'),
                () => strategy.parse([roadRegimePost]),
            );
            const report = at(inside, 0);
            assert.equal(report.category, 'road');
            assert.equal(report.status, 'ongoing');
            assert.equal(report.externalId, hashExternalId(18687));
            assert.equal(
                report.startsAt?.toISOString(),
                '2026-07-08T22:00:00.000Z',
            );
            assert.equal(
                report.endsAt?.toISOString(),
                '2026-07-11T21:59:59.999Z',
            );
            assert.equal(
                report.title,
                'Времен режим на сообраќај: регионалниот пат Гевгелија – Смрдлива Вода',
            );
            assert.equal(
                report.locationLabel,
                'регионалниот пат Гевгелија – Смрдлива Вода',
            );

            const later = await withFrozenClock(
                new Date('2026-09-01T12:00:00.000Z'),
                () => strategy.parse([roadRegimePost]),
            );
            assert.equal(at(later, 0).status, 'ended');
        });

        it('spans both race-day street closures in one road window', async () => {
            const inside = await withFrozenClock(
                new Date('2025-11-15T12:00:00.000Z'),
                () => strategy.parse([racePost]),
            );
            const report = at(inside, 0);
            assert.equal(report.category, 'road');
            assert.equal(report.status, 'ongoing');
            assert.equal(report.title, 'Сообраќајно известување: Гевгелија');
            assert.equal(report.locationLabel, 'Гевгелија');
            assert.equal(
                report.startsAt?.toISOString(),
                '2025-11-15T11:00:00.000Z',
            );
            assert.equal(
                report.endsAt?.toISOString(),
                '2025-11-16T10:30:00.000Z',
            );

            const later = await withFrozenClock(
                new Date('2025-11-17T12:00:00.000Z'),
                () => strategy.parse([racePost]),
            );
            assert.equal(at(later, 0).status, 'ended');
        });

        it('age-gates an undated road notice at 7 days', async () => {
            const post = makePost(
                92022,
                'Известување за сообраќај',
                'Општина Гевгелија известува дека е воспоставен времен режим на сообраќај поради работи.',
                '2026-11-10T10:00:00',
            );
            const atTtl = await withFrozenClock(
                new Date('2026-11-17T10:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(at(atTtl, 0).status, 'ongoing');

            const pastTtl = await withFrozenClock(
                new Date('2026-11-17T10:00:00.001Z'),
                () => strategy.parse([post]),
            );
            const report = at(pastTtl, 0);
            assert.equal(report.status, 'ended');
            assert.equal(report.endsAt, null);
        });

        it('ends closed outages and closed road notices', async () => {
            const outage = makePost(
                92023,
                'Известување за водата',
                'Општина Гевгелија известува дека во моментот има прекин во водоснабдувањето во Негорци. Прекинот е завршен.',
                '2026-11-17T10:00:00',
            );
            const road = makePost(
                92024,
                'Известување за сообраќај',
                'Општина Гевгелија известува дека е воспоставен времен режим на сообраќај поради работи. Режимот е завршен.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([outage, road]),
            );
            assert.equal(parsed.length, 2);
            for (const report of parsed) {
                assert.equal(report.status, 'ended');
                assert.equal(report.endsAt, null);
            }
        });

        it('keeps a water outage whose body mentions a power cut', async () => {
            const post = makePost(
                92025,
                'Известување за прекин во водоснабдувањето во Негорци',
                'Поради прекин на електрична енергија не работи пумпата и во моментот има прекин во водоснабдувањето.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(parsed.length, 1);
            const report = at(parsed, 0);
            assert.equal(report.category, 'water');
            assert.equal(report.title, 'Прекин во водоснабдувањето: Негорци');
            assert.equal(report.status, 'ongoing');
            assert.equal(report.endsAt, null);
        });

        it('drops water-network PR, pest control, e-waste, PDF-only and festival noise', async () => {
            for (const post of [
                waterNetworkPrPost,
                pestPost,
                eWastePost,
                pdfPost,
                festivalPost,
            ]) {
                assert.deepEqual(await strategy.parse([post]), []);
            }
        });

        it('emits five rows from the two road notices and the three-village ban', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-10-17T12:00:00.000Z'),
                () => strategy.parse([gevgelijaPost, roadRegimePost, racePost]),
            );
            assert.equal(parsed.length, 5);
            assert.deepEqual(parsed.map((report) => report.category).sort(), [
                'road',
                'road',
                'water',
                'water',
                'water',
            ]);
            const water = parsed.filter(
                (report) => report.category === 'water',
            );
            assert.equal(
                new Set(water.map((report) => report.externalId)).size,
                3,
            );
        });

        it('does not treat a non-potable pool with no drinking context as a ban', async () => {
            const post = makePost(
                92030,
                'Известување за базенот',
                'Водата во базенот не е безбедна поради чистење.',
                '2026-11-17T10:00:00',
            );
            assert.deepEqual(await strategy.parse([post]), []);
        });

        it('does not treat a negated closure word as closed', async () => {
            const road = makePost(
                92031,
                'Известување за сообраќај',
                'Општина Гевгелија известува дека е воспоставен времен режим додека не се завршени работите.',
                '2026-11-10T10:00:00',
            );
            const roadParsed = await withFrozenClock(
                new Date('2026-11-11T12:00:00.000Z'),
                () => strategy.parse([road]),
            );
            const roadReport = at(roadParsed, 0);
            assert.equal(roadReport.status, 'ongoing');
            assert.equal(roadReport.endsAt, null);

            const outage = makePost(
                92032,
                'Известување за водата',
                'Општина Гевгелија известува дека во моментот има прекин во водоснабдувањето. Прекинот не е укинат.',
                '2026-11-17T10:00:00',
            );
            const outageParsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([outage]),
            );
            const outageReport = at(outageParsed, 0);
            assert.equal(outageReport.status, 'ongoing');
            assert.equal(outageReport.endsAt, null);
        });

        it('rolls the year over for a road window earlier than the publish month', async () => {
            const post = makePost(
                92033,
                'Известување за сообраќај',
                'Општина Гевгелија известува дека на 10 јануари, од 08:00 до 12:00 часот ќе бидат затворени улиците: „7 Ноември“.',
                '2026-12-20T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-12-20T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(report.status, 'scheduled');
            assert.equal(
                report.startsAt?.toISOString(),
                '2027-01-10T07:00:00.000Z',
            );
            assert.equal(
                report.endsAt?.toISOString(),
                '2027-01-10T11:00:00.000Z',
            );
        });

        it('stops the regional road name before a trailing sentence', async () => {
            const post = makePost(
                92034,
                'Известување за сообраќај',
                'Општина Гевгелија известува дека е воспоставен времен режим на регионалниот пат Гевгелија – Смрдлива Вода Се известуваат граѓаните да возат внимателно.',
                '2026-11-10T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-11T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            const report = at(parsed, 0);
            assert.equal(
                report.title,
                'Времен режим на сообраќај: регионалниот пат Гевгелија – Смрдлива Вода',
            );
            assert.equal(
                report.locationLabel,
                'регионалниот пат Гевгелија – Смрдлива Вода',
            );
        });

        it('extracts a capitalised fountain mention case-insensitively', async () => {
            const post = makePost(
                92035,
                'Известување за водата',
                'Општина Гевгелија известува дека Чешмата во Конско не е исправна за пиење.',
                '2026-11-17T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(at(parsed, 0).locationLabel, 'Конско, Гевгелија');
        });
        it('is idempotent across repeated parses of the same batch', async () => {
            const batch = [
                gevgelijaPost,
                roadRegimePost,
                racePost,
                waterNetworkPrPost,
                pestPost,
            ];
            await withFrozenClock(
                new Date('2026-10-17T12:00:00.000Z'),
                async () => {
                    const first = await strategy.parse(batch);
                    const second = await strategy.parse(batch);
                    assert.deepEqual(first, second);
                },
            );
        });
    });
});

describe('EsmHeatingStrategy', () => {
    const placeResolver = createFakePlaceResolver((munCode, label) => {
        if (!munCode || !label) return null;
        const lower = (label.split(',')[0] ?? '').toLowerCase();
        const street = (
            osmId: string,
            name: string,
            lng: number,
            lat: number,
        ) => ({ osmId, kind: 'street' as const, name, lng, lat });
        const nb = (osmId: string, name: string, lng: number, lat: number) => ({
            osmId,
            kind: 'neighborhood' as const,
            name,
            lng,
            lat,
        });

        if (munCode === 'MK0080907') {
            if (lower.includes('московска'))
                return street('way/1001', 'Московска', 21.387, 42.002);
            if (lower.includes('осло'))
                return street('way/1013', 'Осло', 21.386, 42.003);
            if (lower.includes('јуриј гагарин'))
                return street('way/1014', 'Јуриј Гагарин', 21.388, 42.001);
            if (lower.includes('будимпештанска'))
                return street('way/1015', 'Будимпештанска', 21.385, 42.002);
            if (lower.includes('лондонска'))
                return street('way/1016', 'Лондонска', 21.389, 42.003);
            if (lower.includes('митрополит теодосиј гологанов'))
                return street(
                    'way/1017',
                    'Митрополит Теодосиј Гологанов',
                    21.384,
                    42.0,
                );
            if (lower.includes('партизански одреди'))
                return street('way/1018', 'Партизански одреди', 21.401, 42.004);
            if (lower.includes('тафталиџе 2'))
                return nb('node/1002', 'Тафталиџе 2', 21.3854, 42.0019);
            if (lower.includes('карпош 1'))
                return nb('node/1025', 'Карпош 1', 21.4133, 42.0038);
            // Љубица Георгиева intentionally omitted to test mixed fallback
        }
        if (munCode === 'MK0080903') {
            if (lower.includes('мирче ацев'))
                return street('way/1019', 'Мирче Ацев', 21.442, 41.991);
            if (lower.includes('никола карев'))
                return street(
                    'way/1003',
                    'Булевар Никола Карев',
                    21.445,
                    41.992,
                );
            if (lower.includes('11 октомври'))
                return street('way/1020', '11 Октомври', 21.434, 41.991);
            if (lower.includes('славко јаневски'))
                return street('way/1021', 'Славко Јаневски', 21.439, 41.99);
            if (lower.includes('васил ѓоргов'))
                return street('way/1011', 'Васил Ѓоргов', 21.425, 41.995);
            if (lower.includes('козара'))
                return street('way/1012', 'Козара', 21.426, 41.993);
            if (lower.includes('партизански одреди'))
                return street('way/1026', 'Партизански одреди', 21.418, 42.0);
            if (lower.includes('пролет') && lower.startsWith('ул.'))
                return street('way/1022', 'Пролет', 21.441, 41.991);
            if (lower.includes('пролет'))
                return nb('node/1004', 'Пролет', 21.4418, 41.9909);
            if (lower.includes('дебар маало'))
                return nb('node/1027', 'Дебар Маало', 21.4201, 42.0016);
        }
        if (munCode === 'MK0080901') {
            if (lower.includes('венјамин мачуковски'))
                return street(
                    'way/1023',
                    'Венјамин Мачуковски',
                    21.454,
                    41.986,
                );
            if (lower.includes('фрањо клуз'))
                return street('way/1007', 'Фрањо Клуз', 21.455, 41.988);
            if (lower.includes('стар аеродром'))
                return nb('node/1005', 'Стар Аеродром', 21.4537, 41.9858);
        }
        if (munCode === 'MK0080908') {
            if (lower.includes('кисела вода'))
                return nb('node/1006', 'Кисела Вода', 21.4399, 41.9784);
        }
        if (munCode === 'MK0080904') {
            if (lower.includes('крсте мисирков'))
                return street('way/1008', 'Крсте Мисирков', 21.439, 42.001);
            if (lower.includes('покриена чаршија'))
                return street('way/1024', 'Покриена чаршија', 21.436, 42.002);
            if (lower.includes('прохор пчински'))
                return street('way/1028', 'Прохор Пчински', 21.437, 42.003);
            if (lower.includes('стара скопска чаршија'))
                return nb(
                    'node/1029',
                    'Стара скопска чаршија',
                    21.4365,
                    42.0015,
                );
            // Евлија Челебија intentionally omitted
        }
        if (munCode === 'MK0080905') {
            if (lower.includes('јордан мијалков'))
                return street('way/1010', 'Јордан Мијалков', 21.46, 42.0);
        }
        return null;
    });

    const strategy = new EsmHeatingStrategy(
        'https://esm-snabduvanje.mk/?rest_route=/wp/v2/posts&per_page=20&_fields=id,date,date_gmt,link,title,content',
        '*/30 * * * *',
        placeResolver,
    );

    const makePost = (
        id: number,
        title: string,
        htmlBody: string,
        date = '2026-12-09T11:42:40',
    ) => ({
        id,
        date,
        date_gmt: date,
        link: `https://esm-snabduvanje.mk/?p=${id}`,
        title: { rendered: title },
        content: { rendered: htmlBody },
    });

    describe('fetch()', () => {
        it('sends browser JSON headers and validates the response array', async () => {
            let capturedHeaders: Headers | undefined;
            await withFetch(
                async (_input, init) => {
                    capturedHeaders = new Headers(init?.headers);
                    return jsonResponse([esmHeatingPost]);
                },
                async () => {
                    const result = await strategy.fetch();
                    assert.equal(result.length, 1);
                    assert.equal(at(result, 0).id, 3917);
                    assert.equal(
                        capturedHeaders?.get('accept'),
                        'application/json',
                    );
                    assert.match(
                        capturedHeaders?.get('user-agent') ?? '',
                        /Mozilla\/5\.0/,
                    );
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('service unavailable', 503),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 503: service unavailable/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('strips Elementor chrome, fans out per geocoded street, expands shorthand, and falls back ungeocodable streets to neighborhood', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-12-09T13:00:00.000Z'),
                () => strategy.parse([esmHeatingPost]),
            );
            // 6 geocoded streets (incl. shorthand Митрополит Т.Гологанов) + 1 neighborhood fallback for Љубица Георгиева
            assert.equal(parsed.length, 7);
            assert.equal(new Set(parsed.map((r) => r.externalId)).size, 7);
            assert.ok(parsed.every((r) => r.municipalityCode === 'MK0080907'));
            assert.ok(parsed.every((r) => r.source === 'esm-heating'));
            assert.ok(parsed.every((r) => r.category === 'power'));
            assert.ok(parsed.every((r) => r.status === 'ongoing'));
            assert.ok(parsed.every((r) => r.endsAt === null));
            assert.ok(parsed.every((r) => r.geom !== null));

            const moskovska = present(
                parsed.find((r) => r.locationLabel === 'ул. Московска, Карпош'),
            );
            assert.equal(
                moskovska.externalId,
                hashExternalId(3917, 'ул. московска, карпош'),
            );
            assert.equal(
                moskovska.title,
                'Прекин на топлинска енергија: ул. Московска',
            );
            assert.equal(moskovska.geom, 'SRID=4326;POINT(21.387 42.002)');
            assert.equal(moskovska.rawPayload.street, 'Московска');
            assert.equal(moskovska.rawPayload.restoredByPostId, null);
            assert.match(
                present(moskovska.description),
                /Московска бр\.24, 30/u,
            );
            assert.doesNotMatch(
                present(moskovska.description),
                /Центар за грижа|3076|Навигација/iu,
            );

            const gologanov = present(
                parsed.find(
                    (r) =>
                        r.locationLabel ===
                        'ул. Митрополит Т.Гологанов, Карпош',
                ),
            );
            assert.equal(gologanov.geom, 'SRID=4326;POINT(21.384 42)');

            const fallback = present(
                parsed.find((r) => r.locationLabel === 'Тафталиџе 2, Карпош'),
            );
            assert.equal(fallback.rawPayload.street, null);
            assert.equal(fallback.geom, 'SRID=4326;POINT(21.3854 42.0019)');
            assert.match(present(fallback.description), /Љубица Георгиева/u);
        });

        it('emits only the per-street row with legacy postId hash when 100% geocoded single-street plain HTML', async () => {
            const plain = makePost(
                4100,
                'ПРЕКИН НА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА НА УЛ. ФРАЊО КЛУЗ',
                '<p>Поради санација на дефект на дистрибутивната мрежа на ул. Фрањо Клуз, испораката на топлинска енергија е прекината за следните потрошувачи:</p><ul><li>ул. Фрањо Клуз бр.2, 4, 6</li></ul>',
                '2026-12-09T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-12-09T12:00:00.000Z'),
                () => strategy.parse([plain]),
            );
            assert.equal(parsed.length, 1);
            const report = at(parsed, 0);
            assert.equal(report.externalId, hashExternalId(4100));
            assert.equal(report.municipalityCode, 'MK0080901');
            assert.equal(report.locationLabel, 'ул. Фрањо Клуз, Аеродром');
            assert.equal(report.geom, 'SRID=4326;POINT(21.455 41.988)');
            assert.equal(report.rawPayload.street, 'Фрањо Клуз');
            assert.deepEqual(report.rawPayload.streets, ['Фрањо Клуз']);
        });

        it('rejects cross-municipality ambiguous streets and falls back to neighborhood with municipalityCode mapped', async () => {
            const ambiguous = makePost(
                4150,
                'ПРЕКИН НА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА ВО КАРПОШ 1 И ЦЕНТАР',
                '<p>Поради дефект на дистрибутивната мрежа, прекината е испораката за следните потрошувачи:</p><ul><li>Партизански одреди бр.48А</li></ul>',
                '2026-12-09T10:00:00',
            );
            const parsed = await withFrozenClock(
                new Date('2026-12-09T12:00:00.000Z'),
                () => strategy.parse([ambiguous]),
            );
            assert.equal(parsed.length, 2);
            assert.deepEqual(parsed.map((r) => r.locationLabel).sort(), [
                'Карпош 1, Карпош',
                'Центар',
            ]);
            for (const report of parsed) {
                assert.equal(report.rawPayload.street, null);
                assert.ok(report.municipalityCode !== null);
                assert.doesNotMatch(report.locationLabel ?? '', /^ул\./iu);
            }
        });

        it('pairs a restoration post via ?p=<id> to close all fanned-out street rows and emits 0 rows for the restoration', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-12-09T18:00:00.000Z'),
                () =>
                    strategy.parse([esmHeatingRestorationPost, esmHeatingPost]),
            );
            assert.equal(parsed.length, 7);
            for (const report of parsed) {
                assert.equal(report.status, 'ended');
                assert.equal(
                    report.endsAt?.toISOString(),
                    '2026-12-09T16:44:06.000Z',
                );
                assert.equal(report.rawPayload.restoredByPostId, 3924);
            }
        });

        it('handles partial restoration by closing the predecessor and fanning out continuing streets scoped by section heading', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-10-13T15:00:00.000Z'),
                () =>
                    strategy.parse([
                        esmHeatingPartialPost,
                        esmHeatingMultiMunicipalityPost,
                    ]),
            );

            const from3825 = parsed.filter((r) => r.rawPayload.postId === 3825);
            assert.equal(from3825.length, 4);
            for (const row of from3825) {
                assert.equal(row.status, 'ended');
                assert.equal(
                    row.endsAt?.toISOString(),
                    '2026-10-13T13:17:53.000Z',
                );
                assert.equal(row.rawPayload.restoredByPostId, 3839);
            }

            const from3839 = parsed.filter((r) => r.rawPayload.postId === 3839);
            // 2 geocoded streets in Чаир + 1 fallback (Евлија Челебија) + 3 geocoded streets in Центар
            assert.equal(from3839.length, 6);
            assert.deepEqual(from3839.map((r) => r.locationLabel).sort(), [
                'Стара скопска чаршија, Чаир',
                'ул. 11 Октомври, Центар',
                'ул. Покриена чаршија, Чаир',
                'ул. Пролет, Центар',
                'ул. Прохор Пчински, Чаир',
                'ул. Славко Јаневски, Центар',
            ]);
            for (const row of from3839) {
                assert.equal(row.status, 'ongoing');
                assert.equal(row.endsAt, null);
                assert.equal(row.rawPayload.restoredByPostId, null);
            }
        });

        it('closes an unlinked earlier outage within 7d, but not unrelated or stale ones past 7d', async () => {
            const outage = makePost(
                4200,
                'ПРЕКИН НА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА ВО КАРПОШ 4',
                '<p>Поради дефект на дистрибутивната мрежа, испораката на топлинска енергија е прекината во Карпош 4.</p>',
                '2026-12-01T10:00:00',
            );
            const matchingRestoreDay6 = makePost(
                4201,
                'НОРМАЛИЗИРАНА ИСПОРАКА НА ТОПЛИНСКА ЕНЕРГИЈА ВО КАРПОШ 4',
                '<p>Испораката на топлинска енергија е нормализирана во Карпош 4.</p>',
                '2026-12-07T10:00:00',
            );
            const differentNeighborhoodRestore = makePost(
                4202,
                'НОРМАЛИЗИРАНА ИСПОРАКА НА ТОПЛИНСКА ЕНЕРГИЈА ВО ТАФТАЛИЏЕ 2',
                '<p>Испораката на топлинска енергија е нормализирана во Тафталиџе 2.</p>',
                '2026-12-02T10:00:00',
            );
            const staleRestoreDay8 = makePost(
                4203,
                'НОРМАЛИЗИРАНА ИСПОРАКА НА ТОПЛИНСКА ЕНЕРГИЈА ВО КАРПОШ 4',
                '<p>Испораката на топлинска енергија е нормализирана во Карпош 4.</p>',
                '2026-12-09T10:00:00',
            );

            const closed = await withFrozenClock(
                new Date('2026-12-07T12:00:00.000Z'),
                () => strategy.parse([matchingRestoreDay6, outage]),
            );
            assert.equal(at(closed, 0).status, 'ended');
            assert.equal(
                at(closed, 0).endsAt?.toISOString(),
                '2026-12-07T10:00:00.000Z',
            );
            assert.equal(at(closed, 0).rawPayload.restoredByPostId, 4201);

            const diffNb = await withFrozenClock(
                new Date('2026-12-02T12:00:00.000Z'),
                () => strategy.parse([differentNeighborhoodRestore, outage]),
            );
            assert.equal(at(diffNb, 0).status, 'ongoing');
            assert.equal(at(diffNb, 0).rawPayload.restoredByPostId, null);

            const stale = await withFrozenClock(
                new Date('2026-12-02T12:00:00.000Z'),
                () => strategy.parse([staleRestoreDay8, outage]),
            );
            assert.equal(at(stale, 0).status, 'ongoing');
            assert.equal(at(stale, 0).rawPayload.restoredByPostId, null);
        });

        it('parses scheduled evening start, emits per-street rows plus uncovered Кисела Вода, and closes all on restoration', async () => {
            const beforeStart = await withFrozenClock(
                new Date('2026-12-25T12:00:00.000Z'),
                () => strategy.parse([esmHeatingScheduledPost]),
            );
            // 3 streets in Центар + 1 street in Аеродром + 1 uncovered area row for Кисела Вода
            assert.equal(beforeStart.length, 5);
            assert.deepEqual(beforeStart.map((r) => r.locationLabel).sort(), [
                'Кисела Вода',
                'ул. Венјамин Мачуковски, Аеродром',
                'ул. Мирче Ацев, Центар',
                'ул. Никола Карев, Центар',
                'ул. Пролет, Центар',
            ]);
            assert.equal(new Set(beforeStart.map((r) => r.externalId)).size, 5);
            for (const row of beforeStart) {
                assert.equal(row.status, 'scheduled');
                assert.equal(
                    row.startsAt?.toISOString(),
                    '2026-12-25T18:00:00.000Z',
                );
                assert.equal(row.endsAt, null);
                assert.equal(
                    row.externalId,
                    hashExternalId(
                        3971,
                        (row.locationLabel ?? '').toLowerCase(),
                    ),
                );
            }

            const kiselaVoda = present(
                beforeStart.find((r) => r.locationLabel === 'Кисела Вода'),
            );
            assert.equal(kiselaVoda.municipalityCode, 'MK0080908');
            assert.equal(kiselaVoda.rawPayload.street, null);

            const afterStart = await withFrozenClock(
                new Date('2026-12-25T18:00:00.000Z'),
                () => strategy.parse([esmHeatingScheduledPost]),
            );
            assert.equal(at(afterStart, 0).status, 'ongoing');

            const restored = await withFrozenClock(
                new Date('2026-12-26T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        esmHeatingScheduledRestorationPost,
                        esmHeatingScheduledPost,
                    ]),
            );
            assert.equal(restored.length, 5);
            for (const row of restored) {
                assert.equal(row.status, 'ended');
                assert.equal(
                    row.endsAt?.toISOString(),
                    '2026-12-26T10:04:00.000Z',
                );
                assert.equal(row.rawPayload.restoredByPostId, 3977);
            }
        });

        it('keeps an unclosed outage ongoing at exact 7d and ends it at 7d + 1ms', async () => {
            const atTtl = await withFrozenClock(
                new Date('2026-12-16T11:42:40.000Z'),
                () => strategy.parse([esmHeatingPost]),
            );
            assert.ok(atTtl.every((r) => r.status === 'ongoing'));

            const pastTtl = await withFrozenClock(
                new Date('2026-12-16T11:42:40.001Z'),
                () => strategy.parse([esmHeatingPost]),
            );
            assert.ok(
                pastTtl.every((r) => r.status === 'ended' && r.endsAt === null),
            );
        });

        it('drops warm-weather pauses, season-condition bulletins, holidays, phone-line and contact-center noise', async () => {
            const noisePosts = [
                makePost(
                    3881,
                    'НА 20.11.2026 НЕМА ДА СЕ ВРШИ ИСПОРАКА НА ТОПЛИНСКА ЕНЕРГИЈА ПОРАДИ ВИСОКАТА НАДВОРЕШНА ТЕМПЕРАТУРА',
                    '<p>Поради повисоки температури од 15 °C не се планира испорака на топлинска енергија.</p>',
                ),
                makePost(
                    3814,
                    'НЕ СЕ СОЗДАДЕНИ УСЛОВИ ЗА ИСПОРАКА НА ТОПЛИНСКА ЕНЕРГИЈА ЗА 12.10.2026 ГОДИНА',
                    '<p>Не се создадени услови за испорака на топлинска енергија.</p>',
                ),
                makePost(
                    3431,
                    'ЧЕСТИТ ВЕЛИГДЕН!',
                    '<p>Честит празник на сите граѓани.</p>',
                ),
                makePost(
                    3942,
                    'ПРИВРЕМЕН ПРЕКИН НА ТЕЛЕФОНСКАТА ЛИНИЈА ЗА РЕКЛАМАЦИИ (02/3076-200)',
                    '<p>Поради технички проблеми телефонскиот број не е во функција. Рекламациите за проблеми со греењето може да ги пријавите на 075/400-100.</p>',
                ),
                makePost(
                    3285,
                    'ИЗВЕСТУВАЊЕ ЗА ПРИВРЕМЕНО ПРЕКИНУВАЊЕ НА РАБОТАТА НА КОНТАКТ ЦЕНТАРОТ И НАПЛАТНИТЕ ЦЕНТРИ',
                    '<p>Контакт центарот и наплатните центри нема да работат.</p>',
                ),
                makePost(
                    4999,
                    'ПРЕКИН НА ИНТЕРНЕТ СТРАНИЦАТА',
                    '<p>Страницата е привремено недостапна поради одржување.</p>',
                ),
            ];
            assert.deepEqual(await strategy.parse(noisePosts), []);
        });

        it('accepts a ДЕФЕКТ-only title and resolves via title street without inheriting historical municipalities', async () => {
            const post = makePost(
                3333,
                'ДЕФЕКТ НА ВОД НА БУЛ. КРСТЕ МИСИРКОВ (ОБНОВЕНА ИНФОРМАЦИЈА)',
                '<p>Дефектот на дистрибутивната мрежа кој вчера предизвика прекин на испораката на топлинска енергија за потрошувачите во Центар, Аеродром, Ново Лисиче, Кисела Вода и Автокоманда, е лоциран и изолиран на вод ДН125 на бул.Крсте Мисирков. Поради тоа, прекин има кај следните потрошувачи:</p><ul><li>Крсте Мисирков бр.7А, 7Б, 9</li></ul>',
                '2026-01-18T08:44:24',
            );
            const parsed = await withFrozenClock(
                new Date('2026-01-18T10:00:00.000Z'),
                () => strategy.parse([post]),
            );
            assert.equal(parsed.length, 1);
            const report = at(parsed, 0);
            assert.equal(report.municipalityCode, 'MK0080904');
            assert.equal(report.locationLabel, 'ул. Крсте Мисирков, Чаир');
            assert.equal(report.geom, 'SRID=4326;POINT(21.439 42.001)');
        });

        it('scopes Дебар Маало to Центар, keeps voted-municipality fallback for missed street 3223, and falls back to Скопје when unresolvable', async () => {
            const debarMaalo = makePost(
                3235,
                'ПРЕКИН НА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА ВО ДЕБАР МААЛО',
                '<p>Поради санација на дефект на дистрибутивната мрежа, привремено е прекината испораката на топлинска енергија.</p>',
                '2026-11-03T14:45:47',
            );
            const votedStreet = makePost(
                3223,
                'ПРЕКИН НА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА ЗА ПОВЕЌЕ ОБЈЕКТИ ПОРАДИ ДЕФЕКТ НА УЛ. ЈОРДАН МИЈАЛКОВ',
                '<p>Поради санирање на дефект на ул. Јордан Мијалков, прекината е испораката на топлинска енергија кон следниве објекти:</p><ul><li>Ул. Јордан Мијалков бр. 2, 8</li><li>Ул. Васил Ѓоргов бр. 7, 9</li><li>Ул. Козара бр. 5</li></ul>',
                '2026-10-26T09:52:28',
            );
            const unresolved = makePost(
                4900,
                'ПРЕКИН НА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА ПОРАДИ ДЕФЕКТ',
                '<p>Во моментов има дефект на дистрибутивната мрежа за топлинска енергија.</p>',
                '2026-11-01T10:00:00',
            );

            const parsed = await withFrozenClock(
                new Date('2026-11-04T10:00:00.000Z'),
                () => strategy.parse([debarMaalo, votedStreet, unresolved]),
            );

            const dmRows = parsed.filter((r) => r.rawPayload.postId === 3235);
            assert.equal(dmRows.length, 1);
            assert.equal(at(dmRows, 0).municipalityCode, 'MK0080903');
            assert.equal(at(dmRows, 0).locationLabel, 'Дебар Маало, Центар');

            // 3223: Васил Ѓоргов + Козара geocode in Центар; Јордан Мијалков misses Центар and falls back to Центар (never Gazi Baba)
            const s3223 = parsed.filter((r) => r.rawPayload.postId === 3223);
            assert.equal(s3223.length, 3);
            assert.ok(s3223.every((r) => r.municipalityCode === 'MK0080903'));
            assert.deepEqual(s3223.map((r) => r.locationLabel).sort(), [
                'Центар',
                'ул. Васил Ѓоргов, Центар',
                'ул. Козара, Центар',
            ]);

            const skRows = parsed.filter((r) => r.rawPayload.postId === 4900);
            assert.equal(skRows.length, 1);
            assert.equal(at(skRows, 0).municipalityCode, null);
            assert.equal(at(skRows, 0).locationLabel, 'Скопје');
            assert.equal(at(skRows, 0).geom, null);
        });

        it('is idempotent across repeated parses of the same batch', async () => {
            const batch = [
                esmHeatingRestorationPost,
                esmHeatingPost,
                esmHeatingScheduledPost,
                esmHeatingPartialPost,
                esmHeatingMultiMunicipalityPost,
            ];
            await withFrozenClock(
                new Date('2026-12-25T12:00:00.000Z'),
                async () => {
                    const first = await strategy.parse(batch);
                    const second = await strategy.parse(batch);
                    assert.deepEqual(first, second);
                },
            );
        });
    });
});

describe('OpstinaDelcevoStrategy', () => {
    const strategy = new OpstinaDelcevoStrategy(
        'https://delcevo.test/wp-json/wp/v2/posts?per_page=100',
        '*/30 * * * *',
        createFakePlaceResolver(),
    );

    const makePost = (
        id: number,
        title: string,
        body: string,
        dateGmt: string,
    ) => ({
        id,
        date: dateGmt,
        date_gmt: dateGmt,
        link: `https://delcevo.gov.mk/?p=${id}`,
        title: { rendered: title },
        content: { rendered: body },
    });

    describe('fetch()', () => {
        it('fetches with browser JSON headers and validates the response', async () => {
            await withFetch(
                async (input, init) => {
                    assert.equal(String(input), strategy.url);
                    const headers = new Headers(init?.headers);
                    assert.equal(headers.get('accept'), 'application/json');
                    assert.match(String(headers.get('user-agent')), /Mozilla/u);
                    return jsonResponse([delcevoWaterPost]);
                },
                async () => {
                    const result = await strategy.fetch();
                    assert.equal(result.length, 1);
                },
            );
        });

        it('rejects non-OK responses', async () => {
            await withFetch(
                async () => textResponse('provider error', 406),
                async () => {
                    await assert.rejects(
                        strategy.fetch(),
                        /Fetch failed with status code 406: provider error/,
                    );
                },
            );
        });
    });

    describe('parse()', () => {
        it('maps village water shortages with 3-day TTL and fans out multi-village lists', async () => {
            const atTtl = await withFrozenClock(
                new Date('2026-09-14T11:26:51.000Z'),
                () => strategy.parse([delcevoWaterPost]),
            );
            assert.equal(atTtl.length, 1);
            const report = at(atTtl, 0);
            assert.equal(report.source, 'opstina-delcevo');
            assert.equal(report.category, 'water');
            assert.equal(report.municipalityCode, 'MK0020300');
            assert.equal(report.locationLabel, 'Разловци, Делчево');
            assert.equal(report.title, 'Прекин во водоснабдувањето: Разловци');
            assert.equal(report.status, 'ongoing');
            assert.equal(report.endsAt, null);
            assert.equal(report.externalId, hashExternalId(35239));

            const pastTtl = await withFrozenClock(
                new Date('2026-09-14T11:26:51.001Z'),
                () => strategy.parse([delcevoWaterPost]),
            );
            assert.equal(at(pastTtl, 0).status, 'ended');
            assert.equal(at(pastTtl, 0).endsAt, null);

            const fanned = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            93001,
                            'Соопштение за недостиг на вода во населените места Разловци, Вирче и Стамер',
                            '<p>Поради намален водостој има недостиг на вода за пиење.</p>',
                            '2026-11-17T10:00:00',
                        ),
                    ]),
            );
            assert.equal(fanned.length, 3);
            assert.deepEqual(
                fanned.map((row) => row.locationLabel),
                ['Разловци, Делчево', 'Вирче, Делчево', 'Стамер, Делчево'],
            );
            assert.equal(new Set(fanned.map((row) => row.externalId)).size, 3);
        });

        it('age-gates water bans at 14 days and falls back to title for image-only outage notices', async () => {
            const ban = makePost(
                93002,
                'Забрана за користење на водата за пиење во Делчево',
                '<p>Врз основа на анализата од 01.09.2026, водата не е за пиење.</p>',
                '2026-11-04T12:00:00',
            );
            const atTtl = await withFrozenClock(
                new Date('2026-11-18T12:00:00.000Z'),
                () => strategy.parse([ban]),
            );
            assert.equal(at(atTtl, 0).status, 'ongoing');
            assert.equal(
                at(atTtl, 0).title,
                'Забрана за вода за пиење: Делчево',
            );

            const pastTtl = await withFrozenClock(
                new Date('2026-11-18T12:00:00.001Z'),
                () => strategy.parse([ban]),
            );
            assert.equal(at(pastTtl, 0).status, 'ended');

            const imageOnly = await withFrozenClock(
                new Date('2026-07-15T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            34791,
                            'СООПШТЕНИЕ до јавност во врска со постапување за надминување на состојбата со недостиг на вода во Град Делчево',
                            '<p><img src="https://delcevo.gov.mk/scan.jpg" /></p>',
                            '2026-07-15T09:33:06',
                        ),
                    ]),
            );
            assert.equal(imageOnly.length, 1);
            assert.equal(
                at(imageOnly, 0).description,
                'СООПШТЕНИЕ до јавност во врска со постапување за надминување на состојбата со недостиг на вода во Град Делчево.',
            );
        });

        it('closes older open-ended water notices on restoration without emitting restoration rows or closing road notices', async () => {
            const parsed = await withFrozenClock(
                new Date('2026-07-17T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        delcevoRestoredPost,
                        makePost(
                            34795,
                            'Општинскиот кризен штаб со заклучоци за надминувања на проблемот со водоснабдувањето на Делчево',
                            '<p>Поради дефект на главната водоводна линија има прекин во водоснабдувањето.</p>',
                            '2026-07-15T11:20:20',
                        ),
                        makePost(
                            34809,
                            'Соопштение за почеток на дистрибуцијата на вода за пиење по определените пунктови',
                            '<p>Водата ќе биде распределена по пунктовите.</p>',
                            '2026-07-15T13:17:28',
                        ),
                        makePost(
                            93003,
                            'Изменет режим на сообраќај во Делчево',
                            '<p>Се воведува времен режим на сообраќај.</p>',
                            '2026-07-15T10:00:00',
                        ),
                    ]),
            );
            assert.equal(parsed.length, 3);
            for (const index of [0, 1]) {
                assert.equal(at(parsed, index).category, 'water');
                assert.equal(at(parsed, index).status, 'ended');
                assert.equal(
                    at(parsed, index).endsAt?.toISOString(),
                    '2026-07-16T08:38:42.000Z',
                );
            }
            const road = at(parsed, 2);
            assert.equal(road.category, 'road');
            assert.equal(road.status, 'ongoing');
            assert.equal(road.endsAt, null);
        });

        it('parses timed and overnight road regimes, open-ended road starts, and citywide pothole repairs', async () => {
            const timed = await withFrozenClock(
                new Date('2026-08-29T19:00:00.000Z'),
                () => strategy.parse([delcevoRoadPost]),
            );
            assert.equal(timed.length, 1);
            const tRow = at(timed, 0);
            assert.equal(tRow.category, 'road');
            assert.equal(tRow.status, 'ongoing');
            assert.equal(
                tRow.title,
                'Времен режим на сообраќај: улица „Методи Митевски Брицо“',
            );
            assert.equal(
                tRow.locationLabel,
                'улица „Методи Митевски Брицо“, Делчево',
            );
            assert.equal(
                tRow.startsAt?.toISOString(),
                '2026-08-29T18:30:00.000Z',
            );
            assert.equal(
                tRow.endsAt?.toISOString(),
                '2026-08-29T21:00:00.000Z',
            );

            const overnight = await withFrozenClock(
                new Date('2026-09-07T08:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            35181,
                            'Изменет режим на сообраќај за време на настан „Денови на мојот град Делчево “',
                            '<p>В понеделник на 07.09.2026 година со почеток од 11:00ч до 13:00ч, а од 16:00ч до 20:00ч. Исто така од 19:30ч до 02:00ч наредниот ден на улицата „Методи Митевски- Брицо“ ќе биде во целосен прекин.</p>',
                            '2026-09-03T12:52:20',
                        ),
                    ]),
            );
            const oRow = at(overnight, 0);
            assert.equal(oRow.status, 'scheduled');
            assert.equal(
                oRow.title,
                'Времен режим на сообраќај: улица „Методи Митевски Брицо“',
            );
            assert.equal(
                oRow.startsAt?.toISOString(),
                '2026-09-07T09:00:00.000Z',
            );
            assert.equal(
                oRow.endsAt?.toISOString(),
                '2026-09-08T00:00:00.000Z',
            );

            const highway = await withFrozenClock(
                new Date('2026-09-10T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            35263,
                            'Известување за времена измена на режим на сообраќај на државниот пат А3 за време на реконструкција на Граничен премин „Делчево“',
                            '<p>Се известува јавноста дека од 10.09.2026 г. сообраќајот на државниот пат А3 ќе се одвива под изменети услови во период од една година.</p>',
                            '2026-09-14T12:37:07',
                        ),
                    ]),
            );
            const hRow = at(highway, 0);
            assert.equal(hRow.locationLabel, 'државниот пат А3, Делчево');
            assert.equal(
                hRow.startsAt?.toISOString(),
                '2026-09-09T22:00:00.000Z',
            );
            assert.equal(hRow.endsAt, null);
            assert.equal(hRow.status, 'ongoing');

            const industrialScheduled = await withFrozenClock(
                new Date('2026-02-01T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            33655,
                            'ИЗВЕСТУВАЊЕ за времен режим на сообраќај при изведување на градежни работи во рамки на реконструкцијата на улицата „Индустриска“',
                            '<p>Изведувачот на ден 02.02.2026 година ќе започне со примена на времениот режим на сообраќај се до завршување на реконструкцијата.</p>',
                            '2026-01-30T14:20:35',
                        ),
                    ]),
            );
            assert.equal(at(industrialScheduled, 0).status, 'scheduled');
            assert.equal(
                at(industrialScheduled, 0).locationLabel,
                'улица „Индустриска“, Делчево',
            );

            const potholes = await withFrozenClock(
                new Date('2026-11-25T12:00:00.000Z'),
                () =>
                    strategy.parse([
                        makePost(
                            35372,
                            'ИЗВЕСТУВАЊЕ за изведување на работи за санација на ударни дупки и прекопи на коловозите',
                            '<p>Работи на следните улици: 1. Прекоп на ул.Орце Николов; 2. Прекоп на ул.„Јане Сандански“.</p>',
                            '2026-11-20T12:18:20',
                        ),
                    ]),
            );
            assert.equal(potholes.length, 1);
            assert.equal(at(potholes, 0).locationLabel, 'Делчево');
        });

        it('filters urban-planning, contract, completed-work, bridge PR, workshop, deratization, fish die-off, and electricity noise', async () => {
            const noise = [
                makePost(
                    35675,
                    'Пешачкиот мост „Гоце Делчев“ е затворен за употреба – се работи на санација и обновување на металната конструкција',
                    '<p>Пешачкиот мост „Гоце Делчев“ на реката Брегалница добива нов лик.</p>',
                    '2026-11-24T12:37:32',
                ),
                makePost(
                    35278,
                    'СООПШТЕНИЕ За организирање на јавен увид на Урбанистички проект за водоводна мрежа во с.Вирче',
                    '<p>Јавен увид.</p>',
                    '2026-09-18T08:13:57',
                ),
                makePost(
                    35831,
                    'Потпишан договор за реконструкција на водоснабдителниот систем во село Тработивиште',
                    '<p>Потпишан договор.</p>',
                    '2026-12-14T12:11:36',
                ),
                makePost(
                    35678,
                    'Соопштение за дератизација на градската канализациска мрежа и градската депонија',
                    '<p>Дератизација.</p>',
                    '2026-11-25T08:15:37',
                ),
                makePost(
                    34033,
                    'Заврши реконструкцијата на ул „Кочо Рацин“',
                    '<p>Завршена реконструкција.</p>',
                    '2026-03-11T16:56:54',
                ),
                makePost(
                    35893,
                    '„Се движиме безбедно“ – едукативна работилница за учество во сообраќајот',
                    '<p>Работилница.</p>',
                    '2026-12-17T14:34:01',
                ),
                makePost(
                    34864,
                    'СООПШТЕНИЕ',
                    '<p>Забележан е помор на риби во река Брегалница.</p>',
                    '2026-07-20T16:23:20',
                ),
                makePost(
                    93004,
                    'ИЗВЕСТУВАЊЕ за прекин на електрична енергија',
                    '<p>Прекин на струја.</p>',
                    '2026-11-17T10:00:00',
                ),
            ];
            assert.deepEqual(await strategy.parse(noise), []);
        });
    });
});
