# SkyWatch Radar — GPL-3.0 Dependency & Asset License Audit

**Audited:** December 17, 2026  
**Target Project License (working assumption):** GPL-3.0-or-later

> This audit covers direct dependencies declared in `android/app/build.gradle.kts` and `rust_core/**/Cargo.toml`. Run a full transitive license scan (`cargo-deny` / Gradle license report) in CI with internet access before publishing a signed public release.

## 1. Android Direct Dependencies (`android/app/build.gradle.kts`)

| Dependency | Version | License | GPL-3.0 Compatible? | Action / Notes |
| --- | --- | --- | --- | --- |
| AndroidX Compose / Activity / Lifecycle / CameraX / Media3 | BOM `2024.09.03` / `1.9.2` / `2.8.6` / `1.4.0` / `1.4.1` | Apache-2.0 | Yes | Permissive, compatible with GPL-3.0. |
| `org.osmdroid:osmdroid-android` | `6.1.20` | Apache-2.0 | Yes | Library is permissive; **tile endpoints** carry separate terms (see `docs/API_AND_TILE_TERMS.md`). |
| `io.coil-kt:coil-compose` | `2.7.0` | Apache-2.0 | Yes | Compatible with GPL-3.0. |
| `org.jetbrains.kotlinx:kotlinx-coroutines-android` | `1.8.1` | Apache-2.0 | Yes | Compatible with GPL-3.0. |
| `org.json:json` | *Removed* | Android SDK built-in | Resolved | Removed `org.json:json:20240303` dependency; app now uses the Android SDK `org.json` classes directly. |
| `junit:junit` (test only) | `4.13.2` | EPL-1.0 | Test-only | Not linked into shipped APK. |

## 2. Rust Direct Dependencies (`rust_core/Cargo.toml`)

| Crate | Version | License | GPL-3.0 Compatible? |
| --- | --- | --- | --- |
| `jni` | `0.21` | MIT OR Apache-2.0 | Yes |
| `serde` / `serde_json` | `1.0` | MIT OR Apache-2.0 | Yes |
| `reqwest` | `0.12` | MIT OR Apache-2.0 | Yes |
| `h3o` | `0.6` | Apache-2.0 | Yes |
| `tokio` | `1.40` | MIT | Yes |
| `log` | `0.4` | MIT OR Apache-2.0 | Yes |
| `android_logger` | `0.14` | MIT OR Apache-2.0 | Yes |
| `thiserror` | `1.0` | MIT OR Apache-2.0 | Yes |
| `rustls` (via `reqwest` `rustls-tls`) | transitive | Apache-2.0 / ISC / MIT | Yes |

## 3. Assets & External Data Terms

- **3D Models:** `rust_core/crates/skywatch-models/LICENSES.md` tracks CC0/CC-BY attributions; no GPL FlightGear assets are bundled. Procedural OpenGL ES 2.0 silhouettes in `Terrain3DGlRenderer.kt` are original project code.
- **Basemap & Aviation Tiles:** Esri World Imagery / Dark Gray direct URLs have ArcGIS licensing constraints for wide public redistribution. Complete the open-vector-tile migration (`docs/MAPLIBRE_VECTOR_MIGRATION.md`) before broad public release.
- **Disabled Unverified Providers:** `Airframes.io` and `AvioADSB` remain disabled (`TERMS_PENDING_VERIFICATION`) in `ProviderRegistry.kt`.

## 4. Open Action Before Public Tag
1. Remove the `implementation("org.json:json:20240303")` Gradle line (Android SDK already ships `org.json` on `minSdk 26`, or swap to `kotlinx.serialization-json`).
2. Add a top-level `LICENSE` file (GPL-3.0) and automated CI license check (`cargo-deny` + Gradle license report).
