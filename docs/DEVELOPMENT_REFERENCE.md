# SkyWatch Radar — Development Reference

**Updated:** December 17, 2026  
**Target License (working assumption):** GPL-3.0 (pending full transitive dependency audit)

## 1. Verified Repository Baseline

- **Android UI / Platform:** Kotlin + Jetpack Compose (`minSdk = 26`, `compileSdk = 35`), `12,996` Kotlin lines across `23` source files before Phase 1–2 modular additions.
- **Native Core:** Rust workspace in `rust_core/` (`skywatch_core`, `crates/skywatch-models`, `crates/skywatch-3d`) exposed via `RustBridge.kt` (`libskywatch_core.so`, 34 JNI entrypoints).
- **Primary Existing Subsystems:**
  - `RadarViewModel.kt` (1,292 lines) — state orchestration, polling, filtering, alerts, logbook, ATC audio, overlays.
  - `Terrain3DGlRenderer.kt` (1,710 lines) & `Aircraft3DViewerScreen.kt` (838 lines) — OpenGL ES 2.0 3D DEM terrain + 13 procedural airframe archetypes + altitude-proportional spotter scaling (`41f930c`).
  - `RadarMapScreen.kt` (1,469 lines) & `RadarMapTiles.kt` — `osmdroid` 2D radar map with range rings, overlays, attribution pills.
  - `ArSkyScreen.kt` (244 lines) — CameraX + Rotation Vector AR overlay using Rust `computeArProjections`.
  - `SpotterDatabase.kt` (463 lines) & `HangarBackupManager.kt` (317 lines) — local SQLite sightings/hangar records and ZIP export/import.
  - `LogbookScreen.kt` (284 lines) — sightings, alert rules, and recent alerts.
  - `AircraftDetailSheet.kt` (798 lines) — photo, route, ACARS, NOTAMs, 3D launch, spotter log toggle.

### Identified Baseline Risks & Technical Debt
- Monolithic `RadarViewModel.kt` handled scheduling, fusion, alerts, overlays, and audio in one class.
- No per-provider token bucket, persisted daily credit guard, HTTP `429 Retry-After` backoff, or 3-second viewport stabilization gate.
- No unified field-level provenance / out-of-order rejection store (`MEASURED` vs `INTERPOLATED` vs `ESTIMATED`).
- `LogbookScreen` navigation tab used `Bookmarks` icon and `"Logbook"` label instead of bell / `"Alerts"`.
- AR mode lacked magnetic declination correction (`GeomagneticField`), compass interference warning, and directional guidance cues for a locked target.
- `osmdroid` + Esri basemap licensing requires migration to open vector tiles (e.g., MapLibre + OpenFreeMap/Protomaps) before wide public release (see `docs/MAPLIBRE_VECTOR_MIGRATION.md` and `docs/API_AND_TILE_TERMS.md`).

## 2. Architecture Implemented in This Iteration

| Module | Responsibility | Status |
| --- | --- | --- |
| `data/ProviderRegistry.kt` | `ProviderCapability` descriptors & `AdaptiveProviderScheduler` (dynamic priority, 3 s viewport stabilization, token-bucket rate limiter, persisted daily credits, exponential backoff + jitter, HTTP 429 `Retry-After`, circuit breaker, local SDR priority). | Implemented & wired |
| `data/AircraftFusionStore.kt` | Thread-safe ICAO24 deduplication store, out-of-order report rejection, metadata merging, stale pruning, field provenance (`sources`, `lastReportEpochMs`, `MEASURED`/`INTERPOLATED`/`ESTIMATED`). | Implemented & wired |
| `data/AircraftIdentification.kt` | Local verified ICAO type designator catalog (`manufacturer`, `family`, `variant`, `displayName`, `category`, exact Wikipedia article slug + safe search fallback). Zero background network calls. | Implemented & wired |
| `data/SpotterOpportunityEngine.kt` | `ObservationLocation`, configurable concentric rings (`2, 5, 10, 25, 50 mi` defaults), CPA/ETA/elevation prediction, state machine (`DETECTED`, `APPROACHING`, `DEVELOPING`, `ACTIVE`, `PASSING`, `DEPARTING`, `EXPIRED`, `TRACKING_LOST`) with hysteresis & cooldowns. Strictly lawful civilian observation (excludes military & emergency squawks). | Implemented & wired |
| `ui/LogbookScreen.kt` & `MainActivity.kt` | Renamed tab 3 to **Alerts** (`Icons.Default.Notifications`), added **Nearby** opportunities sub-tab with **Open in AR** launcher while preserving 100% of existing Sightings/Logbook data and internal storage keys. | Implemented |
| `ui/AircraftDetailSheet.kt` | Shows `ICAO — Full Name`, **Source / Position Mode / Position Age** disclosure, **Track in AR (Estimated Position)** button (civilian only), and **Learn about this aircraft — Wikipedia** external browser link. | Implemented |
| `ui/ArSkyScreen.kt` | Added `GeomagneticField` magnetic declination correction, compass accuracy warning banner, locked-target directional cues (`Turn right/left X°`, `Raise/lower phone X°`, `In view — estimated position`), and stale-target alert. | Implemented |

