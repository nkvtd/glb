<div align="center">
  <br />
  <img src=".github/logo_text.svg" alt="glb logo" width="360" />
  <br /><br />

  <p align="center">
    <strong>Civic data aggregator and geospatial API for Macedonia</strong>
  </p>

  <p align="center">
    Built to collect fragmented public utility notices, infrastructure outages, and environmental measurements across Macedonia and deliver structured, geo-tagged telemetry to developers and community channels.
  </p>

  <p align="center">
    <a href="https://glb.mk/api/reports"><strong>Live API</strong></a> •
    <a href="https://glb.mk"><strong>Live Dashboard</strong></a> •
    <a href="#overview">Overview</a> •
    <a href="#key-features">Features</a> •
    <a href="#tech-stack">Tech Stack</a> •
    <a href="#data-sources--scrapers">Data Sources</a> •
    <a href="#api-reference--usage">API Reference</a> •
    <a href="#development-setup">Development</a> •
    <a href="#production-deployment">Production</a>
  </p>

  <p align="center">
    <a href="https://github.com/nkvtd/glb/actions/workflows/lint.yml"><img src="https://img.shields.io/github/actions/workflow/status/nkvtd/glb/lint.yml?style=flat-square&logo=github&label=lint" alt="Lint Status" /></a>
    <a href="https://github.com/nkvtd/glb/actions/workflows/docker.yml"><img src="https://img.shields.io/github/actions/workflow/status/nkvtd/glb/docker.yml?style=flat-square&logo=docker&logoColor=white&label=docker" alt="Docker Build" /></a>
    <img src="https://img.shields.io/badge/node-%3E%3D24.0.0-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 24.0.0" />
    <img src="https://img.shields.io/badge/typescript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 7.0" />
    <img src="https://img.shields.io/badge/hono-4.13-E36002?style=flat-square&logo=hono&logoColor=white" alt="Hono 4.13" />
    <img src="https://img.shields.io/badge/postgis-18--3.6-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 18 + PostGIS 3.6" />
    <img src="https://img.shields.io/badge/license-Apache_2.0-blue?style=flat-square" alt="Apache-2.0 License" />
  </p>
</div>

---

