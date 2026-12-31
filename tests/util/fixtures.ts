const index = { code: '04', color: '#f00', name: 'Лош', nameEN: 'Poor' };

export const station = {
    id: 7,
    code: 'SK1',
    name: 'Лисиче',
    longitude: 21.46,
    latitude: 41.97,
    isActive: true,
    created: '2020-01-01',
    regionID: 8,
    city: 'Скопје - Аеродром',
    typeOfStation: 'Background',
    areaType: 'Urban',
    address: 'Лисиче',
    altituda: 240,
    pollutants: 'PM10,PM25',
    cityEN: 'Skopje',
    addressEN: 'Lisice',
    areaTypeEN: 'Urban',
    typeOfStationEN: 'Background',
    nameEN: 'Lisice',
};

export const measurement = {
    stationID: 7,
    stationName: 'Лисиче',
    stationNameEN: 'Lisice',
    fromTime: '2026-10-25T08:00:00',
    toTime: '2026-10-25T09:00:00',
    aQ_Value: 88,
    aQ_Index: index,
    cO_Value: null,
    cO_Index: null,
    nO2_Value: null,
    nO2_Index: null,
    o3_Value: null,
    o3_Index: null,
    pM25_Value: 42,
    pM25_Index: index,
    pM10_Value: 88,
    pM10_Index: index,
    sO2_Value: null,
    sO2_Index: null,
};

export const fuel = {
    id: 55,
    date: '2026-10-25T00:00:00',
    date_gmt: '2026-10-25T00:00:00',
    modified: '2026-10-25T00:00:00',
    modified_gmt: '2026-10-25T00:00:00',
    slug: 'makedonija',
    status: 'publish',
    type: 'cena-goriva',
    link: 'https://amsm.mk',
    title: { rendered: 'Македонија' },
    acf: {
        gas_uid: 'mk',
        gas_country: 'Македонија',
        gas_currency: 'МКД',
        petrol95: '78.5',
        petrol98: 80.5,
        diesel: 71,
        petrol95eur: 1.276,
        petrol98eur: 1.308,
        dieseleur: 1.154,
        gas_last_update: '2026-10-24',
    },
};

export const alert = {
    uuid: 'u-1',
    alert: {
        identifier: 'alert-1',
        sender: 'uhmr@example.test',
        sent: '2026-10-25T08:00:00Z',
        status: 'Actual',
        msgType: 'Alert',
        info: [
            {
                language: 'en-GB',
                event: 'Thunderstorm',
                onset: '2026-10-25T08:00:00Z',
                expires: '2026-10-25T12:00:00Z',
                parameter: [],
                area: [{ areaDesc: 'Skopje', geocode: [] }],
            },
        ],
    },
};

export const sensor = {
    id: 1,
    timestamp: '2026-10-25 10:15:00',
    sensor: {
        id: 1,
        sensor_type: { id: 14, name: 'SDS011', manufacturer: 'Nova' },
    },
    location: {
        id: 1,
        latitude: '42.0',
        longitude: '21.42',
        altitude: '250',
        country: 'MK',
        indoor: 0,
    },
    sensordatavalues: [
        { value_type: 'P1', value: '60' },
        { value_type: 'P2', value: 30 },
    ],
};

export const emscFeature = {
    type: 'Feature',
    geometry: {
        type: 'Point',
        coordinates: [21.227, 41.435, -15],
    },
    id: '20261017_0000107',
    properties: {
        source_id: '2076106',
        source_catalog: 'EMSC-RTS',
        lastupdate: '2026-10-17T08:29:38.08296Z',
        time: '2026-10-17T08:15:36.3Z',
        flynn_region: 'REPUBLIC OF NORTH MACEDONIA',
        lat: 41.435,
        lon: 21.227,
        depth: 15,
        evtype: 'ke',
        auth: 'IGEO',
        mag: 2.5,
        magtype: 'ml',
        unid: '20261017_0000107',
    },
};

export const kumanovoPost = {
    id: 8015,
    date: '2026-10-22T07:54:14',
    link: 'https://vodovod-kumanovo.com.mk/post-8015/',
    title: {
        rendered:
            'Дефекти и интервенции на водоводна мрежа на ден 22.10.2026год.',
    },
    content: {
        rendered:
            '<ul><li>ул. 114 бр. 6, нас. Карпош &#8211; дефект на водоводна мрежа.</li></ul>',
    },
};

export const prilepPost = {
    id: 7357,
    date: '2026-11-05T08:49:45',
    link: 'https://vodovod-prilep.mk/post-7357/',
    title: {
        rendered: 'ВОДОСНАБДУВАЊЕТО НА ОПШТИНА ПРИЛЕП',
    },
    excerpt: {
        rendered: '<p>Водоснабдувањето на ден 05.11.2026 [&hellip;]</p>',
    },
    content: {
        rendered:
            '<p>Водоснабдувањето на ден 05.11.2026 ќе биде нормално.</p><h2>Прекин во водоснабдувањето заради санација на дефекти и приклучоци во периодот од 08 до 14 часот ќе има на следните улици и делови од Општина Прилеп:</h2><h2>– ул. Лазо Филипоски</h2>',
    },
};

