/* SkyWatch Radar — Data Enrichment Service (adsbdb.com + Planespotters.net + 24h cache) */
(function () {
  "use strict";

  const LS_KEY = "skywatch_enrich_v1";
  const MAX_ENTRIES = 250;
  const mem = new Map();

  function loadStore() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const now = Date.now();
      for (const [k, v] of Object.entries(parsed || {})) {
        if (v && v.exp > now) mem.set(k, v);
      }
    } catch { /* ignore corrupted storage */ }
  }

  function saveStore() {
    try {
      const obj = {};
      const entries = Array.from(mem.entries()).slice(-MAX_ENTRIES);
      for (const [k, v] of entries) obj[k] = v;
      localStorage.setItem(LS_KEY, JSON.stringify(obj));
    } catch { /* quota exceeded: keep memory cache */ }
  }

  function getCached(key) {
    const entry = mem.get(key);
    if (!entry) return null;
    if (Date.now() > entry.exp) { mem.delete(key); return null; }
    return entry.data;
  }

  function setCached(key, data) {
    const ttl = window.SKYWATCH_CONFIG?.ENRICH_TTL_MS || 86400000;
    mem.set(key, { exp: Date.now() + ttl, data });
    saveStore();
  }

  loadStore();

  window.SkyWatchEnrichment = {
    async fetchAircraft(hex, fetchJson) {
      const cleanHex = String(hex || "").trim().toUpperCase();
      if (!cleanHex) return null;
      const key = `ac:${cleanHex}`;
      const hit = getCached(key);
      if (hit !== null) return hit;

      let out = null;
      try {
        const res = await fetchJson(`https://api.adsbdb.com/v0/aircraft/${encodeURIComponent(cleanHex)}`, 6000);
        const a = res?.response?.aircraft;
        if (a) {
          out = {
            source: "adsbdb.com",
            reg: a.registration || "",
            type: a.type || "",
            icaoType: a.icao_type || "",
            manufacturer: a.manufacturer || "",
            owner: a.registered_owner || "",
            country: a.registered_owner_country_name || "",
            photoUrl: a.url_photo || a.url_photo_thumbnail || null,
            photoThumb: a.url_photo_thumbnail || a.url_photo || null,
          };
        }
      } catch { /* graceful fallback */ }

      // Fallback to Planespotters.net if adsbdb lacks a photo
      if (!out || !out.photoUrl) {
        try {
          const ps = await fetchJson(`https://api.planespotters.net/pub/photos/hex/${encodeURIComponent(cleanHex)}`, 6000);
          const p = ps?.photos?.[0];
          const pUrl = p?.thumbnail_large?.src || p?.thumbnail?.src || null;
          if (pUrl) {
            out = out || { source: "planespotters.net", reg: "", type: "", icaoType: "", manufacturer: "", owner: "", country: "" };
            out.photoUrl = pUrl;
            out.photoThumb = p?.thumbnail?.src || pUrl;
            out.photoCredit = p?.photographer || "Planespotters.net";
          }
        } catch { /* graceful degradation */ }
      }

      setCached(key, out || {});
      return out || null;
    },

    async fetchCallsign(callsign, fetchJson) {
      const cleanCs = String(callsign || "").trim().toUpperCase();
      if (!cleanCs || cleanCs.length < 3) return null;
      const key = `cs:${cleanCs}`;
      const hit = getCached(key);
      if (hit !== null) return hit && hit.origin ? hit : null;

      let out = null;
      try {
        const res = await fetchJson(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cleanCs)}`, 6000);
        const fr = res?.response?.flightroute;
        if (fr && (fr.origin || fr.destination)) {
          out = {
            source: "adsbdb.com",
            callsign: fr.callsign || cleanCs,
            airline: fr.airline?.name || "",
            origin: fr.origin ? {
              code: fr.origin.icao_code || fr.origin.iata_code || "",
              iata: fr.origin.iata_code || "",
              name: fr.origin.name || fr.origin.municipality || "",
              city: fr.origin.municipality || "",
              country: fr.origin.country_name || "",
              lat: Number(fr.origin.latitude),
              lon: Number(fr.origin.longitude),
            } : null,
            dest: fr.destination ? {
              code: fr.destination.icao_code || fr.destination.iata_code || "",
              iata: fr.destination.iata_code || "",
              name: fr.destination.name || fr.destination.municipality || "",
              city: fr.destination.municipality || "",
              country: fr.destination.country_name || "",
              lat: Number(fr.destination.latitude),
              lon: Number(fr.destination.longitude),
            } : null,
          };
        }
      } catch { /* graceful degradation */ }

      setCached(key, out || {});
      return out;
    },

    async enrichAll(ac, fetchJson) {
      const [aircraft, route] = await Promise.all([
        this.fetchAircraft(ac.hex, fetchJson),
        this.fetchCallsign(ac.callsign, fetchJson),
      ]);
      return { aircraft, route };
    },
  };
})();
