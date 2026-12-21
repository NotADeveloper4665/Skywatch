/* SkyWatch Radar — OpenAIP Airspace, Airport & NavAid Overlay Service */
(function () {
  "use strict";

  const cache = new Map();
  const AIRSPACE_COLORS = {
    0: "#64748b", // Other
    1: "#ef4444", // Restricted
    2: "#f97316", // Danger
    3: "#dc2626", // Prohibited
    4: "#38bdf8", // CTR
    5: "#22c55e", // TMZ
    6: "#eab308", // RMZ
    7: "#0ea5e9", // TMA
    8: "#a855f7", // TRA
  };

  window.SkyWatchOpenAIP = {
    hasKey() {
      return Boolean(window.SKYWATCH_CONFIG?.OPENAIP_API_KEY);
    },

    async fetchOverlay(bounds, fetchJson) {
      const key = window.SKYWATCH_CONFIG?.OPENAIP_API_KEY;
      if (!key) {
        return { ok: false, reason: "missing_key", airspaces: [], airports: [], navaids: [] };
      }
      const bbox = `${bounds.getWest().toFixed(2)},${bounds.getSouth().toFixed(2)},${bounds.getEast().toFixed(2)},${bounds.getNorth().toFixed(2)}`;
      const cached = cache.get(bbox);
      const ttl = window.SKYWATCH_CONFIG?.OPENAIP_TTL_MS || 1800000;
      if (cached && Date.now() - cached.ts < ttl) return cached.data;

      const base = "https://api.core.openaip.net/api";
      const q = `bbox=${encodeURIComponent(bbox)}&limit=60&apiKey=${encodeURIComponent(key)}`;
      try {
        const [asRes, apRes, navRes] = await Promise.all([
          fetchJson(`${base}/airspaces?${q}`, 7000).catch(() => null),
          fetchJson(`${base}/airports?${q}`, 7000).catch(() => null),
          fetchJson(`${base}/navaids?${q}`, 7000).catch(() => null),
        ]);
        const data = {
          ok: true,
          airspaces: asRes?.items || [],
          airports: apRes?.items || [],
          navaids: navRes?.items || [],
        };
        cache.set(bbox, { ts: Date.now(), data });
        return data;
      } catch {
        return { ok: false, reason: "network_error", airspaces: [], airports: [], navaids: [] };
      }
    },

    colorForType(typeCode) {
      return AIRSPACE_COLORS[typeCode] || "#38bdf8";
    },
  };
})();