export const velesPost = {
    id: 5011,
    date: '2026-11-18T09:10:00',
    date_gmt: '2026-11-18T08:10:00',
    link: 'https://www.veles.gov.mk/izvestuvanje-5011/',
    title: {
        rendered: 'ИЗВЕСТУВАЊЕ',
    },
    content: {
        rendered:
            '<p>Соопштуваме дека на <strong>21 ноември 2026</strong> ќе има прекин во снабдувањето со електрична енергија во периодот од 09:00 до 13:00 часот за корисниците на ул. Мито Хаџивасилев.</p>',
    },
};

export const debrcaPost = {
    id: 10378,
    date: '2026-11-17T15:12:05',
    date_gmt: '2026-11-17T14:12:05',
    link: 'https://debrca.gov.mk/%d0%b8%d0%b7%d0%b2%d0%b5%d1%81%d1%82%d1%83%d0%b2%d0%b0%d1%9a%d0%b5-%d0%b4%d0%be-%d0%bd%d0%b0%d1%81%d0%b5%d0%bb%d0%b5%d0%bd%d0%b8-%d0%bc%d0%b5%d1%81%d1%82%d0%b0-%d0%b0%d1%80%d0%b1%d0%b8%d0%bd%d0%be/',
    title: {
        rendered:
            'Известување до населени места Арбиново и Слатински Чифлик за заматеност за водата за пиење',
    },
    content: {
        rendered:
            '<div dir="auto" data-olk-copy-source="MessageBody">Известување до населени места Арбиново и Слатински Чифлик за заматеност за водата за пиење.</div>\n<div dir="auto"></div>\n<div dir="auto">Се известуваат жителите на с.Арбиново и с.Слатински Чифлик да не ја употребуваат водата за пиење поради појава на матност.</div>\n<div dir="auto"></div>\n<div dir="auto">Со Почит,</div>\n<div dir="auto"></div>\n<div dir="auto" style="text-align: right;">ЈКП ДЕБРЦА</div>',
    },
};

export const ilindenPost = {
    id: 3785,
    date: '2026-08-18T15:24:09',
    date_gmt: '2026-08-18T13:24:09',
    link: 'https://ilinden.gov.mk/%d0%b8%d0%b7%d0%b2%d0%b5%d1%81%d1%82%d1%83%d0%b2%d0%b0%d1%9a%d0%b5-%d0%b7%d0%b0-%d0%b2%d0%be%d0%b4%d0%be%d1%81%d0%bd%d0%b0%d0%b1%d0%b4%d1%83%d0%b2%d0%b0%d1%9a%d0%b5/',
    title: {
        rendered: 'ИЗВЕСТУВАЊЕ ЗА ПРЕКИН ВО ВОДОСНАБДУВАЊЕ',
    },
    content: {
        rendered:
            '<p>Се известуваат корисниците од улиците 1, 2, 3, 4, 5, 6, 7, 24, 26, 28, 30, 32, 34, 35 и 36 во н.м.Илинден, односно од влезот на н.м.Илинден до кружниот тек во н.м.Илинден, н.м.Пуста Кула и економските зони во н.м.Илинден дека на ден 19.08.2026 година (среда) ќе имаат прекин во водоснабдувањето поради изведување на активности во разводна водоводна шахта за поврзување на постоечката главна водоводна линија со новоизградената главна водоводна линија на ул.9 во н.м.Илинден.</p>',
    },
};

