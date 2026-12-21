# SkyWatch Radar (Web) — GitHub Pages

A zero-key, ad-free, open-source browser port of **SkyWatch Radar**. Runs completely statically on GitHub Pages with no backend or build step.

## Deploy on GitHub Pages (3 steps)

1. Push this repo (with the `docs/` folder) to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, choose **`main`/`master`**, folder **`/docs`**, and click **Save**.

Your live radar will be available at `https://<your-username>.github.io/<repo-name>/`.

## Included Features (Website)

- Automated multi source adsb info polling.
- **10-second smoothstep dead-reckoning interpolation** between polls (no rubber-banding).
- Leaflet radar map with Dark Radar, OpenStreetMap, Esri Satellite, **RainViewer live weather overlay**, range rings, and callsign labels.
- Dynamic draw-able alert zones
- Airspace class and approach cone visual layers
- ATC scope-like call-sign labels, aircraft path prediction line and toggle able dynamic collision alerts

## Included Features (Mobile)

- Automated multi source adsb info polling.
- **10-second smoothstep dead-reckoning interpolation** between polls (no rubber-banding).
- Leaflet radar map with Dark Radar, OpenStreetMap, Esri Satellite, radar and weater visual layers, range rings, and toggle able callsign labels.
- 3D Aircraft viewer with open sourced 3d terrain
- Hanger that stores spotted and logged aircraft complete with pictures and the ability to fly them
- AR mode to spot planes in the sky or find a specific plane
- Airspace class visual layers
- ATC scope-like call-sign labels, aircraft path prediction line and toggle able close collision alerts
- GPS based spotter line drawn on map to help in spotting planes
