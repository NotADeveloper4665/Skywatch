/* SkyWatch Radar — Centralized Service Configuration & Resilience Layer */
(function () {
  "use strict";

  const qs = new URLSearchParams(location.search);
  const readOpt = (qsKey, lsKey, fallback = "") => {
    const fromQs = qs.get(qsKey);
    if (fromQs) {
      localStorage.setItem(lsKey, fromQs.trim());
      return fromQs.trim();
    }
    return (localStorage.getItem(lsKey) || fallback).trim();
  };

  const existing = window.SKYWATCH_CONFIG || {};
  window.SKYWATCH_CONFIG = {
    // Configurable polling & cache TTLs (ms)
    ADSB_POLL_MS: Number(existing.ADSB_POLL_MS || 10000),
    ENRICH_TTL_MS: Number(existing.ENRICH_TTL_MS || 24 * 60 * 60 * 1000), // 24 hours
    WEATHER_TTL_MS: Number(existing.WEATHER_TTL_MS || 7 * 60 * 1000),     // 7 minutes
    WEATHER_MAX_RPM: Number(existing.WEATHER_MAX_RPM || 90),              // safety margin under 100 req/min
    OPENAIP_TTL_MS: Number(existing.OPENAIP_TTL_MS || 30 * 60 * 1000),    // 30 minutes
    COMMS_TTL_MS: Number(existing.COMMS_TTL_MS || 60 * 1000),             // 60 seconds

    // Optional external keys / endpoints (zero hardcoded secrets)
    OPENAIP_API_KEY: existing.OPENAIP_API_KEY || readOpt("openaipKey", "skywatch_openaip_key", ""),
    AIRFRAMES_API_KEY: existing.AIRFRAMES_API_KEY || readOpt("airframesKey", "skywatch_airframes_key", ""),
    DEFAULT_RELAY_URL: existing.DEFAULT_RELAY_URL || readOpt("relay", "skywatch_relay_url", "https://skywatch-relay.fief08stop.workers.dev"),
    READSB_URL: existing.READSB_URL || readOpt("readsb", "skywatch_readsb_url", ""),
    VOICE_FEED_URL: existing.VOICE_FEED_URL || readOpt("voiceFeed", "skywatch_voice_feed_url", ""),

    setOption(lsKey, configKey, value) {
      const clean = String(value || "").trim();
      window.SKYWATCH_CONFIG[configKey] = clean;
      if (clean) localStorage.setItem(lsKey, clean);
      else localStorage.removeItem(lsKey);
    },
  };

  // Shared lightweight sliding-window rate limiter
  window.SKYWATCH_RATE_LIMIT = {
    buckets: new Map(),
    allow(bucket, maxPerMin) {
      const now = Date.now();
      const cutoff = now - 60000;
      const arr = (this.buckets.get(bucket) || []).filter(t => t > cutoff);
      if (arr.length >= maxPerMin) {
        this.buckets.set(bucket, arr);
        return false;
      }
      arr.push(now);
      this.buckets.set(bucket, arr);
      return true;
    },
  };
})();