export const ohridPost = {
    id: 44410,
    date: '2026-07-29T10:57:17',
    date_gmt: '2026-07-29T08:57:17',
    link: 'https://ohrid.gov.mk/%d0%b8%d0%b7%d0%b2%d0%b5%d1%81%d1%82%d1%83%d0%b2%d0%b0%d1%9a%d0%b5-%d0%b7%d0%b0-%d0%be%d1%82%d1%81%d1%82%d1%80%d0%b0%d0%bd%d1%83%d0%b2%d0%b0%d1%9a%d0%b5-%d0%bd%d0%b0-%d0%bd%d0%b5%d0%bb%d0%b5%d0%b3-cop/',
    title: {
        rendered:
            'ЗАБРАНА ЗА КОРИСТЕЊЕ НА ИЗВОРСКА ВОДА ЗА ПИЕЊЕ ВО ЕЛШАНИ И ВЕЛЕСТОВО',
    },
    content: {
        rendered: [
            '\t\t<div data-elementor-type="wp-post" data-elementor-id="44410" class="elementor elementor-44410">',
            '\t\t\t<section class="elementor-section elementor-top-section">',
            '\t\t\t\t<div class="elementor-widget elementor-widget-jkit_post_date"><div class="elementor-widget-container"><div class="jeg-elementor-kit jkit-post-date"><p class="post-date ">јули 29, 2026</p></div></div></div>',
            '\t\t\t\t<div class="elementor-widget elementor-widget-icon"><div class="elementor-widget-container"><div class="elementor-icon"><svg aria-hidden="true" class="e-font-icon-svg e-far-calendar-alt" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg"><path d="M148 288h-40c-6.6 0-12-5.4-12-12v-40c0-6.6 5.4-12 12-12h40c6.6 0 12 5.4 12 12v40c0 6.6-5.4 12-12 12zm108-12v-40c0-6.6-5.4-12-12-12h-40c-6.6 0-12 5.4-12 12v40c0 6.6 5.4 12 12 12h40c6.6 0 12-5.4 12-12z"></path></svg></div></div></div>',
            '\t\t\t\t<div class="elementor-widget elementor-widget-jkit_post_terms"><div class="elementor-widget-container"><div class="jeg-elementor-kit jkit-post-terms"><span class="post-terms"><span class="term-list ">ВЕСТИ</span></span></div></div></div>',
            '\t\t\t</section>',
            '\t\t\t<section class="elementor-section elementor-top-section">',
            '\t\t\t\t<div class="elementor-widget elementor-widget-heading"><div class="elementor-widget-container"><h2 class="elementor-heading-title elementor-size-default">ЗАБРАНА ЗА КОРИСТЕЊЕ НА ИЗВОРСКА ВОДА ЗА ПИЕЊЕ ВО ЕЛШАНИ И ВЕЛЕСТОВО</h2></div></div>',
            '\t\t\t\t<div class="elementor-widget elementor-widget-text-editor"><div class="elementor-widget-container"><p>По извршените анализи на ЈЗУ &#8220;Центар за јавно здравје Охрид&#8221; од изворите во селата Елшани и Велестово, донесено е решение со кое се забранува водата да се користи за пиење. Лабораториските анализи покажеле присуство на Е.coli и Колиформни бактерии.</p><p>Се задолжуваат месните заедници во Елшани и Велестово да постават јасно и видливо предупредување дека&nbsp;<strong>ВОДАТА НЕ Е ЗА ПИЕЊЕ.</strong></p></div></div>',
            '\t\t\t</section>',
            '\t\t\t<section class="elementor-section elementor-top-section">',
            '\t\t\t\t<div class="elementor-widget elementor-widget-text-editor"><div class="elementor-widget-container">Tags : </div></div>',
            '\t\t\t\t<div class="elementor-widget elementor-widget-heading"><div class="elementor-widget-container"><h2 class="elementor-heading-title elementor-size-default">Најнови објави</h2></div></div>',
            '\t\t\t\t<p>ИЗВЕСТУВАЊЕ ЗА ИНФО ДЕН ОД ОБЛАСТА НА КУЛТУРАТА</p>',
            '\t\t\t</section>',
            '\t\t</div>',
        ].join('\n'),
    },
};

export const worldFiresHotspot = {
    time_utc: '2026-11-08T12:08:00Z',
    lat: '42.088',
    lon: '21.712',
    frp_mw: '12.4',
    satellite: '  NOAA-20 ',
    sensor: 'viirs',
};

export const iodaSeries = {
    entityType: 'country',
    entityCode: 'MK',
    entityName: 'North Macedonia',
    datasource: 'bgp',
    from: 1_762_000_000,
    until: 1_762_001_800,
    step: 300,
    values: [100, null, 90],
};

export const nbrmRate = {
    rBr: 1,
    datum: '2026-11-17',
    valuta: 'EUR',
    oznaka: 'EUR',
    drzava: 'ЕМИ',
    nomin: 1,
    sreden: 61.7234,
    nazivMak: 'Евро',
    datum_f: '17.11.2026',
};

