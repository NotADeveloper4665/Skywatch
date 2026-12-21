# SkyWatch Radar — Tile & API Terms / Attribution Verification

**Verified:** December 17, 2026

> Reminder: "No API key" does **not** mean unrestricted public or commercial redistribution. Review these requirements before publishing SkyWatch Radar publicly.

| Source | Required Attribution | Key Usage Restrictions | Action Taken |
| --- | --- | --- | --- |
| **OpenStreetMap (`tile.openstreetmap.org` / `TileSourceFactory.MAPNIK`)** | `© OpenStreetMap contributors` (plus ODbL notice in docs/credits) | Must send a distinct, stable `User-Agent` (not a generic library default). **No bulk downloading, pre-seeding, or scraping.** Best-effort, no SLA; cache ≥ 7 days / honor headers. | Upgraded `osmdroid` `userAgentValue` to `SkyWatchRadar/1.0 (com.skywatch.radar)`; added visible on-map attribution pill. |
| **Esri ArcGIS Basemaps (`World_Dark_Gray_Base`, `World_Imagery`, `World_Topo_Map`, `NatGeo_World_Map`, `World_Street_Map`, `World_Light_Gray_Base`)** | `Sources: Esri, HERE, Garmin, © OpenStreetMap contributors, and the GIS user community.` | Unauthenticated direct tile URLs are subject to Esri licensing terms (ArcGIS Developer / Enterprise / Online subscription terms). Plan a fallback to open vector tiles (e.g., OpenFreeMap/Protomaps with MapLibre) before wide public release. | Added visible on-map attribution pill when Esri basemaps are active. |
| **FAA ArcGIS Aviation Charts (`VFR_Sectional`, `IFR_AreaLow`, `IFR_High`)** | `FAA Aeronautical Information Services (not for navigation)` | US federal government chart contents are public domain in the US, though third-party ArcGIS hosting may have fair-use limits. Never market as certified navigation data. | Attribution + "not for nav" notice added when FAA chart overlays are active. |
| **Other Free Aviation / OSINT Feeds** | Credit each community feed in About/Settings (e.g., `adsb.lol`, `adsb.fi`, `OpenSky Network`, `AviationWeather.gov`, `RainViewer`, `GPSJam.org`, `CelesTrak`, `Digitraffic AIS`, `USNI News`). | Honor HTTP `429 Retry-After` and send descriptive `User-Agent` headers (e.g., `Digitraffic-User: SkyWatchRadar/1.0`). | Already honored in `rust_core`. |
