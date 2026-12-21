/* SkyWatch Radar — Airframes.io Digital Messaging & Voice Cueing / Dark Contact Correlation */
(function () {
  "use strict";

  const msgCache = new Map();

  window.SkyWatchComms = {
    // Optional Airframes.io ACARS/VDL2/HFDL messages lookup (gracefully degrades if blocked/no key)
    async fetchAirframesMessages(ac, fetchJson) {
      const hex = String(ac.hex || "").trim().toUpperCase();
      const cs = String(ac.callsign || "").trim().toUpperCase();
      const key = `${hex}|${cs}`;
      const hit = msgCache.get(key);
      const ttl = window.SKYWATCH_CONFIG?.COMMS_TTL_MS || 60000;
      if (hit && Date.now() - hit.ts < ttl) return hit.data;

      const apiKey = window.SKYWATCH_CONFIG?.AIRFRAMES_API_KEY;
      const out = { ok: false, messages: [], note: "Airframes.io live ACARS requires CORS proxy or optional API key; showing local matches only." };
      try {
        const url = hex
          ? `https://api.airframes.io/messages?icao=${encodeURIComponent(hex)}&limit=5${apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : ""}`
          : `https://api.airframes.io/messages?flight=${encodeURIComponent(cs)}&limit=5${apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : ""}`;
        const d = await fetchJson(url, 5500);
        const list = Array.isArray(d) ? d : (d?.messages || d?.data || []);
        if (list.length > 0) {
          out.ok = true;
          out.note = `${list.length} message(s) from Airframes.io`;
          out.messages = list.slice(0, 5).map(m => ({
            time: m.timestamp || m.created_at || "",
            source: m.source?.type || m.protocol || "ACARS",
            text: m.text || m.message || m.decoded?.text || JSON.stringify(m).slice(0, 120),
          }));
        } else {
          out.ok = true;
          out.note = "No recent ACARS/VDL2/HFDL messages for this aircraft.";
        }
      } catch {
        // graceful degradation: never crash or spam console
      }
      msgCache.set(key, { ts: Date.now(), data: out });
      return out;
    },

    // Correlate external voice/radio transcript JSON callsigns against active ADS-B/MLAT aircraft map
    // Accepts array of objects: [{ callsign, freq, source, text, time }] or plain string array ["UAL123", ...]
    correlateVoiceTranscript(entries, aircraftMap) {
      const activeCallsigns = new Set();
      const activeRegs = new Set();
      for (const ac of aircraftMap.values()) {
        if (ac.callsign) activeCallsigns.add(ac.callsign.trim().toUpperCase());
        if (ac.reg) activeRegs.add(ac.reg.trim().toUpperCase().replace(/-/g, ""));
      }

      const dark = [];
      const matched = [];
      const seen = new Set();
      for (const raw of (entries || [])) {
        const item = typeof raw === "string" ? { callsign: raw, source: "Voice/Transcript" } : (raw || {});
        const cs = String(item.callsign || item.flight || item.ident || "").trim().toUpperCase();
        if (!cs || cs.length < 3 || seen.has(cs)) continue;
        seen.add(cs);
        const norm = cs.replace(/-/g, "");
        const isMatched = activeCallsigns.has(cs) || activeRegs.has(norm);
        const record = {
          callsign: cs,
          freq: item.freq || item.frequency || "",
          source: item.source || "Voice Feed",
          text: item.text || item.transcript || "",
          time: item.time || item.timestamp || new Date().toLocaleTimeString(),
          status: isMatched ? "CORRELATED" : "DARK",
        };
        if (isMatched) matched.push(record);
        else dark.push(record);
      }
      return { matched, dark };
    },

    async fetchExternalVoiceFeed(fetchJson) {
      const url = window.SKYWATCH_CONFIG?.VOICE_FEED_URL;
      if (!url) return null;
      try {
        const d = await fetchJson(url, 6000);
        return Array.isArray(d) ? d : (d?.entries || d?.callsigns || null);
      } catch {
        return null;
      }
    },
  };
})();