export const uhmrPage = `<p>Времето на мерење и набљудување на АМС е според временска зона UTC+1 и податоците од истите се однесуваат за даденото време.</p><p>(без менување на летно и зимско време)</p><p><table id="" class="sortable"><thead><tr class="row1"><th class="col1 sorttable_alpha"></th></tr></thead><tbody><tr class="row2"><td class="col1 sorttable_alpha">ИМЕ                  </td><td class="">ДЕН       </td><td class="">ВРЕМЕ</td><td class="">ПРИТИСОК</td><td class="">ТЕМПЕРАТУРА</td><td class="">ВЛАГА</td><td class="">БРЗИНА</td><td class="">ПРАВЕЦ           </td><td class="">ВРНЕЖИ</td><td class="">СНЕГ</td></tr><tr class="row3"><td class="col1 sorttable_alpha">&#8212;&#8212;&#8212;&#8212;&#8212;&#8212;&#8212;</td><td class="">&#8212;&#8212;&#8212;-</td><td class="">&#8212;&#8211;</td><td class="">&#8212;&#8212;&#8211;</td><td class="">&#8212;&#8212;&#8212;&#8211;</td><td class="">&#8212;&#8211;</td><td class="">&#8212;&#8212;</td><td class="">&#8212;&#8212;&#8212;&#8212;&#8212;&#8211;</td><td class="">&#8212;&#8212;</td><td class="">&#8212;-</td></tr><tr class="row4"><td class="col1 sorttable_alpha">Скопје/Карпош       </td><td class="">30.11.2026</td><td class="">12:00</td><td class="">     992</td><td class="">  1.8      </td><td class="">   71</td><td class="">  2.1 </td><td class="">jуг-jугозапад    </td><td class="">  0.0 </td><td class=""></td></tr><tr class="row5"><td class="col1 sorttable_alpha">Скопје/Карпош       </td><td class="">30.11.2026</td><td class="">13:00</td><td class="">     991</td><td class="">  2.1      </td><td class="">   72</td><td class="">  2.8 </td><td class="">jуг-jугозапад    </td><td class="">  0.0 </td><td class=""></td></tr><tr class="row6"><td class="col1 sorttable_alpha">Скопје/Карпош       </td><td class="">30.11.2026</td><td class="">14:00</td><td class="">     990</td><td class="">  2.5      </td><td class="">   73</td><td class="">  3.4 </td><td class="">jуг-jугозапад    </td><td class="">  0.0 </td><td class=""></td></tr><tr class="row7"><td class="col1 sorttable_alpha">Штип                 </td><td class="">30.11.2026</td><td class="">12:00</td><td class="">     992</td><td class="">  2.2      </td><td class="">   70</td><td class="">  6.4 </td><td class="">северозапад      </td><td class="">  0.0 </td><td class=""></td></tr><tr class="row8"><td class="col1 sorttable_alpha">Штип                 </td><td class="">30.11.2026</td><td class="">13:00</td><td class="">     992</td><td class="">  2.3      </td><td class="">   71</td><td class=""> 10.1 </td><td class="">северозапад      </td><td class="">  0.0 </td><td class=""></td></tr><tr class="row9"><td class="col1 sorttable_alpha">Штип                 </td><td class="">30.11.2026</td><td class="">14:00</td><td class="">     992</td><td class="">  2.5      </td><td class="">   73</td><td class=""> 16.2 </td><td class="">северозапад      </td><td class="">  0.0 </td><td class=""></td></tr><tr class="row10"><td class="col1 sorttable_alpha">Попова Шапка/Тетово  </td><td class="">30.11.2026</td><td class="">12:00</td><td class="">        </td><td class=""> -7.2      </td><td class="">     </td><td class="">      </td><td class="">тишина           </td><td class="">      </td><td class=""> 100</td></tr><tr class="row11"><td class="col1 sorttable_alpha">Попова Шапка/Тетово  </td><td class="">30.11.2026</td><td class="">13:00</td><td class="">        </td><td class=""> -7.4      </td><td class="">     </td><td class="">      </td><td class="">тишина           </td><td class="">      </td><td class=""> 105</td></tr><tr class="row12"><td class="col1 sorttable_alpha">Попова Шапка/Тетово  </td><td class="">30.11.2026</td><td class="">14:00</td><td class="">        </td><td class=""> -7.6      </td><td class="">     </td><td class="">      </td><td class="">тишина           </td><td class="">      </td><td class=""> 110</td></tr><tr class="row13"><td class="col1 sorttable_alpha">Ѓавато/Гевгелија     </td><td class="">30.11.2026</td><td class="">12:00</td><td class="">        </td><td class="">           </td><td class="">     </td><td class="">      </td><td class="">тишина           </td><td class="">      </td><td class=""></td></tr><tr class="row14"><td class="col1 sorttable_alpha">Ѓавато/Гевгелија     </td><td class="">30.11.2026</td><td class="">13:00</td><td class="">        </td><td class="">           </td><td class="">     </td><td class="">      </td><td class="">тишина           </td><td class="">      </td><td class=""></td></tr><tr class="row15"><td class="col1 sorttable_alpha">Ѓавато/Гевгелија     </td><td class="">30.11.2026</td><td class="">14:00</td><td class="">        </td><td class="">           </td><td class="">     </td><td class="">      </td><td class="">тишина           </td><td class="">      </td><td class=""></td></tr><tr class="row16"><td class="col1 sorttable_alpha">Струмица             </td><td class="">30.11.2026</td><td class="">12:00</td><td class="">    1002</td><td class="">  8.8      </td><td class="">   85</td><td class="">  3.0 </td><td class="">jугоисток        </td><td class="">  0.6 </td><td class=""></td></tr><tr class="row17"><td class="col1 sorttable_alpha">Струмица             </td><td class="">30.11.2026</td><td class="">13:00</td><td class="">    1002</td><td class="">  8.9      </td><td class="">   86</td><td class="">  3.5 </td><td class="">jугоисток        </td><td class="">  1.2 </td><td class=""></td></tr><tr class="row18"><td class="col1 sorttable_alpha">Струмица             </td><td class="">30.11.2026</td><td class="">14:00</td><td class="">    1002</td><td class="">  9.1      </td><td class="">   88</td><td class="">  4.2 </td><td class="">jугоисток        </td><td class=""> 12.4 </td><td class=""></td></tr><tr class="row19"><td class="col1 sorttable_alpha">Јажинце/Тетово       </td><td class="">30.11.2026</td><td class="">12:00</td><td class="">        </td><td class=""> -0.7      </td><td class="">     </td><td class="">      </td><td class="">/                </td><td class="">  0.0 </td><td class=""></td></tr><tr class="row20"><td class="col1 sorttable_alpha">Јажинце/Тетово       </td><td class="">30.11.2026</td><td class="">13:00</td><td class="">        </td><td class=""> -0.8      </td><td class="">     </td><td class="">      </td><td class="">/                </td><td class="">  0.1 </td><td class=""></td></tr><tr class="row21"><td class="col1 sorttable_alpha">Јажинце/Тетово       </td><td class="">30.11.2026</td><td class="">14:00</td><td class="">        </td><td class=""> -0.9      </td><td class="">     </td><td class="">      </td><td class="">/                </td><td class="">  0.1 </td><td class=""></td></tr><tr class="row22"><td class="col1 sorttable_alpha">Лазарополе           </td><td class="">30.11.2026</td><td class="">14:00</td><td class="">     825</td><td class=""> -5.0      </td><td class="">   78</td><td class="">  1.2 </td><td class="">север-североисток</td><td class="">  0.0 </td><td class="">####</td></tr></tbody></table></p>`;

