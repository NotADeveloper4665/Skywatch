/* SkyWatch Radar — RainViewer Precipitation Radar Service (native CORS, zero proxy) */
(function () {
  "use strict";

  const cache = new Map();

  function getCached(key) {
    const entry = cache.get(key);
    const ttl = window.SKYWATCH_CONFIG?.WEATHER_TTL_MS || 420000;
    if (entry && Date.now() - entry.ts < ttl) return entry.data;
    return null;
  }

  function setCached(key, data) {
    cache.set(key, { ts: Date.now(), data });
  }

  window.SkyWatchWeather = {
    async fetchRainViewerFrames(fetchJson) {
      const key = "rainviewer:frames";
      const hit = getCached(key);
      if (hit !== null) return hit;
      try {
        const d = await fetchJson("https://api.rainviewer.com/public/weather-maps.json", 7000);
        const host = d?.host || "https://tilecache.rainviewer.com";
        const past = (d?.radar?.past || []).map(f => ({ ...f, kind: "Observed" }));
        const nowcast = (d?.radar?.nowcast || []).map(f => ({ ...f, kind: "Forecast" }));
        const out = { host, frames: [...past, ...nowcast] };
        setCached(key, out);
        return out;
      } catch {
        return { host: "https://tilecache.rainviewer.com", frames: [] };
      }
    },
  };
})();
