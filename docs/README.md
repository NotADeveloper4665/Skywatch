# SkyWatch Radar (Web) — GitHub Pages

A zero-key, ad-free, open-source browser port of **SkyWatch Radar**. Runs completely statically on GitHub Pages with no backend or build step.

## Deploy on GitHub Pages (3 steps)

1. Push this repo (with the `docs/` folder) to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, choose **`main`/`master`**, folder **`/docs`**, and click **Save**.

Your live radar will be available at `https://<your-username>.github.io/<repo-name>/`.

## Included Features

- Live zero-key ADS-B feed selector (`Auto`, `adsb.lol`, `adsb.fi`, `Military`, `LADD`, `PIA`, `OpenSky`) with automatic **Demo Mode** fallback when offline or CORS-blocked.
- **10-second smoothstep dead-reckoning interpolation** between polls (no rubber-banding).
- Exact `C17`/`C17A` classifier so Cessna `C170`/`C172`/`C175`/`C177` display as light props instead of C-17 Globemasters.
- Leaflet radar map with Dark Radar, OpenStreetMap, Esri Satellite, **RainViewer live weather overlay**, range rings, and callsign labels.
- **Built-in WebGL 3D Viewer** with procedural silhouettes (Airliner, Twin Prop, Light Prop, Cargo C-17, Fighter, Helicopter), dynamic spinning propeller blur shader, wingtip vortices, and high-altitude contrails.
- **Hangar** saved sightings (`localStorage`) with JSON export/import and **METAR** weather lookup.