export const strumicaPost = {
    id: 5307,
    date: '2026-09-21T12:24:59',
    date_gmt: '2026-09-21T10:24:59',
    link: 'https://strumica.gov.mk/водата-од-чесмата-на-стадионот-не-е-исправна/',
    title: {
        rendered:
            'Водата од чесмата на стадионот во Струмица не е исправна за пиење',
    },
    content: {
        rendered:
            '<p>Општина Струмица ги информира граѓаните дека водата од чесмата на стадионот &#8211; бушен бунар во Струмица не е исправна за пиење.</p>\n<p>По извршеното тестирање од страна на Центарот за јавно здравје &#8211; Струмица и врз основа на микробиолошкиот и физичко &#8211; хемиски лабораториски наод, а според Правилникот за безбедноста на водата, испитаниот примерок на вода не одговара поради зголемен вкупен број на аэробни и мезофилни бактерии.</p>\n<p>Водата не смее да се пие додека не се изврши асанација на објектот и околината, и дезинфекција на водата.</p>\n',
        protected: false,
    },
};

export const strumicaAllClearPost = {
    id: 5742,
    date: '2026-10-22T10:45:51',
    date_gmt: '2026-10-22T08:45:51',
    link: 'https://strumica.gov.mk/водата-од-чесмата-на-стадионот-е-безбедна/',
    title: {
        rendered:
            'Водата од чесмата на Стадионот во Струмица е безбедна и исправна за пиење',
    },
    content: {
        rendered:
            '<p>Водата од чесмата на Стадионот е исправна за пиење</p>\n<p>Општина Струмица ги информира граѓаните дека водата од чесмата на Стадионот &#8211; бушен бунар во Струмица е исправна за пиење.</p>\n<p>Во анализата од Центарот за јавно здравје &#8211; Струмица стои дека врз основа на микробиолошкиот и физичко-хемиски лабораториски наод, согласно Правилникот за безбедноста на водата, испитаниот примерок на вода ОДГОВОРА на законските  истручно прописи во однос на испитаните параметри. Во водата НЕМА ПРИСУСТВО на микроорганизми, физички и хемиски супстанции штетни по здравјето на човекот.<br />\nрроор</p>\n',
        protected: false,
    },
};

export const krivogastaniPost = {
    id: 2455,
    date: '2026-08-27T13:48:47',
    date_gmt: '2026-08-27T11:48:47',
    link: 'https://krivogastani.gov.mk/javnata-cheshma-so-kisela-voda-vo-krushea/',
    title: {
        rendered:
            'Јавната чешма со кисела вода во Крушеани не е здравствено исправна за пиење',
    },
    content: {
        rendered:
            '<p><strong>И З В Е С Т У В А Њ Е</strong></p>\n<p>Се известуваат корисниците на<strong>\u00a0јавната чешма со кисела вода</strong>\u00a0во населено место Крушеани дека, Согласно извештајот за здравствена исправност на водата за пиење за примерок земен од\u00a0<strong>јавната чешма (кисела вода)</strong>\u00a0во населено место Крушеани , Лаб.Број 1186/2026 од 06.08.2026 година издаден од ЈЗУ Центар за јавно здравје – Прилеп, Водата не е здравствено исправна заради наод на бактерии Escherichia coli, intestinal enterococci, pseudomonas aeruginosa, зголемен вкупен број на колиформни бактерии, како и зголемено присуство на манган и нитрити, понизок pH и не смее да се користи за пиење.</p>\n',
    },
};