## 3. Data Provider Licensing & Verification Status

| Provider | Operational Status | Licensing Status | Notes |
| --- | --- | --- | --- |
| Local SDR (`dump1090` / `readsb`) | `ACTIVE` | `VERIFIED_USER_LOCAL` | Offline-capable; highest priority; data never uploaded. |
| `adsb.lol` | `ACTIVE` | `VERIFIED_COMMUNITY` | Attribution required; no redistribution without permission. |
| `adsb.fi` | `ACTIVE` | `VERIFIED_COMMUNITY` | Attribution required; no redistribution without permission. |
| `OpenSky Network` | `ACTIVE` | `VERIFIED_COMMUNITY` | Conservative anonymous daily credit budget (`400`/day persisted locally). |
| `Airframes.io` | `DISABLED` | `TERMS_PENDING_VERIFICATION` | No endpoint assumed; disabled until terms/auth verified. |
| `AvioADSB` | `DISABLED` | `TERMS_PENDING_VERIFICATION` | No endpoint assumed; disabled until terms/auth verified. |

## 4. Completed Roadmap Pass (Phase 3)
1. **HTTP `429 Retry-After` Propagation**: `RadarViewModel.fetchOnce()` now parses `HTTP (\d{3})` and `Retry-After:(\d+)s` directly from `rust_core/src/client.rs` error strings and feeds them into `AdaptiveProviderScheduler.recordFailure(...)`.
2. **Multi-Site Observation Locations, Concentric Rings & Preset Rules (`data/ObservationLocationStore.kt`)**: Device-only persistence for saved GPS/home spotting sites, `2 / 5 / 10 / 25 / 50 mi` ring toggles, and preset/custom civilian rules (`General Aviation`, `Helicopters`, `Historical / Classic`, `Custom`), wired into **Alerts → Nearby**.
3. **High-Density Spatial Index & Clustering (`data/AircraftSpatialIndex.kt`)**: `0.5°` grid viewport culling and zoom-dependent clustering wired into `RadarViewModel`. Host-side reference benchmark (Python, `15°×15°` viewport, `1.5°` cluster cells — *algorithmic scaling only, not on-device GPU frame time*):
   - `N=1,000`: build `0.90 ms`, viewport query `0.15 ms`, cluster `0.35 ms`
   - `N=5,000`: build `2.23 ms`, viewport query `0.15 ms`, cluster `1.64 ms`
   - `N=10,000`: build `4.11 ms`, viewport query `0.19 ms`, cluster `3.46 ms`
   - `N=25,000`: build `12.12 ms`, viewport query `0.23 ms`, cluster `8.50 ms`
   - `N=50,000`: build `29.19 ms`, viewport query `0.34 ms`, cluster `15.93 ms`
4. **GPL-3.0 Dependency & Asset Audit (`docs/LICENSE_AUDIT.md`)**: Audited all direct Gradle and Cargo dependencies. Flagged `org.json:json:20240303` (JSON License "not Evil" clause) for removal/replacement before public GPL-3.0 release.

## 5. Remaining Pre-Release Items (Requires Online CI / Physical Device)
1. **MapLibre Vector Migration**: Requires online Maven download of MapLibre SDK & open vector tile style (`docs/MAPLIBRE_VECTOR_MIGRATION.md`).
2. **Removed `org.json:json:20240303`** (verified offline APK build using Android SDK's built-in `org.json`).
3. **Add official GPL-3.0 `LICENSE` file** from GNU (https://www.gnu.org/licenses/gpl-3.0.txt) and CI transitive license check (`cargo-deny`).
4. *On-device frame-time profiling deferred/skipped per user direction.*
