# SkyWatch Radar 3D Viewer

SkyWatch Radar 3D integrates directly into the existing Rust + Android repo without adding paid APIs, API keys, ads, or GPL FlightGear assets.

## Cargo Workspace Architecture (`rust_core/`)

1. **`skywatch_core`** (`rust_core/src/lib.rs`)
   - Keeps all existing JNI exports intact and adds:
     - `resolveModel3d(typeCode, category, isMilitary, operator)`
     - `computeAttitude3d(groundSpeedMps, headingDeg, verticalRateMps, onGround, aglM, aoaOffsetDeg, dtSec)`
     - `getModelAttributions()`
2. **`skywatch-models`** (`rust_core/crates/skywatch-models/`)
   - Resolves ICAO type codes via `models.toml` in order: **exact → wildcard → ICAO wake/emitter category → generic**.
   - Defaults to logo-free neutral silhouettes; applies low-vis slate tint for military traffic and optional operator tinting.
   - Build-time `build.rs` verifies every model entry in `LICENSES.md` is **CC0** or **CC BY 4.0** and generates the UI attribution list.
3. **`skywatch-3d`** (`rust_core/crates/skywatch-3d/`)
   - `Wgs84 ↔ Ecef ↔ Enu` transforms (`f64` state, `f32` GPU).
   - `AttitudeEstimator`: coordinated-turn roll `atan(v * turn_rate / g)` clamped to `±35°` with low-pass filtering, pitch from `asin(vr / v)` plus type AoA offset, and low-AGL takeoff rotation / landing flare blending.
   - `SmoothingBuffer`: ~1.5 s interpolation buffer with dead-reckoning and snapback on large position jumps.

## Adding New 3D Models

1. Place a **CC0** or **CC BY 4.0** `.glb` model in `rust_core/crates/skywatch-models/assets/` (never GPL FlightGear assets).
2. Add its mapping under `[exact]`, `[wildcards]`, or `[categories]` in `rust_core/crates/skywatch-models/models.toml`.
3. Add a matching license entry in `rust_core/crates/skywatch-models/LICENSES.md`. `build.rs` fails the build if a license is missing or unsupported.
4. Run `cargo test --workspace --no-fail-fast` to verify resolution and attribution generation.

## Android UI & Camera Modes

- Launched from **`AircraftDetailSheet` → "View in 3D"** (no extra clutter on the top map bar).
- Camera modes:
  - **Orbit**: drag to rotate freely around the aircraft; zoom buttons adjust distance.
  - **Chase**: locked behind the aircraft heading with slight drag offset.
  - **Cockpit**: nose-forward artificial horizon HUD driven by live pitch/roll/heading.
  - **Free**: unconstrained free-look angle around the ENU frame.
- Lighting direction follows `computeSolarSpotterInfo(lat, lon)`.
- Respects `UnitSystem` (`AVIATION` vs `METRIC`) and `atcLandscapeMode`.

## Verification

```bash
cd rust_core && cargo test --workspace --no-fail-fast
cd ../android && gradle assembleDebug --no-daemon --offline
```