export const krivogastaniPowerPost = {
    id: 3255,
    date: '2026-10-08T11:46:22',
    date_gmt: '2026-10-08T09:46:22',
    link: 'https://krivogastani.gov.mk/izvestuvanje-za-prekin-na-elektroenergetskata-mrezha-12-10-2026-pashino-ruvci-obrshani-krusheani-borotino-manastir-sv-gjorgjija/',
    title: {
        rendered:
            'ИЗВЕСТУВАЊЕ за прекин на електроенергетската мрежа 12.10.2026 &#8211; ПАШИНО РУВЦИ, ОБРШАНИ, КРУШЕАНИ, БОРОТИНО, МАНАСТИР СВ ЃОРЃИЈА',
    },
    content: {
        rendered:
            '<p>Општина Кривогаштани ги известува жителите дека во понеделник, 12.10.2026 година, поради планирани активности на електроенергетската мрежата, ќе има прекин на електричната енергија во периодот од 09:00 до 14:30 часот.<br />\n<strong>Ќе има прекин во следните населени места во Општина Кривогаштани: ПАШИНО РУВЦИ, ОБРШАНИ, КРУШЕАНИ, БОРОТИНО, МАНАСТИР СВ. ЃОРЃИЈА.</strong><br />\nВе замолуваме за разбирање и трпение. Интервенцијата на електричната мрежа се врши со цел нејзино подобрување и обезбедување поквалитетно и постабилно снабдување со електрична енергија.</p>\n<p><a href="https://elektrodistribucija.mk/Grid/OutagesMap.aspx">https://elektrodistribucija.mk/Grid/OutagesMap.aspx</a></p>\n',
    },
};

export const gevgelijaPost = {
    id: 19732,
    date: '2026-10-15T11:48:21',
    date_gmt: '2026-10-15T11:48:21',
    link: 'https://gevgelija.gov.mk/%d0%b2%d0%be%d0%b4%d0%b0%d1%82%d0%b0-%d0%be%d0%b4-%d0%bf%d0%b5%d1%82-%d1%87%d0%b5%d1%88%d0%bc%d0%b8-%d0%b2%d0%be-%d0%bd%d0%b5%d0%b3%d0%be%d1%80%d1%86%d0%b8-%d0%ba%d0%be%d0%bd%d1%81%d0%ba%d0%be-%d0%b8/',
    title: {
        rendered:
            'Водата од пет чешми во Негорци, Конско и Смрдлива Вода не е безбедна за пиење: Поставени табли со предупредување',
    },
    content: {
        rendered:
            '\n<p class="wp-block-paragraph"><img decoding="async" height="16" width="16" src="https://static.xx.fbcdn.net/images/emoji.php/v9/tdc/1/16/26a0.png" alt="⚠️"> Водата од пет јавни чешми на подрачјето на oпштина Гевгелија не ги исполнуваат условите за безбедност и квалитет за пиење, покажуваат резултатите од редовното испитување спроведено од Центарот за јавно здравје- Велес.</p>\n\n\n\n<p class="wp-block-paragraph"><img decoding="async" height="16" width="16" src="https://static.xx.fbcdn.net/images/emoji.php/v9/tdc/1/16/26a0.png" alt="⚠️"> Станува збор за природната чешма „Мурџева“ во Негорци, спомен-чешмата „Катерина“ во Конско, природната чешма на патот во Старо Конско, природната минерална чешма во Смрдлива Вода и водата од водоводот во Смрдлива Вода.</p>\n\n\n\n<p class="wp-block-paragraph"><img decoding="async" height="16" width="16" src="https://static.xx.fbcdn.net/images/emoji.php/v9/tdc/1/16/26a0.png" alt="⚠️"> Поради утврдената неисправност, граѓаните се повикуваат да ги почитуваат поставените предупредувања и да не ја користат водата од наведените чешми за пиење, со цел заштита на здравјето и спречување на можните ризици од употреба на неисправна вода.</p>',
    },
};

function wrapEsmElementor(editorHtml: string, includeStyle = false): string {
    const style = includeStyle
        ? '<style>/*! elementor - v3.19.0 */ .elementor-widget-text-editor .elementor-drop-cap{float:left}</style>'
        : '';
    return [
        '<div data-elementor-type="header" class="elementor">',
        '<nav><ul><li><a href="#">Центар за грижа</a></li><li><a href="#">Контакт</a></li></ul></nav>',
        '</div>',
        '<div data-elementor-type="wp-post" class="elementor">',
        `<div class="elementor-widget elementor-widget-text-editor"><div class="elementor-widget-container">${style}${editorHtml}</div></div>`,
        '</div>',
        '<div data-elementor-type="footer" class="elementor"><ul><li>Ул. Навигација бр. 1</li></ul></div>',
    ].join('\n');
}

export const esmHeatingPost = {
    id: 3917,
    date: '2026-12-09T11:42:40',
    date_gmt: '2026-12-09T11:42:40',
    link: 'https://esm-snabduvanje.mk/?p=3917',
    title: {
        rendered:
            'ПРЕКИН НА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА КАЈ ДЕЛ ОД ПОТРОШУВАЧИТЕ ВО ТАФТАЛИЏЕ 2',
    },
    content: {
        rendered: wrapEsmElementor(
            '<p>Поради дополнителна санација на дистрибутивната мрежа на ул. Московска, испораката на топлинска енергија е прекината за следните потрошувачи:</p><ul><li>Митрополит Т.Гологанов бр.90, 92, 94, 96, 98Б, 147, 149</li><li>Московска бр.24, 30</li><li>Осло бр.6, 11А, 19В</li><li>Јуриј Гагарин бр.24, 26, 28, 30</li><li>Љубица Георгиева бр.1, 11</li><li>Будимпештанска бр.3Б</li><li>Лондонска ББ (Студенски дом Гоце Делчев &#8211; Блок В и Г)</li></ul><p>&nbsp;</p><p>Екипите се на терен и се очекува дефектот да биде саниран во најкраток можен рок.</p><p>&nbsp;</p><p>За дополнителни информации, потрошувачите можат да се јават во Центарот за грижа за потрошувачи на телефонските броеви (02) 3076 200 и 075 400 100.</p>',
        ),
    },
};