<!-- omit in toc -->
## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Tech Stack](#tech-stack)
- [Architecture \& Pipeline](#architecture--pipeline)
- [Data Sources \& Scrapers](#data-sources--scrapers)
- [GIS \& Spatial Engine](#gis--spatial-engine)
- [API Reference \& Usage](#api-reference--usage)
  - [Endpoints Overview](#endpoints-overview)
  - [Querying Reports (`/api/reports`)](#querying-reports-apireports)
  - [Querying Events (`/api/events`)](#querying-events-apievents)
  - [Querying Municipalities (`/api/municipalities`)](#querying-municipalities-apimunicipalities)
  - [Code Examples](#code-examples)
- [Development Setup](#development-setup)
  - [Prerequisites](#prerequisites)
  - [1. Clone \& Install](#1-clone--install)
  - [2. Configure Environment Variables](#2-configure-environment-variables)
  - [3. Build, Migrate \& Seed GIS Data](#3-build-migrate--seed-gis-data)
  - [4. Run in Development Mode](#4-run-in-development-mode)
  - [Available Scripts](#available-scripts)
- [Production Deployment](#production-deployment)
  - [Launching with Docker Compose](#launching-with-docker-compose)
- [Project Structure](#project-structure)
- [Contributing](#contributing)
- [License](#license)

---

## Overview

Public infrastructure data in Macedonia—power outages, water supply defects, air quality readings, and national notices—is scattered across disconnected institutional portals, ArcGIS layers, and unformatted text feeds. Checking whether an outage in your neighborhood is planned or when service will be restored typically requires digging through multiple websites by hand.

**glb** solves this by acting as an automated civic carrier pigeon.

It operates as two strictly separated processes sharing a single PostgreSQL + PostGIS database:
1. **A Write-Only Background Worker (`src/worker.ts`)** that runs scheduled scraping strategies, normalizes raw upstream payloads into clean Macedonian prose, fans out multi-village/multi-street notices into individual reports, resolves locations against official municipal boundaries and an OpenStreetMap place gazetteer, reconciles event lifecycles, and dispatches real-time alerts to Discord.
2. **A Read-Only HTTP Server (`src/server.ts`)** powered by **Hono** that serves validated, cursor-paginated, and spatially indexed data at **[https://glb.mk/api](https://glb.mk/api/reports)**.

> **Companion Web Dashboard (`glb::watch`):** An interactive, real-time map, local GPS radar, and searchable incident registry powered by this API is live at **[https://glb.mk](https://glb.mk)**

---

## Key Features

- **Strategy-Driven Scraping Engine:** Each upstream provider is encapsulated in a strongly typed `ScrapingStrategy` validated at runtime with **Zod** and scheduled via **Croner**.
- **Two-Layer PostGIS Spatial Resolution:** `MunicipalityResolver` maps exact WGS 84 coordinates (`ST_Covers`) and Macedonian/English strings to official administrative `PCODEX` identifiers, while its sibling `PlaceResolver` forward-geocodes text-only reports to point coordinates against a municipality-scoped OpenStreetMap gazetteer (`places`), leaving municipality-wide notices unpinned for polygon fallback.
- **Granular Multi-Place Fan-Out:** Notices affecting multiple villages or streets are expanded into one report per place so each affected location gets its own label, point geometry, and independent alert lifecycle.
- **Automated Lifecycle Reconciliation:** A 15-minute background reconciler automatically transitions records between `scheduled`, `ongoing`, `ended`, `omitted`, and `unknown` states—handling open-ended state-feed superseding and stale upstream feeds without manual intervention.
- **Single-Alert Relay (`glb::relay`):** Pushes color-coded embeds to Webhook channels (Discord, etc.) in rate-limited batches when incidents become `ongoing`, tracking active locations so consecutive hourly updates never spam the channel.
- **Keyset Cursor Pagination:** Deterministic tuple-based cursor pagination (`(sortExpr, id)`) across all collection endpoints with zero offset performance degradation.
- **Hardened Read-Only API:** Built-in IP rate limiting (`60 req/min` aware of Cloudflare Tunnel headers), strict request/response DTO validation, security headers, and structured **Winston** rotating logs.

---

## Tech Stack

| Category | Technology | Role in `glb` |
| :--- | :--- | :--- |
| **Runtime & Language** | Node.js `>=24.0.0`, TypeScript `7.0` | Native ESM execution, `fetch` with `AbortSignal`, and strict compiler checks (`NodeNext`). |
| **HTTP Framework** | Hono `4.x`, `@hono/node-server` | Read-only REST API routing, security headers, CORS, request ID correlation, and IP rate limiting (`hono-rate-limiter`). |
| **Database & GIS** | PostgreSQL `18`, PostGIS `3.6` | Relational storage with GiST-indexed `geometry(Point, 4326)` and `geometry(MultiPolygon, 4326)` columns. |
| **ORM & Migrations** | Drizzle ORM, Drizzle Kit, `drizzle-zod` | Type-safe SQL queries, schema-driven DTO projection, and automated SQL migration generation. |
| **Validation** | Zod `4.x`, `zod-validation-error` | Runtime validation for environment config, upstream scraper payloads, HTTP query parameters, and response DTOs. |
| **Scheduling** | Croner `10.x`, `p-queue` | In-process cron scheduling with overlap protection (`protect: true`) for scrapers and the 15-minute lifecycle reconciler; a bounded `p-queue` (`concurrency: 4`) smooths startup bursts and overlapping cron ticks. |
| **Logging** | Winston, `winston-daily-rotate-file` | Structured JSON file logs (7-day retention for combined, error, exception, and rejection streams) and formatted console output. |
| **Build & Quality** | Esbuild, Biome `2.5` | Fast ESM bundling to `dist/` and unified linting, formatting, and import sorting. |
| **Deployment** | Docker Buildx, GitHub Actions, Arcane | Multi-arch (`linux/amd64`, `linux/arm64`) images published to GHCR and rolled out automatically in production. |

---

## Architecture & Pipeline

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                      Upstream Civic Data Sources                          │
│        EVN           •   Vodovod Skopje           •   MOEPP (Air)         │
│        AMSM          •   Meteoalarm               •   Sensor.Community    │
│        EMSC          •   Vodovod Kumanovo         •   Vodovod Prilep      │
│        NBRM          •   WorldFires (VIIRS)       •   IODA                │
│        Opština Veles •   Opština Debrca           •   Opština Ilinden     │
│        Opština Ohrid •   Opština Strumica         •   UHMR (Weather)      │
│        Opština Krivogaštani • Opština Gevgelija   •   ESM Heating         │
│        Opština Delčevo                                                    │
└───────────────────────────────────────────────────────────────────────────┘
                                   │  Scheduled Cron Jobs
                                   ▼
┌───────────────────────────────────────────────────────────────────────────┐
│  Background Worker (src/worker.ts)                                        │
│  • Zod Upstream Validation, Multi-Place Fan-Out & Macedonian Prose        │
│  • MunicipalityResolver (PostGIS ST_Covers + Text Cascade)                │
│  • PlaceResolver (Municipality-Scoped OSM Settlement/Neighborhood/Street) │
│  • Transactional Upsert, Deduplication & 15-min Lifecycle Reconciler      │
│  • AlertDispatcher -> Webhook Channels (glb::relay)                       │
└───────────────────────────────────────────────────────────────────────────┘
                                   │  Drizzle ORM
                                   ▼
┌───────────────────────────────────────────────────────────────────────────┐
│  PostgreSQL 18 + PostGIS 3.6                                              │
│  • Tables: municipalities, places, reports (spatial), events (national)   │
│  • GiST Spatial Indexes (SRID 4326) & Composite B-Tree Indexes            │
└───────────────────────────────────────────────────────────────────────────┘
                                   │  Read-Only Queries & DTO Mapping
                                   ▼
┌───────────────────────────────────────────────────────────────────────────┐
│  Hono REST API Server (src/server.ts)                                     │
│  • Rate Limiting, CORS, Secure Headers & Request ID Correlation           │
│  • Endpoints: /api/reports, /api/events, /api/municipalities              │
│  • Live API: https://glb.mk/api                                           │
│  • Live Dashboard (glb::watch): https://glb.mk                            │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Data Sources & Scrapers

The worker currently runs 23 active scraping strategies on their respective cron schedules, alongside the 15-minute status reconciler:

| Source ID | Category | Target | Schedule | Upstream Provider | Resolution & Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `evn` | `power` | `reports` | `*/30 * * * *` | **EVN Elektrodistribucija** | Hashes distribution center, interruption type, place, address, timeframe, and voltage level into a deterministic 32-character SHA-256 `externalId`. Resolves municipalities via `MunicipalityResolver`. When `nasMesto` is municipality-only, extracts prefixed streets, neighborhoods, and villages from `adresa` and fans out multi-place outages into one row per place, geocoding each row through `PlaceResolver`. |
| `esm-heating` | `power` | `reports` | `*/30 * * * *` | **ESM Snabduvanje so Toplina – Skopje** | Polls the WordPress REST API for Skopje district-heating outage and restoration notices, dropping warm-weather pauses and administrative posts. Uses restoration notices (via `?p=<id>` links or a 7-day same-municipality fallback) to close active outages without emitting standalone restoration rows, and age-gates unclosed outages at 7 days. Parses explicit `Europe/Skopje` scheduled starts, scopes to the 7 Skopje heating municipalities, and fans out per street via `PlaceResolver`, falling back to neighborhood or municipality rows when a street cannot be geocoded. |
| `vodovod-skopje` | `water` | `reports` | `*/30 * * * *` | **JP Vodovod i Kanalizacija – Skopje** | Queries the ArcGIS MapServer for active and recent water/sewage interventions. Extracts `POINT(lng lat)` geometries (falling back to `PlaceResolver` when upstream geometry is absent), formats urgency and street details into prose, and resolves municipalities via text cascade with a PostGIS point-in-polygon fallback. |
| `moepp` | `air_quality` | `reports` | `*/30 * * * *` | **Ministry of Environment (MOEPP)** | Fetches monitoring stations and hourly pollutant concentrations (`PM10`, `PM2.5`, `NO₂`, `O₃`, `SO₂`, `CO`). Resolves municipalities via PostGIS point-in-polygon (`ST_Covers`) with text fallback. Marks poor air quality (`index 04–06`) as `ongoing` (triggering a single alert per smog episode) and normal readings as `omitted` (stored for API querying without alert spam). |
| `amsm-fuel` | `fuel_price` | `events` | `0 */2 * * *` | **AMSM (Auto Moto Association)** | Fetches retail fuel prices (`ЕУРОСУПЕР БС-95`, `ЕУРОСУПЕР БС-98`, `ЕУРОДИЗЕЛ`) in MKD and EUR. Hashes the active price decision so new events and alerts are only dispatched when retail prices change, automatically superseding the previous price record. |
| `meteoalarm` | `weather` | `reports` | `*/15 * * * *` | **Meteoalarm (EUMETNET / UHMR)** | Scrapes official CAP weather warnings. Sanitizes text encodings, maps awareness types and severity levels into Macedonian prose, and fans out regional alerts (`NUTS3`) across all member municipalities via `resolveRegion()`. Hashes event type, severity, onset, expiry, and municipality into a deterministic 32-character SHA-256 `externalId` so re-pushed warnings (rotating CAP `identifier`/`uuid`/`sent`) dedupe instead of spamming duplicate reports. |
| `uhmr-observations` | `weather` | `reports` | `*/30 * * * *` | **UHMR (Хидрометеоролошки завод)** | Parses the official station-observation HTML table (~69 stations, three latest hourly readings at a fixed UTC+1 with no DST) into one open-ended state-feed report per station, keyed by the newest usable observation (falling back to earlier hourly rows when UHMR pre-publishes empty rows) and deduplicated by a station/day/time hash. Resolves each station through its official AMS coordinates (exact station pin in `coordinates`, municipality via `ST_Covers`), falling back to a small mk.wikipedia-verified override table before the fuzzy text cascade for stations missing from UHMR's 2018 coordinate file. Threshold readings — strong wind (≥ 14 m/s), heavy rain (≥ 10 mm), extreme heat (≥ 35 °C) or cold (≤ −15 °C), snow cover (≥ 20 cm) — become `ongoing` (one alert per episode); normal readings are stored as `omitted`. |
| `sensor-community` | `air_quality` | `reports` | `*/15 * * * *` | **Sensor.Community (airRohr)** | Aggregates private air quality and weather sensors (`PM10`, `PM2.5`, temperature, humidity, pressure) per municipality. Applies a 4-stage sanitization pipeline (filtering indoor nodes, dead fans, and fog condensation spikes) and computes a 20% trimmed mean. |
| `emsc-csem` | `earthquake` | `reports` | `*/10 * * * *` | **EMSC-CSEM (FDSNWS)** | Queries recent earthquakes in a bounding box around Macedonia and resolves epicentres via PostGIS `ST_Covers`. Domestic quakes are kept at `M ≥ 2.0`; cross-border quakes only at `M ≥ 3.0`, stored without a municipality but with a spatial point so radius queries include felt border events. Quakes up to one hour old insert as `ongoing` for alerting and auto-end on the next reconciler tick. |
| `vodovod-kumanovo` | `water` | `reports` | `*/30 * * * *` | **JP Vodovod – Kumanovo** | Scrapes daily water network defect and intervention lists via the WordPress REST API. Extracts individual street/settlement items, splits multi-location items joined with `и` + location prefix into per-location rows, resolves point coordinates via `PlaceResolver`, and maps `Europe/Skopje` daily bounds into `reports`. |
| `vodovod-prilep` | `water` | `reports` | `*/30 * * * *` | **JKP Vodovod i Kanalizacija – Prilep** | Scrapes daily water supply bulletins and emergency notices via the WordPress REST API. Stores the daily municipal supply summary (`omitted` when normal, `ongoing` when disrupted) and emits per-street outage reports with their scheduled `Europe/Skopje` time window (e.g., `08:00–14:00`) and `PlaceResolver` coordinates. |
| `opstina-veles` | `water`, `road` | `reports` | `*/30 * * * *` | **Општина Велес** | Scrapes the municipal WordPress feed (category 42), classifying mixed water and road notices via keyword gates (EVN-style power posts are left to the `evn` source) while skipping administrative noise and water lab reports. Parses `Europe/Skopje` event windows, fans out multi-village lists into one row per village (keeping streets/landmarks single), geocodes via `PlaceResolver`, and pins `municipalityCode = 'MK0010100'`. |
| `opstina-debrca` | `water` | `reports` | `*/30 * * * *` | **Општина Дебрца** | Scrapes the municipal WordPress feed (category 50), filtering turbidity/do-not-drink warnings and pump/pipe defect outages out of PR/governance noise. Water-safe lab verdicts are used in memory to close matching bans and outages without emitting standalone all-clear rows. Parses explicit body date periods and single-day `Europe/Skopje` windows, expands village lists (including shared-noun directional pairs) into one geocoded row per village via `PlaceResolver`, strips Outlook signatures/PDF attachments, and pins `municipalityCode = 'MK0030400'`. |
| `opstina-delcevo` | `water`, `road` | `reports` | `*/30 * * * *` | **Општина Делчево** | Polls the unfiltered municipal WordPress feed for water outages/bans and road regimes/closures across both announcements and news categories, skipping urban-planning, contract, completed-work, and electricity posts. Water restoration notices are used in memory to close older open-ended water notices without emitting standalone rows. Parses `Europe/Skopje` timed, overnight, and open-ended road windows, fans out multi-village water lists via `PlaceResolver`, and pins `municipalityCode = 'MK0020300'`. |
| `opstina-ilinden` | `water`, `road` | `reports` | `*/30 * * * *` | **Општина Илинден** | Scrapes the municipal WordPress feed (category 12), classifying notices by title (water outages vs. street/asphalt works) while skipping administrative noise. Parses body event windows in `Europe/Skopje`, age-gates undated notices at 3 days (water) / 7 days (road), fans out multi-settlement lists into one geocoded row per settlement via `PlaceResolver`, and pins `municipalityCode = 'MK0080700'`. |
| `opstina-ohrid` | `water`, `road` | `reports` | `*/30 * * * *` | **Општина Охрид** | Polls the municipal WordPress feed (category 10) and classifies mixed drinking-water bans and road notices. Parses `Europe/Skopje` road windows, extracts quoted streets (`улица „…“`) and village targets, fans out multi-village water bans into one geocoded row per village via `PlaceResolver`, age-gates open-ended water bans at 14 days and undated road notices at 7 days, and pins `municipalityCode = 'MK0031000'`. |
| `opstina-krivogastani` | `water` | `reports` | `*/30 * * * *` | **Општина Кривогаштани** | Polls the municipal WordPress feed (category 12, Соопштенија), drops electricity and all-clear/ban-lift notices, and classifies drinking-water bans and supply outages. Bans stay open-ended for 14 days; outages parse dated `Europe/Skopje` windows or age at 3 days. Fans out settlement lists into one geocoded row per settlement via `PlaceResolver` and pins `municipalityCode = 'MK0050400'`. |
| `opstina-gevgelija` | `water`, `road` | `reports` | `*/30 * * * *` | **Општина Гевгелија** | Polls the unfiltered latest-posts feed, drops electricity-titled and water all-clear/ban-lift notices, and classifies ban-dominant water notices before road notices. Parses multi-day and per-day road windows, fans out multi-settlement water lists into one geocoded row per settlement via `PlaceResolver`, and pins `municipalityCode = 'MK0040500'`. |
| `opstina-strumica` | `water` | `reports` | `*/30 * * * *` | **Општина Струмица** | Polls the municipal WordPress feed with `search=вода`, keeping fountain and village drinking-water bans and supply outages out of PR/waste noise. Fans out multi-village notices into one geocoded row per village via `PlaceResolver` and uses all-clear lab verdicts only in memory for accurate per-village closures (including partial lifts) without emitting standalone all-clear rows. Age-gates open-ended bans at 14 days and outages at 3 days, and pins `municipalityCode = 'MK0041000'`. |
| `nbrm-rates` | `currency_exchange` | `events` | `5 0 * * *` | **National Bank (NBRM)** | Fetches the current daily exchange-rate list, keeps one event for the active list, and retains the rates and application dates in its raw payload. |
| `worldfires-hotspots` | `wildfire` | `reports` | `*/15 * * * *` | **WorldFires (NASA FIRMS VIIRS)** | Clusters 375 m VIIRS thermal anomalies within ~1.5 km and 6 hours into fire incidents, resolving municipalities via PostGIS `ST_Covers` (keeping cross-border passes at `FRP ≥ 10 MW`). Tracks chronological satellite passes so intensifying fires emit tier-escalated alerts and auto-close superseded tiers without duplicate steady-fire spam. |
| `ioda` | `internet` | `events` | `*/10 * * * *` | **IODA (Georgia Tech)** | Tracks national internet health from 24-hour `bgp` and `ping-slash24` raw signals for the country and 15 domestic ISPs, aggregating multi-ASN operators. Normal readings are stored as `omitted`; degraded or outage states become `ongoing` state-feed events naming the affected operators. |
| `ioda-regions` | `internet` | `reports` | `*/10 * * * *` | **IODA (Georgia Tech)** | Fetches 24-hour regional signals for Macedonian municipalities and aggregates them per resolved municipality. Regions are mapped through `MunicipalityResolver` (with small IODA-specific overrides); normal areas are `omitted` while degraded/outage areas are `ongoing`. Daily per-municipality state IDs (`municipalityCode-date-status`) keep repeated normal readings from spamming rows while preserving incident transitions and same-day recovery. |

> **Supported Schema Categories & Statuses:**
> - **Localized Reports (`reports`):** `power`, `water`, `road`, `weather`, `wildfire`, `air_quality`, `earthquake`, `internet`
> - **National Events (`events`):** `fuel_price`, `currency_exchange`, `internet`
> - **Lifecycle Statuses:** `scheduled`, `ongoing`, `ended`, `unknown`, `omitted`

---

## GIS & Spatial Engine

Administrative boundaries and the place gazetteer are seeded together in one atomic transaction via `src/infrastructure/database/seed.ts`:

> **Municipal Boundaries Source:** [HDX — Macedonia Administrative Boundaries (Admin Level 0–2)](https://data.humdata.org/dataset/cod-ab-mkd/resource/9ac00088-e0d1-47b0-a4cd-06500776e93b) (`data/mkd_admbnda_adm2_2025_AB.geojson`)
> **Place Gazetteer Source:** OpenStreetMap Macedonia extract compiled into `data/mkd_places_osm_2026.json` via `scripts/extract-osm-places.ts` (`npm run data:osm`)

- **Municipal Polygons & Centroids (`municipalities`):** Each feature in the HDX GeoJSON collection is stored with its `PCODEX` (`code`), `ADM2_PCODE` (`municipalityCode`), `ADM1_PCODE` (`regionCode`), Macedonian and English names, `urban`/`rural` morphological type, `MultiPolygon` boundary (`SRID 4326`), and a surface-guaranteed centroid computed via `ST_PointOnSurface`.
- **Place Gazetteer (`places`) & Forward Geocoding (`PlaceResolver`):** Named settlements, neighborhoods, and streets from OpenStreetMap are seeded into `places` and tagged with their containing `municipality_code` via PostGIS `ST_Covers`. At worker startup, `PlaceResolver` builds an in-memory municipality-scoped, kind-aware index that forward-geocodes text-only reports to point coordinates (`geom`), applying symmetric Cyrillic homoglyph, ordinal, honorific, and municipality-scoped alias normalization plus a guarded 1-edit Levenshtein fallback that rejects ambiguous ties—while single-segment municipality-wide notices intentionally stay `geom = null`.
- **Hybrid Proximity Search:** When querying `/api/reports` with `lat`, `lng`, and `radius`, PostGIS returns both exact point reports within the radius (`ST_DWithin` on `reports.geom`) **and** municipality-wide reports (where `geom IS NULL`) whose municipal boundary intersects the search radius.

---

## API Reference & Usage

The live production deployment is publicly available at:

> **Base URL:** `https://glb.mk/api`

All endpoints are read-only (`GET`), CORS-enabled, and rate-limited to **60 requests per minute per IP**. Internal scraping metadata (`rawPayload`, `scrapedAt`, `updatedAt`, and raw EWKB geometry columns) is automatically stripped and transformed into clean DTOs.

### Endpoints Overview

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/ping` | Liveness check returning `{ "message": "pong" }`. |
| `GET` | `/api/ready` | Readiness check verifying PostgreSQL connectivity (`SELECT 1`). |
| `GET` | `/api/reports` | Cursor-paginated list of localized civic reports with text, date, category, and spatial proximity filters. |
| `GET` | `/api/reports/:id` | Fetch a single localized report by its numeric ID. |
| `GET` | `/api/events` | Cursor-paginated list of national/non-spatial events. |
| `GET` | `/api/events/:id` | Fetch a single national event by its numeric ID. |
| `GET` | `/api/municipalities` | Cursor-paginated list of Macedonia municipalities with optional GeoJSON boundary polygons and point-in-polygon lookup. |
| `GET` | `/api/municipalities/:code` | Fetch a single municipality by its `PCODEX` code (includes `MultiPolygon` boundary by default). |

---

### Querying Reports (`/api/reports`)

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `cursor` | `string` | — | Base64URL keyset pagination cursor from `meta.nextCursor`. |
| `pageSize` | `number` | `20` | Items per page (`1`–`100`). |
| `sortBy` | `string` | `startsAt` | Sort column: `id`, `observedAt`, `startsAt`, or `endsAt`. |
| `sortDirection` | `string` | `desc` | Sort direction: `asc` or `desc`. |
| `status` | `string` | — | Comma-separated statuses: `scheduled`, `ongoing`, `ended`, `unknown`, `omitted`. |
| `category` | `string` | — | Comma-separated categories: `power`, `water`, `road`, `weather`, `wildfire`, `air_quality`, `earthquake`, `internet`. |
| `source` | `string` | — | Upstream scraper source identifier (e.g., `evn`, `vodovod-skopje`, `moepp`). |
| `municipalityCode` | `string` | — | Filter by official `PCODEX` code (e.g., `MK0080903`). |
| `search` | `string` | — | Case-insensitive substring search (`1`–`100` chars) across `title`, `description`, and `locationLabel`. |
| `from` | `Date / ISO` | — | Lower bound timestamp matched against `COALESCE(startsAt, observedAt)`. |
| `to` | `Date / ISO` | — | Upper bound timestamp matched against `COALESCE(startsAt, observedAt)`. |
| `lat` | `number` | — | Latitude (`-90` to `90`). Must be provided together with `lng`. |
| `lng` | `number` | — | Longitude (`-180` to `180`). Must be provided together with `lat`. |
| `radius` | `number` | `5000` | Search radius in meters (`50`–`50000`) around `lat`/`lng`. |

---

### Querying Events (`/api/events`)

Supports `cursor`, `pageSize` (default `20`), `sortBy` (`id`, `observedAt`, `startsAt`, `endsAt`), `sortDirection` (`asc`, `desc`), `status` (comma-separated), `category` (comma-separated: `fuel_price`, `currency_exchange`, `internet`), `source`, `search` (`title`, `description`), `from`, and `to`.

---

### Querying Municipalities (`/api/municipalities`)

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `cursor` | `string` | — | Base64URL keyset pagination cursor. |
| `pageSize` | `number` | `100` | Items per page (`1`–`100`). |
| `sortBy` | `string` | `nameMk` | Sort column: `id`, `code`, `nameMk`, or `nameEn`. |
| `sortDirection` | `string` | `asc` | Sort direction: `asc` or `desc`. |
| `regionCode` | `string` | — | Filter by `ADM1_PCODE` region code (e.g., `MK008`). |
| `municipalityCode` | `string` | — | Filter by `ADM2_PCODE` code (e.g., `MK00809`). |
| `morphologicalType` | `string` | — | Filter by `urban` or `rural`. |
| `search` | `string` | — | Case-insensitive search across Macedonian/English municipality & region names and `code`. |
| `lat` & `lng` | `number` | — | Point-in-polygon lookup (`ST_Covers`) returning the municipality containing those coordinates. |
| `includeBoundary` | `boolean` | `false` | Set to `true` to include the full GeoJSON `MultiPolygon` `boundary` in each item (`true` by default on `/api/municipalities/:code`). |

---

### Code Examples

**1. Fetch ongoing power, water, and air quality reports:**
```bash
curl -s "https://glb.mk/api/reports?category=power,water,air_quality&status=ongoing&pageSize=5" | jq
```

**2. Spatial radius search (reports within 3 km of central Skopje):**
```bash
curl -s "https://glb.mk/api/reports?lat=41.9981&lng=21.4254&radius=3000" | jq
```

**3. Reverse-geocode coordinates to a Macedonia municipality:**
```bash
curl -s "https://glb.mk/api/municipalities?lat=41.9981&lng=21.4254&includeBoundary=false" | jq
```

**4. Paginating reports in TypeScript / JavaScript:**
```typescript
const baseUrl = 'https://glb.mk/api/reports';

async function fetchActiveReports() {
    const params = new URLSearchParams({
        status: 'ongoing,scheduled',
        category: 'power,water,air_quality',
        pageSize: '20',
        sortBy: 'startsAt',
        sortDirection: 'desc',
    });

    const res = await fetch(`${baseUrl}?${params.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const { data, meta } = await res.json();
    console.log(`Fetched ${data.length} reports. Next cursor:`, meta.nextCursor);
}
```

**Example `/api/reports` Response Payload:**
```json
{
  "data": [
    {
      "id": 42,
      "externalId": "8f3c2a91d4e6b70192a3c4d5e6f70819",
      "source": "evn",
      "category": "power",
      "title": "Планирани прекини: Јане Сандански, Аеродром",
      "description": "Без електрична енергија ќе останат корисниците во: бул. Јане Сандански.",
      "municipalityCode": "MK0080901",
      "locationLabel": "Јане Сандански, Аеродром",
      "status": "ongoing",
      "observedAt": "2026-10-22T17:30:00.000Z",
      "startsAt": "2026-10-22T07:00:00.000Z",
      "endsAt": "2026-10-22T13:00:00.000Z",
      "coordinates": {
        "lng": 21.4628,
        "lat": 41.9854
      }
    }
  ],
  "meta": {
    "nextCursor": "eyJ2IjoiMjAyNi0xMC0yMlQwNzowMDowMC4wMDBaIiwiaWQiOjQyfQ",
    "hasNextPage": true
  }
}
```

---

## Development Setup

### Prerequisites
- **Node.js** `>= 24.0.0`
- **PostgreSQL** with the **PostGIS** extension (or Docker)

### 1. Clone & Install

```bash
git clone https://github.com/nkvtd/glb.git
cd glb
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and configure your environment:

```bash
cp .env.example .env
```

`src/core/config.ts` validates the following variables at startup:

```ini
# HTTP Server Port (optional, defaults to 8080)
PORT=8080

# PostgreSQL + PostGIS Connection URL (required)
DATABASE_URL=postgresql://postgres:password@localhost:5432/glb-db

# Discord Webhook URL for real-time alerts (optional)
DISCORD_WEBHOOK_URLS=https://discord.com/api/webhooks/aaa/bbb,https://discord.com/api/webhooks/ccc/ddd
```

### 3. Build, Migrate & Seed GIS Data

Build the bundle, apply the Drizzle SQL migrations (which enable the `postgis` extension and create all tables/indexes), and seed both the Macedonia municipal boundaries (`data/mkd_admbnda_adm2_2025_AB.geojson`) and OpenStreetMap place gazetteer (`data/mkd_places_osm_2026.json`) in one atomic transaction:

```bash
# Bundle TypeScript to dist/ (required by db:seed)
npm run build

# Run Drizzle migrations
npm run db:migrate

# Seed municipalities and OSM places into PostGIS
npm run db:seed
```

### 4. Run in Development Mode

Run the Hono server and the background worker in separate terminals using `tsx`:

```bash
# Terminal 1 — Start the Hono API server on http://localhost:8080/api
npm run dev:server

# Terminal 2 — Start the scraping orchestrator & reconciler worker
npm run dev:worker
```

### Available Scripts

| Script | Command | Description |
| :--- | :--- | :--- |
| `npm run dev:server` | `tsx src/server.ts` | Run the HTTP API server directly from TypeScript source. |
| `npm run dev:worker` | `tsx src/worker.ts` | Run the background scraper worker directly from source. |
| `npm run build` | `rimraf dist && node esbuild.config.js` | Bundle and minify `src/**/*.ts` into `dist/` via Esbuild. |
| `npm run start:server` | `node dist/server.js` | Run the compiled production HTTP server. |
| `npm run start:worker` | `node dist/worker.js` | Run the compiled production background worker. |
| `npm run db:generate` | `drizzle-kit generate` | Generate new SQL migration files from `src/core/schema.ts`. |
| `npm run db:migrate` | `drizzle-kit migrate` | Apply pending SQL migrations to the database. |
| `npm run db:seed` | `node dist/infrastructure/database/seed.js` | Seed `data/mkd_admbnda_adm2_2025_AB.geojson` (`municipalities`) and `data/mkd_places_osm_2026.json` (`places`) in one atomic transaction. |
| `npm run data:osm` | `tsx scripts/extract-osm-places.ts` | Extract settlements, neighborhoods, and streets from an OSM `.osm.pbf` file into `data/mkd_places_osm_2026.json`. |
| `npm test` | `node --import tsx --test "tests/*.test.ts"` | Run the automated test suite. |
| `npm run lint` | `biome check src tests` | Run Biome linter and formatter checks. |
| `npm run lint:fix` | `biome check --write src tests` | Automatically fix lint and formatting issues with Biome. |
| `npm run format` | `biome format --write src tests` | Format source and tests using Biome (`4` spaces, single quotes). |

---

## Production Deployment

In production, **glb** is packaged into a multi-architecture (`linux/amd64`, `linux/arm64`) Docker image published to `ghcr.io/nkvtd/glb:latest` and orchestrated via `docker-compose.yml`.

The production stack consists of four services:
1. **`postgres` (`postgis/postgis:18-3.6`):** Spatial database using Docker secrets for password management.
2. **`migrate` (`ghcr.io/nkvtd/glb:latest`):** One-shot initialization container that waits for `postgres` to become healthy, constructs `DATABASE_URL` from the Docker secret, and runs `npm run db:migrate` and `npm run db:seed`.
3. **`server` (`ghcr.io/nkvtd/glb:latest`):** Runs `npm run start:server` once `migrate` completes, exposing port `8080` with a built-in `/api/ready` healthcheck.
4. **`worker` (`ghcr.io/nkvtd/glb:latest`):** Runs `npm run start:worker` in the background once `migrate` completes.

### Launching with Docker Compose

1. Create the database password secret file from the example template:
   ```bash
   cp secrets/database_password.example.txt secrets/database_password.txt
   # Edit secrets/database_password.txt with your strong database password
   ```

2. Ensure the external proxy network exists (if routing via an edge proxy or tunnel):
   ```bash
   docker network create edge-proxy
   ```

3. Configure your `.env` file (e.g., `DISCORD_WEBHOOK_URLS`, `POSTGRES_USER`, `POSTGRES_DB`) and start the stack:
   ```bash
   docker compose pull
   docker compose up -d
   ```

---

## Project Structure

```text
glb/
├── data/
│   ├── mkd_admbnda_adm2_2025_AB.geojson # Official HDX Macedonia Admin Level 2 boundaries
│   └── mkd_places_osm_2026.json         # OpenStreetMap settlements, neighborhoods & streets gazetteer
├── scripts/
│   └── extract-osm-places.ts            # Builds data/mkd_places_osm_2026.json from an OSM PBF extract
├── secrets/
│   └── database_password.example.txt    # Template for Docker Compose DB secret
├── src/
│   ├── core/
│   │   ├── config.ts                    # Zod-validated environment configuration
│   │   ├── enums.ts                     # Report and event category definitions
│   │   ├── schema.ts                    # Drizzle ORM tables, PostGIS types & enums
│   │   ├── types/                       # Typed rawPayloads per source
│   │   └── validation/                  # Upstream response Zod schemas
│   ├── infrastructure/
│   │   ├── alerting/                    # AlertChannel interface, Dispatcher & DiscordChannel
│   │   ├── database/                    # pg Pool, Drizzle instance, migrations & GIS seeder
│   │   └── logging/                     # Winston console + daily rotating file logger
│   ├── modules/
│   │   ├── api/                         # Hono app, routes, Drizzle queries & DTO validators
│   │   └── scraping/                    # ScrapingOrchestrator, MunicipalityResolver, PlaceResolver & Strategies
│   ├── server.ts                        # Read-only HTTP API entrypoint
│   └── worker.ts                        # Write-only background scraper entrypoint
├── tests/                               # Node test suite covering strategies, resolvers, API & utilities
├── Dockerfile                           # Multi-stage Node 24 Alpine build
├── biome.json                           # Biome linter & formatter configuration
├── docker-compose.yml                   # Production multi-container orchestration
├── drizzle.config.ts                    # Drizzle Kit configuration
├── esbuild.config.js                    # Esbuild ESM bundler configuration
├── package.json
└── tsconfig.json
```

---

## Contributing

Contributions, new utility scraping strategies, and geospatial improvements are welcome:

1. Fork the repository and create a feature branch.
2. Follow the existing module conventions (use explicit `.js` extensions on relative imports for `NodeNext` ESM resolution).
3. Run `npm run lint`, `npx tsc --noEmit`, and `npm test` to verify your changes pass **Biome**, strict TypeScript checks, and the test suite.
4. Submit a Pull Request.

---

## License

Licensed under the **Apache License 2.0**.