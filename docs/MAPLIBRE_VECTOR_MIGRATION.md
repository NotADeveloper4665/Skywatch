# Open-Source Vector Map Guide (MapLibre Native + OpenFreeMap / VersaTiles)

Why this is a separate doc: adding `org.maplibre.gl:android-sdk` requires downloading new Maven artifacts over HTTPS, which is unavailable in the offline build sandbox (missing Java trust store). You can enable this cleanly when building on your machine or in GitHub Actions.

## Free Zero-Key Vector Tile Providers

| Provider | Cost / Key | Style URLs | Notes |
| --- | --- | --- | --- |
| **OpenFreeMap** (`openfreemap.org`) | Free, **no API key**, commercial use allowed, no published view cap | `https://tiles.openfreemap.org/styles/dark` (Dark Radar)<br>`https://tiles.openfreemap.org/styles/liberty` (Street)<br>`https://tiles.openfreemap.org/styles/positron` (Minimal Light)<br>`https://tiles.openfreemap.org/styles/bright` (Bright)<br>`https://tiles.openfreemap.org/styles/fiord` (Slate/Dark Blue) | Weekly planet PMTiles/MBTiles available; offline downloads allowed up to 3,000 tiles / 50 MB per user-initiated download (max 4 parallel requests, unique `User-Agent`). |
| **VersaTiles** (`versatiles.org`) | 100% FLOSS, **no API key**, no tracking | `https://tiles.versatiles.org/` | Open-source Rust/TypeScript stack with vector tiles, aerial imagery, and 3D terrain; fully self-hostable. |
| **Protomaps** (`protomaps.com`) | Free for non-commercial; single static `.pmtiles` file | Self-host or CDN range requests | Best option for dead-zone offline regional packs stored right on device storage. |

## Recommended Migration Steps (Side-by-Side First)
1. **Add dependency** in `android/app/build.gradle.kts` (when online):
   ```kotlin
   implementation("org.maplibre.gl:android-sdk:11.8.0")
   ```
2. **Initialize once** in `MainActivity.onCreate()` (or Application):
   ```kotlin
   MapLibre.getInstance(this)
   ```
3. **Add a toggle in `SettingsScreen.kt`** (`Use Vector Map (MapLibre Beta)`) so users can switch between `osmdroid` (existing raster maps + FAA charts) and `MapLibre` without breaking anything.
4. **Render layers using GeoJSON Sources + SymbolLayer / LineLayer / FillLayer:**
   - Replace `osmdroid` `Marker` bitmaps for aircraft with a single GPU-accelerated `SymbolLayer` backed by a `GeoJsonSource` updated from `RadarViewModel.aircraft`.
   - Keep `RadarTileOverlayController` for FAA VFR/IFR raster overlays by adding them as `RasterSource` + `RasterLayer` inside MapLibre's `Style`.
5. **Attribution:** Display `OpenFreeMap © OpenMapTiles Data from OpenStreetMap` (or VersaTiles attribution) in the bottom-right corner.