export const esmHeatingRestorationPost = {
    id: 3924,
    date: '2026-12-09T16:44:06',
    date_gmt: '2026-12-09T16:44:06',
    link: 'https://esm-snabduvanje.mk/?p=3924',
    title: {
        rendered: 'НОРМАЛИЗИРАНА ИСПОРАКА НА ТОПЛИНСКА ЕНЕРГИЈА ВО ТАФТАЛИЏЕ 2',
    },
    content: {
        rendered: wrapEsmElementor(
            '<p>По санација на <a href="https://esm-snabduvanje.mk/?p=3917">дефектот на дистрибутивната мрежа</a> на ул. Московска, испораката на топлинска енергија е нормализирана за потрошувачите во Тафталиџе 2.</p><p>Овие потрошувачи сега имаат редовна испорака на топлинска енергија:</p><ul><li>Московска бр.24, 30</li></ul><p>За дополнителни информации, граѓаните можат да се обратат во Центарот за грижа на потрошувачи на ЕСМ Снабдување со топлина на броевите <strong>02 3076 200</strong> и <strong>075 400 100</strong>.</p>',
            true,
        ),
    },
};

export const esmHeatingScheduledPost = {
    id: 3971,
    date: '2026-12-25T08:58:09',
    date_gmt: '2026-12-25T08:58:09',
    link: 'https://esm-snabduvanje.mk/?p=3971',
    title: {
        rendered:
            'ВЕЧЕРЕН ПРЕКИН НА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА ВО КИСЕЛА ВОДА И ДЕЛОВИ ОД ПРОЛЕТ И СТАР АЕРОДРОМ',
    },
    content: {
        rendered: wrapEsmElementor(
            '<p>Поради дефект на дистрибутивен вод со голема димензија на ул. „Никола Карев“, испораката на топлинска енергија ќе биде прекината од 19:00 часот на 25.12.2026 година за потрошувачите во населбата Кисела Вода, како и за потрошувачите на следните адреси:</p><ul><li>Мирче Ацев бр.1, 3, 5, 7, 9, 102</li><li>Никола Карев бр.2А, 4, ББ (ЈП Македонска пошта)</li><li>Пролет бр.10А</li><li>Венјамин Мачуковски бр.1, 2, 3, 4</li></ul><p>Санацијата ќе започне на 25.12.2026 година во 19:00 часот, а се очекува да заврши во утринските часови на 26.12.2026 година.</p><p>За дополнителни информации, потрошувачите можат да се јават во Центарот за грижа за потрошувачи на телефонските броеви (02) 3076 200 и 075 400 100.</p>',
        ),
    },
};

export const esmHeatingScheduledRestorationPost = {
    id: 3977,
    date: '2026-12-26T10:04:00',
    date_gmt: '2026-12-26T10:04:00',
    link: 'https://esm-snabduvanje.mk/?p=3977',
    title: {
        rendered:
            'НОРМАЛИЗИРАНА ИСПОРАКА НА ТОПЛИНСКА ЕНЕРГИЈА ВО КИСЕЛА ВОДА И ДЕЛОВИ ОД ПРОЛЕТ И СТАР АЕРОДРОМ',
    },
    content: {
        rendered: wrapEsmElementor(
            '<p>По санација на <a href="https://esm-snabduvanje.mk/?p=3971">дефектот на дистрибутивната мрежа</a> на ул. Никола Карев, испораката на топлинска енергија е нормализирана за потрошувачите во населбата Кисела Вода, како и за потрошувачите на следните адреси:</p><ul><li>Мирче Ацев бр.1, 3, 5, 7, 9, 102</li></ul><p>За дополнителни информации, граѓаните можат да се обратат во Центарот за грижа на потрошувачи на броевите <strong>02 3076 200</strong> и <strong>075 400 100</strong>.</p>',
            true,
        ),
    },
};

export const esmHeatingMultiMunicipalityPost = {
    id: 3825,
    date: '2026-10-13T09:01:30',
    date_gmt: '2026-10-13T09:01:30',
    link: 'https://esm-snabduvanje.mk/?p=3825',
    title: {
        rendered:
            'УТРОВО ПОЧНА ИСПОРАКАТА НА ТОПЛИНСКА ЕНЕРГИЈА, ВО МОМЕНТОВ Е РЕГИСТРИРАН ПРИВРЕМЕН ПРЕКИН ЗА ДЕЛ ОД ПОТРОШУВАЧИТЕ',
    },
    content: {
        rendered: wrapEsmElementor(
            '<p>Денес, во раните утрински часови, започна испораката на топлинска енергија за потрошувачите приклучени на системите за централно греење во Скопје.</p><p>Во моментов, поради зголемени загуби на вода во дистрибутивната мрежа, привремен прекин во испораката на топлинска енергија е регистриран кај дел од потрошувачите во Општина Центар, Општина Кисела Вода, Општина Аеродром и во населбата Автокоманда во Општина Гази Баба.</p><p>Екипите на ЕСМ Дистрибуција на топлина веќе се на терен.</p><p>За дополнителни информации, потрошувачите можат да се обратат во Центарот за грижа на потрошувачи на броевите 02 3076 200 и 075 400 100.</p>',
        ),
    },
};

export const esmHeatingPartialPost = {
    id: 3839,
    date: '2026-10-13T13:17:53',
    date_gmt: '2026-10-13T13:17:53',
    link: 'https://esm-snabduvanje.mk/?p=3839',
    title: {
        rendered:
            'НОРМАЛИЗИРАНА ИСПОРАКАТА ВО АЕРОДРОМ, КИСЕЛА ВОДА И АВТОКОМАНДА, ПРЕКИНОТ СÈ УШТЕ ТРАЕ ВО ДЕЛОВИ ОД ЦЕНТАР',
    },
    content: {
        rendered: wrapEsmElementor(
            '<p>По лоцирањето и изолирањето на дефектите на дистрибутивната мрежа, испораката на топлинска енергија е нормализирана за потрошувачите во <a href="https://esm-snabduvanje.mk/?p=3825">Општина Аеродром, Општина Кисела Вода и населбата Автокоманда во Општина Гази Баба.</a></p><p>Прекин во испораката на топлинска енергија поради санирање на дефекти на дистрибутивната мрежа сè уште има кај дел од потрошувачите во Општина Центар, на следниве адреси:</p><p><strong>Стара скопска чаршија:</strong></p><ul><li>Покриена чаршија бб &#8211; Факултет за ликовна уметност</li><li>Евлија Челебија бб &#8211; Музеј на РСМ</li><li>Прохор Пчински бр. 30 &#8211; ООУ „Јашар Беј Шкупи“</li></ul><p><strong>Делови од Општина Центар:</strong></p><ul><li>11 Октомври бр. 25, 27, 29 и 31</li><li>Славко Јаневски бр. 13, 75, 77 и 118А</li><li>Пролет бр. 1, 4, 9, 9А, 11 и 11А</li></ul><p>Екипите на ЕСМ Дистрибуција на топлина се на терен.</p><p>За дополнителни информации, граѓаните можат да се обратат во Центарот за грижа на потрошувачи на броевите <strong>02 3076 200</strong> и <strong>075 400 100</strong>.</p>',
        ),
    },
};

export const delcevoWaterPost = {
    id: 35239,
    date: '2026-09-11T13:26:51',
    date_gmt: '2026-09-11T11:26:51',
    link: 'https://delcevo.gov.mk/?p=35239',
    title: {
        rendered: 'Соопштение за состојбата со водоснабдување во с. Разловци',
    },
    content: {
        rendered:
            '<div dir="auto">Поради намалениот водостој на каптажните места и на главниот бунар во селото Разловци има недостиг на вода за пиење во селото.</div><div dir="auto">Во таа насока се организира достава на вода за пиење во шишиња и по потреба ќе се обезбедува достава на вода во цистерни за техничка употреба.</div>',
    },
};

export const delcevoRestoredPost = {
    id: 34815,
    date: '2026-07-16T10:38:42',
    date_gmt: '2026-07-16T08:38:42',
    link: 'https://delcevo.gov.mk/?p=34815',
    title: {
        rendered: 'Отстранет дефектот на главната водоводна линија',
    },
    content: {
        rendered:
            '<p>По 24 часа работа на дефектот на главната водоводна линија, синоќа по полноќ, Делчево доби вода во водоводната мрежа.</p>',
    },
};

export const delcevoRoadPost = {
    id: 35145,
    date: '2026-08-27T14:53:35',
    date_gmt: '2026-08-27T12:53:35',
    link: 'https://delcevo.gov.mk/?p=35145',
    title: {
        rendered:
            'Објава за изменет режим на сообраќај за време на настан „Караванот на насмевки е тука – БАСКЕРФЕСТ ВО ДЕЛЧЕВО 2026“',
    },
    content: {
        rendered:
            '<p>Општина Делчево ја известува јавноста дека в сабота на 29.08.2026 година со почеток од 20:30ч до 23:00ч на улицата „Методи Митевски Брицо“ (од семафорите до крстосницата пред мостот на река Брегалница) ќе се одржи настан „Караванот на насмевки е тука – БАСКЕРФЕСТ ВО ДЕЛЧЕВО 2026“ при што сообраќајот на оваа улица во наведениот временски период ќе биде во целосен прекин.</p>',
    },
};
