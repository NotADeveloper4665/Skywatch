/**
 * SkyWatch Radar — GitHub Pages Static Web Port
 * Zero API keys, zero ads, zero tracking. Uses public ADS-B, RainViewer,
 * Planespotters, and AviationWeather endpoints directly from the browser.
 */
(function () {
  const DEFAULT_CENTER = { lat: 38.5816, lon: -121.4944 }; // Sacramento metro (generic default)
  const HANGAR_KEY = "skywatch_hangar_v1";
  const TRANSITION_SEC = 10.0;

  const state = {
    center: { ...DEFAULT_CENTER },
    userPos: null,
    radiusNm: 100,
    feed: "auto",
    filter: "all",
    search: "",
    sort: "dist",
    showLabels: false,
    showRings: true,
    showWeather: false,
    baseLayer: "dark",
    followHex: null,
    selectedHex: null,
    aircraft: new Map(), // hex -> enriched record with smooth interpolation
    trails: new Map(),   // hex -> [[lat,lon], ...]
    photoCache: new Map(),
    routeCache: new Map(),
    hangar: loadHangar(),
    lastSource: "Connecting…",
    lastPollMs: 0,
  };

  // --- Aircraft Classifier (exact C17/C17A matching; never classifies C172/C175/C177 as C-17) ---
  const MIL_PREFIX = /^(F15|F16|F18|FA18|F22|F35|B1|B2|B52|C5|C130|KC10|KC46|KC135|E2|E3|E6|E7|P8|MQ9|RQ4|U2|T38|T6|A10|V22|CV22|H60|UH60|HH60|CH47|AH64)/;
  const AIRLINER_TYPES = /^(A20N|A21N|A220|A318|A319|A320|A321|A332|A333|A338|A339|A342|A343|A346|A359|A35K|A388|B712|B733|B734|B735|B737|B738|B739|B37M|B38M|B39M|B744|B748|B752|B753|B763|B764|B772|B773|B77L|B77W|B788|B789|B78X|E170|E175|E190|E195|E75L|CRJ2|CRJ7|CRJ9|MD8|MD11)/;
  const TWIN_PROP_TYPES = /^(C310|C340|C414|C421|BE55|BE58|BE76|BE95|BE9L|BE20|BE30|B350|PA30|PA31|PA34|PA44|DA42|DA62|DHC6|DH8A|DH8B|DH8C|DH8D|AT43|AT45|AT72|AT76|SW4|PC12)/;
  const LIGHT_PROP_TYPES = /^(C150|C152|C162|C170|C172|C175|C177|C180|C182|C185|C206|C208|C210|PA18|PA28|PA32|PA46|SR20|SR22|DA40|DA20|M20|RV|B36T|BE33|BE35|BE36|AA5|P28A|P28R)/;
  const HELI_TYPES = /^(R22|R44|R66|B06|B206|B407|B412|B429|B505|EC30|EC35|EC45|AS50|AS55|AS65|H125|H130|H135|H145|H160|S76|S92|AW09|AW109|AW139|AW169|UH60|HH60|CH47|AH64|MD52|MD60|MD90)/;

  function classifyAircraft(ac) {
    const t = (ac.type || "").toUpperCase().trim();
    const isC17 = t === "C17" || t === "C17A";
    const sqk = String(ac.squawk || "");
    const isEmergency = sqk === "7500" || sqk === "7600" || sqk === "7700";
    const isMil = Boolean(ac.mil) || isC17 || MIL_PREFIX.test(t);
    const isHeli = HELI_TYPES.test(t) || ac.category === "A7";
    const isTwinProp = TWIN_PROP_TYPES.test(t);
    const isLightProp = LIGHT_PROP_TYPES.test(t);
    const isAirliner = AIRLINER_TYPES.test(t);

    let modelKind = "airliner";
    if (isC17) modelKind = "cargo";
    else if (isHeli) modelKind = "heli";
    else if (isTwinProp) modelKind = "twin_prop";
    else if (isLightProp) modelKind = "light_prop";
    else if (isMil) modelKind = "mil";
    else if (!isAirliner && (ac.speedKt || 0) < 165 && (ac.altFt || 0) < 12000) modelKind = "light_prop";

    let group = "other";
    if (isEmergency) group = "emg";
    else if (isMil) group = "mil";
    else if (isHeli) group = "heli";
    else if (isTwinProp || isLightProp || modelKind === "light_prop") group = "ga";
    else if (isAirliner) group = "airliner";

    return { modelKind, group, isMil, isEmergency, isHeli, isAirliner, isGa: isTwinProp || isLightProp };
  }

  function colorForAircraft(ac) {
    if (ac.cls.isEmergency) return "#ef4444";
    if (ac.cls.isMil) return "#f59e0b";
    if (ac.cls.isHeli) return "#fb7185";
    const alt = ac.altFt || 0;
    if (alt < 5000) return "#84cc16";
    if (alt < 20000) return "#38bdf8";
    if (alt < 35000) return "#818cf8";
    return "#e879f9";
  }

  function haversineNm(lat1, lon1, lat2, lon2) {
    const R = 3440.065;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function moveByHeading(lat, lon, hdgDeg, distNm) {
    const R = 3440.065;
    const brng = hdgDeg * Math.PI / 180;
    const phi1 = lat * Math.PI / 180;
    const lam1 = lon * Math.PI / 180;
    const ang = distNm / R;
    const phi2 = Math.asin(Math.sin(phi1) * Math.cos(ang) + Math.cos(phi1) * Math.sin(ang) * Math.cos(brng));
    const lam2 = lam1 + Math.atan2(
      Math.sin(brng) * Math.sin(ang) * Math.cos(phi1),
      Math.cos(ang) - Math.sin(phi1) * Math.sin(phi2)
    );
    return { lat: phi2 * 180 / Math.PI, lon: lam2 * 180 / Math.PI };
  }

  function smoothstep(u) {
    const c = Math.max(0, Math.min(1, u));
    return c * c * (3 - 2 * c);
  }

  // --- Map Setup ---
  const map = L.map("map", {
    center: [state.center.lat, state.center.lon],
    zoom: 9,
    zoomControl: true,
    attributionControl: true,
  });

  const baseLayers = {
    dark: L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 19,
    }),
    osm: L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }),
    sat: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Esri World Imagery",
      maxZoom: 18,
    }),
  };
  baseLayers.dark.addTo(map);

  let weatherLayer = null;
  const ringGroup = L.layerGroup().addTo(map);
  const markerGroup = L.layerGroup().addTo(map);
  const trailLine = L.polyline([], { color: "#38bdf8", weight: 2.5, opacity: 0.78 }).addTo(map);
  let userDot = null;
  const markers = new Map();

  function drawRings() {
    ringGroup.clearLayers();
    if (!state.showRings) return;
    const c = state.userPos || state.center;
    [25, 50, 100].forEach((nm) => {
      L.circle([c.lat, c.lon], {
        radius: nm * 1852,
        color: "#38bdf8",
        weight: 1,
        opacity: 0.28,
        fill: false,
        dashArray: "4 6",
        interactive: false,
      }).addTo(ringGroup);
    });
  }

  function updateUserDot() {
    if (!state.userPos) return;
    if (!userDot) {
      userDot = L.circleMarker([state.userPos.lat, state.userPos.lon], {
        radius: 7,
        fillColor: "#3b82f6",
        fillOpacity: 1,
        color: "#ffffff",
        weight: 2.5,
      }).addTo(map);
    } else {
      userDot.setLatLng([state.userPos.lat, state.userPos.lon]);
    }
  }

  async function toggleWeatherLayer(on) {
    state.showWeather = on;
    if (!on) {
      if (weatherLayer) { map.removeLayer(weatherLayer); weatherLayer = null; }
      return;
    }
    try {
      const res = await fetch("https://api.rainviewer.com/public/weather-maps.json");
      const data = await res.json();
      const latest = data?.radar?.past?.slice(-1)?.[0];
      if (!latest) return;
      const host = data.host || "https://tilecache.rainviewer.com";
      if (weatherLayer) map.removeLayer(weatherLayer);
      weatherLayer = L.tileLayer(`${host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`, {
        opacity: 0.52,
        maxZoom: 12,
        attribution: "RainViewer",
      }).addTo(map);
    } catch (e) {
      console.warn("Weather overlay error:", e);
    }
  }

  // --- SVG Icon Builder ---
  function makeIcon(ac) {
    const col = colorForAircraft(ac);
    const rot = Math.round(ac.hdg || 0);
    const isSel = ac.hex === state.selectedHex;
    const size = isSel ? 30 : 24;
    let path = "M12 2 L13.8 9 L21 13 L21 15 L13.8 13 L13.8 18 L16.2 20 L16.2 21.5 L12 20.4 L7.8 21.5 L7.8 20 L10.2 18 L10.2 13 L3 15 L3 13 L10.2 9 Z";
    if (ac.cls.isHeli) {
      path = "M12 4a2.5 2.5 0 0 1 2.5 2.5V15l1.8 1.4v1.1L12 16.4 7.7 17.5v-1.1L9.5 15V6.5A2.5 2.5 0 0 1 12 4Zm-8 6h16v1.5H4V10Z";
    } else if (ac.cls.isGa) {
      path = "M12 3 L13.2 9 L21 10.5 L21 12.2 L13.2 11.4 L13.2 17.5 L16 19.2 L16 20.4 L12 19.6 L8 20.4 L8 19.2 L10.8 17.5 L10.8 11.4 L3 12.2 L3 10.5 L10.8 9 Z";
    }
    const labelHtml = state.showLabels ? `<span class="ac-label">${ac.callsign || ac.reg || ac.hex.toUpperCase()}</span>` : "";
    const stroke = isSel ? "#ffffff" : "#070d18";
    return L.divIcon({
      className: "ac-marker",
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      html: `<div style="position:relative;width:${size}px;height:${size}px;">
        <svg viewBox="0 0 24 24" width="${size}" height="${size}" style="transform:rotate(${rot}deg);filter:drop-shadow(0 1px 2px rgba(0,0,0,0.85));">
          <path d="${path}" fill="${col}" stroke="${stroke}" stroke-width="0.9"/>
        </svg>${labelHtml}
      </div>`,
    });
  }

  // --- Data Normalization & Fetching ---
  function normalizeReadsb(list, sourceName) {
    const out = [];
    for (const r of list || []) {
      if (typeof r.lat !== "number" || typeof r.lon !== "number") continue;
      const altRaw = r.alt_baro === "ground" ? 0 : Number(r.alt_baro ?? r.alt_geom ?? 0);
      out.push({
        hex: String(r.hex || "").toLowerCase(),
        callsign: String(r.flight || "").trim(),
        reg: String(r.r || "").trim(),
        type: String(r.t || "").trim(),
        desc: String(r.desc || "").trim(),
        lat: r.lat,
        lon: r.lon,
        altFt: Number.isFinite(altRaw) ? altRaw : 0,
        speedKt: Number(r.gs || 0),
        hdg: Number(r.track ?? r.mag_heading ?? 0),
        vrFpm: Number(r.baro_rate ?? r.geom_rate ?? 0),
        squawk: String(r.squawk || ""),
        category: String(r.category || ""),
        mil: Boolean(r.dbFlags && (r.dbFlags & 1)),
        source: sourceName,
      });
    }
    return out;
  }

  function normalizeOpenSky(states) {
    const out = [];
    for (const s of states || []) {
      if (s[6] == null || s[5] == null) continue;
      out.push({
        hex: String(s[0] || "").toLowerCase(),
        callsign: String(s[1] || "").trim(),
        reg: "",
        type: "",
        desc: s[2] || "",
        lat: s[6],
        lon: s[5],
        altFt: Math.round((s[7] || s[13] || 0) * 3.28084),
        speedKt: Math.round((s[9] || 0) * 1.94384),
        hdg: Number(s[10] || 0),
        vrFpm: Math.round((s[11] || 0) * 196.85),
        squawk: String(s[14] || ""),
        category: "",
        mil: false,
        source: "OpenSky",
      });
    }
    return out;
  }

  function buildDemoAircraft() {
    const c = state.userPos || state.center;
    const t = Date.now() / 1000;
    const defs = [
      { hex: "a6731f", callsign: "N5182E", reg: "N5182E", type: "C172", altFt: 2450, speedKt: 102, hdg: 173, vrFpm: -120, offLat: 0.14, offLon: -0.10 },
      { hex: "a34b2c", callsign: "N310RR", reg: "N310RR", type: "C310", altFt: 4200, speedKt: 168, hdg: 271, vrFpm: 520, offLat: 0.05, offLon: 0.18 },
      { hex: "a59c01", callsign: "SWA2121", reg: "N460WN", type: "B738", altFt: 28500, speedKt: 448, hdg: 96, vrFpm: 0, offLat: -0.22, offLon: -0.35 },
      { hex: "a88d44", callsign: "UAL412", reg: "N24518", type: "A320", altFt: 35000, speedKt: 462, hdg: 215, vrFpm: -400, offLat: 0.36, offLon: 0.28 },
      { hex: "ae0123", callsign: "REACH401", reg: "07-7176", type: "C17", altFt: 24000, speedKt: 410, hdg: 305, vrFpm: 0, mil: true, offLat: -0.30, offLon: 0.42 },
      { hex: "ae1455", callsign: "VIPER11", reg: "89-2041", type: "F16", altFt: 18500, speedKt: 515, hdg: 42, vrFpm: 1600, mil: true, offLat: 0.28, offLon: -0.28 },
      { hex: "a12399", callsign: "REACHMED", reg: "N911EC", type: "EC45", altFt: 1200, speedKt: 118, hdg: 128, vrFpm: 0, offLat: -0.06, offLon: 0.09 },
    ];
    return defs.map((d, i) => {
      const moved = moveByHeading(c.lat + d.offLat, c.lon + d.offLon, d.hdg, ((t * (d.speedKt / 3600)) % 25));
      return {
        ...d,
        lat: moved.lat,
        lon: moved.lon,
        squawk: i === 5 ? "4000" : "1200",
        category: d.type === "EC45" ? "A7" : "A3",
        source: "Demo Sim",
      };
    });
  }

  async function fetchFeed(mode) {
    const c = state.userPos || state.center;
    const lat = c.lat.toFixed(4);
    const lon = c.lon.toFixed(4);
    const dist = Math.min(250, state.radiusNm);

    if (mode === "demo") return { list: buildDemoAircraft(), source: "Demo Mode (offline)" };

    const attempts = {
      adsblol: () => fetch(`https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${dist}`).then(r => r.json()).then(d => ({ list: normalizeReadsb(d.ac, "adsb.lol"), source: "adsb.lol" })),
      adsbfi: () => fetch(`https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${dist}`).then(r => r.json()).then(d => ({ list: normalizeReadsb(d.aircraft || d.ac, "adsb.fi"), source: "adsb.fi" })),
      mil: () => fetch("https://api.adsb.lol/v2/mil").then(r => r.json()).then(d => ({ list: normalizeReadsb(d.ac, "adsb.lol MIL"), source: "adsb.lol MIL" })),
      ladd: () => fetch("https://api.adsb.lol/v2/ladd").then(r => r.json()).then(d => ({ list: normalizeReadsb(d.ac, "adsb.lol LADD"), source: "adsb.lol LADD" })),
      pia: () => fetch("https://api.adsb.lol/v2/pia").then(r => r.json()).then(d => ({ list: normalizeReadsb(d.ac, "adsb.lol PIA"), source: "adsb.lol PIA" })),
      opensky: () => {
        const deg = dist / 60;
        const url = `https://opensky-network.org/api/states/all?lamin=${(c.lat - deg).toFixed(4)}&lomin=${(c.lon - deg).toFixed(4)}&lamax=${(c.lat + deg).toFixed(4)}&lomax=${(c.lon + deg).toFixed(4)}`;
        return fetch(url).then(r => r.json()).then(d => ({ list: normalizeOpenSky(d.states), source: "OpenSky" }));
      },
    };

    const order = mode === "auto" ? ["adsblol", "adsbfi", "opensky"] : [mode];
    for (const k of order) {
      try {
        const res = await attempts[k]();
        if (res.list && res.list.length >= 0) return res;
      } catch (e) {
        console.warn(`Feed ${k} failed (likely CORS/offline):`, e.message);
      }
    }
    return { list: buildDemoAircraft(), source: "Demo Fallback (CORS/offline)" };
  }

  // --- Ingestion with 10-second smoothstep transition ---
  function ingestAircraft(list, source) {
    const now = performance.now();
    const seen = new Set();
    const c = state.userPos || state.center;

    for (const raw of list) {
      if (!raw.hex) continue;
      seen.add(raw.hex);
      const cls = classifyAircraft(raw);
      const distNm = haversineNm(c.lat, c.lon, raw.lat, raw.lon);
      const existing = state.aircraft.get(raw.hex);

      if (!existing) {
        state.aircraft.set(raw.hex, {
          ...raw,
          cls,
          distNm,
          drawLat: raw.lat,
          drawLon: raw.lon,
          fixLat: raw.lat,
          fixLon: raw.lon,
          fixMs: now,
          startOffLat: 0,
          startOffLon: 0,
          transStartMs: now,
        });
      } else {
        const offLat = existing.drawLat - raw.lat;
        const offLon = existing.drawLon - raw.lon;
        const jumpNm = haversineNm(existing.drawLat, existing.drawLon, raw.lat, raw.lon);
        const snap = jumpNm > 10;
        Object.assign(existing, raw, {
          cls,
          distNm,
          fixLat: raw.lat,
          fixLon: raw.lon,
          fixMs: now,
          startOffLat: snap ? 0 : offLat,
          startOffLon: snap ? 0 : offLon,
          transStartMs: now,
          drawLat: snap ? raw.lat : existing.drawLat,
          drawLon: snap ? raw.lon : existing.drawLon,
        });
      }

      // Append trail history
      let tr = state.trails.get(raw.hex);
      if (!tr) { tr = []; state.trails.set(raw.hex, tr); }
      const last = tr[tr.length - 1];
      if (!last || haversineNm(last[0], last[1], raw.lat, raw.lon) > 0.08) {
        tr.push([raw.lat, raw.lon]);
        if (tr.length > 60) tr.shift();
      }
    }

    for (const hex of Array.from(state.aircraft.keys())) {
      if (!seen.has(hex)) {
        state.aircraft.delete(hex);
        const m = markers.get(hex);
        if (m) { markerGroup.removeLayer(m); markers.delete(hex); }
      }
    }

    state.lastSource = source;
    state.lastPollMs = Date.now();
    renderAll();
  }

  function passesFilter(ac) {
    if (state.filter !== "all" && ac.cls.group !== state.filter) return false;
    if (state.search) {
      const q = state.search.toLowerCase();
      const hay = `${ac.callsign} ${ac.reg} ${ac.hex} ${ac.type} ${ac.desc}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderMapMarkers() {
    let visible = 0;
    for (const ac of state.aircraft.values()) {
      const show = passesFilter(ac);
      let m = markers.get(ac.hex);
      if (!show) {
        if (m) { markerGroup.removeLayer(m); markers.delete(ac.hex); }
        continue;
      }
      visible++;
      if (!m) {
        m = L.marker([ac.drawLat, ac.drawLon], { icon: makeIcon(ac) }).addTo(markerGroup);
        m.on("click", () => selectAircraft(ac.hex));
        markers.set(ac.hex, m);
      } else {
        m.setLatLng([ac.drawLat, ac.drawLon]);
        m.setIcon(makeIcon(ac));
      }
    }
    document.getElementById("countPill").textContent = `${visible} ac`;
    document.getElementById("statusLine").textContent =
      `${state.lastSource} • updated ${new Date(state.lastPollMs).toLocaleTimeString()}`;

    if (state.selectedHex) {
      const sel = state.aircraft.get(state.selectedHex);
      if (sel) {
        trailLine.setLatLngs(state.trails.get(sel.hex) || []);
        updateDetailStats(sel);
        if (state.followHex === sel.hex) {
          map.panTo([sel.drawLat, sel.drawLon], { animate: false });
        }
      }
    } else {
      trailLine.setLatLngs([]);
    }
  }

  function tickInterpolation() {
    const now = performance.now();
    for (const ac of state.aircraft.values()) {
      const ageSec = Math.min(20, (now - ac.fixMs) / 1000);
      const distNm = (ac.speedKt || 0) * (ageSec / 3600);
      const dr = moveByHeading(ac.fixLat, ac.fixLon, ac.hdg || 0, distNm);
      const u = (now - ac.transStartMs) / (TRANSITION_SEC * 1000);
      const rem = 1 - smoothstep(u);
      ac.drawLat = dr.lat + ac.startOffLat * rem;
      ac.drawLon = dr.lon + ac.startOffLon * rem;
      const m = markers.get(ac.hex);
      if (m) m.setLatLng([ac.drawLat, ac.drawLon]);
    }
    if (state.followHex) {
      const f = state.aircraft.get(state.followHex);
      if (f) map.panTo([f.drawLat, f.drawLon], { animate: false });
    }
  }

  function renderTable() {
    const tbody = document.getElementById("acTableBody");
    const items = Array.from(state.aircraft.values()).filter(passesFilter);
    items.sort((a, b) => {
      if (state.sort === "alt") return (b.altFt || 0) - (a.altFt || 0);
      if (state.sort === "spd") return (b.speedKt || 0) - (a.speedKt || 0);
      if (state.sort === "call") return (a.callsign || a.hex).localeCompare(b.callsign || b.hex);
      return (a.distNm || 0) - (b.distNm || 0);
    });
    tbody.innerHTML = items.map(ac => `
      <tr data-hex="${ac.hex}">
        <td class="mono"><strong>${ac.callsign || ac.hex.toUpperCase()}</strong></td>
        <td class="mono">${ac.type || "—"}</td>
        <td class="mono">${ac.reg || "—"}</td>
        <td class="mono">${Math.round(ac.altFt || 0).toLocaleString()}</td>
        <td class="mono">${Math.round(ac.speedKt || 0)}</td>
        <td class="mono">${Math.round(ac.hdg || 0)}°</td>
        <td class="mono">${(ac.distNm || 0).toFixed(1)}</td>
        <td class="mono">${ac.squawk || "—"}</td>
      </tr>
    `).join("");
    tbody.querySelectorAll("tr").forEach(tr => {
      tr.addEventListener("click", () => {
        switchTab("radar");
        const hex = tr.getAttribute("data-hex");
        selectAircraft(hex);
        const ac = state.aircraft.get(hex);
        if (ac) map.setView([ac.drawLat, ac.drawLon], Math.max(map.getZoom(), 10));
      });
    });
  }

  function renderAll() {
    renderMapMarkers();
    renderTable();
  }

  // --- Detail Card, Photos, Routes ---
  function updateDetailStats(ac) {
    document.getElementById("detCallsign").textContent = ac.callsign || ac.hex.toUpperCase();
    document.getElementById("detMeta").textContent =
      [ac.type || "Unknown", ac.reg || ac.hex.toUpperCase(), ac.source].filter(Boolean).join(" • ");
    document.getElementById("detAlt").textContent = `${Math.round(ac.altFt || 0).toLocaleString()} ft`;
    document.getElementById("detSpd").textContent = `${Math.round(ac.speedKt || 0)} kt`;
    document.getElementById("detHdg").textContent = `${Math.round(ac.hdg || 0)}°`;
    document.getElementById("detVs").textContent = `${ac.vrFpm >= 0 ? "+" : ""}${Math.round(ac.vrFpm || 0)} fpm`;
    document.getElementById("detSqk").textContent = ac.squawk || "—";
    document.getElementById("detDist").textContent = `${(ac.distNm || 0).toFixed(1)} nm`;
  }

  async function selectAircraft(hex) {
    state.selectedHex = hex;
    const ac = state.aircraft.get(hex);
    if (!ac) return;
    document.getElementById("detailCard").classList.remove("hidden");
    updateDetailStats(ac);
    renderMapMarkers();
    fetchPhoto(ac);
    fetchRoute(ac);
  }

  async function fetchPhoto(ac) {
    const img = document.getElementById("detPhoto");
    const fb = document.getElementById("detPhotoFallback");
    const cached = state.photoCache.get(ac.hex);
    if (cached !== undefined) {
      if (cached) { img.src = cached; img.classList.remove("hidden"); fb.classList.add("hidden"); }
      else { img.classList.add("hidden"); fb.classList.remove("hidden"); fb.textContent = "No photo available"; }
      return;
    }
    img.classList.add("hidden");
    fb.classList.remove("hidden");
    fb.textContent = "Loading photo…";
    try {
      const r = await fetch(`https://api.planespotters.net/pub/photos/hex/${ac.hex}`);
      const d = await r.json();
      const url = d?.photos?.[0]?.thumbnail_large?.src || d?.photos?.[0]?.thumbnail?.src || null;
      state.photoCache.set(ac.hex, url);
      if (state.selectedHex === ac.hex) fetchPhoto(ac);
    } catch {
      state.photoCache.set(ac.hex, null);
      if (state.selectedHex === ac.hex) {
        fb.textContent = "No photo available";
      }
    }
  }

  async function fetchRoute(ac) {
    const el = document.getElementById("detRoute");
    if (!ac.callsign) { el.textContent = ""; return; }
    if (state.routeCache.has(ac.callsign)) {
      el.textContent = state.routeCache.get(ac.callsign);
      return;
    }
    el.textContent = "";
    try {
      const r = await fetch(`https://hexdb.io/api/v1/route/icao/${encodeURIComponent(ac.callsign)}`);
      if (!r.ok) return;
      const d = await r.json();
      const routeText = d?.route ? `Route: ${d.route}` : "";
      state.routeCache.set(ac.callsign, routeText);
      if (state.selectedHex === ac.hex) el.textContent = routeText;
    } catch { /* silent */ }
  }

  // --- Hangar (localStorage) ---
  function loadHangar() {
    try { return JSON.parse(localStorage.getItem(HANGAR_KEY) || "[]"); }
    catch { return []; }
  }
  function saveHangar() {
    localStorage.setItem(HANGAR_KEY, JSON.stringify(state.hangar));
  }
  function renderHangar() {
    const el = document.getElementById("hangarList");
    if (!state.hangar.length) {
      el.innerHTML = `<div class="hangar-item"><div class="hangar-item-meta">No aircraft saved yet. Tap any aircraft on the Radar tab and hit <strong>Save to Hangar</strong>.</div></div>`;
      return;
    }
    el.innerHTML = state.hangar.map((h, i) => `
      <div class="hangar-item">
        <div class="hangar-item-head">
          <strong class="mono">${h.callsign || h.hex.toUpperCase()}</strong>
          <button class="icon-btn small" data-rm="${i}" title="Remove">✕</button>
        </div>
        <div class="hangar-item-meta">
          Type: ${h.type || "—"} • Reg: ${h.reg || "—"}<br/>
          Alt: ${Math.round(h.altFt || 0).toLocaleString()} ft • Spd: ${Math.round(h.speedKt || 0)} kt<br/>
          Saved: ${new Date(h.savedAt).toLocaleString()}
        </div>
      </div>
    `).join("");
    el.querySelectorAll("[data-rm]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.hangar.splice(Number(btn.getAttribute("data-rm")), 1);
        saveHangar();
        renderHangar();
      });
    });
  }

  // --- Polling Loop ---
  let pollTimer = 0;
  async function refresh() {
    const res = await fetchFeed(state.feed);
    ingestAircraft(res.list, res.source);
  }
  function startPolling() {
    clearInterval(pollTimer);
    refresh();
    pollTimer = setInterval(refresh, 5000);
  }

  // --- Tab & UI Wiring ---
  function switchTab(name) {
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
    document.getElementById("viewRadar").classList.toggle("active", name === "radar");
    document.getElementById("viewList").classList.toggle("active", name === "list");
    document.getElementById("viewHangar").classList.toggle("active", name === "hangar");
    document.getElementById("viewWeather").classList.toggle("active", name === "weather");
    if (name === "radar") setTimeout(() => map.invalidateSize(), 60);
    if (name === "hangar") renderHangar();
  }

  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.tab)));

  document.querySelectorAll(".chip").forEach(ch => ch.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
    ch.classList.add("active");
    state.filter = ch.dataset.filter;
    renderAll();
  }));

  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    renderAll();
  });
  document.getElementById("feedSelect").addEventListener("change", (e) => {
    state.feed = e.target.value;
    refresh();
  });
  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderTable();
  });
  document.getElementById("btnRefresh").addEventListener("click", refresh);
  document.getElementById("btnLayers").addEventListener("click", () => {
    document.getElementById("layerMenu").classList.toggle("hidden");
  });
  document.getElementById("btnLocate").addEventListener("click", () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.userPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        state.center = { ...state.userPos };
        map.setView([state.userPos.lat, state.userPos.lon], 10);
        updateUserDot();
        drawRings();
        refresh();
      },
      (err) => alert("Location unavailable: " + err.message),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  document.querySelectorAll("[data-layer]").forEach(btn => btn.addEventListener("click", () => {
    const k = btn.dataset.layer;
    Object.values(baseLayers).forEach(l => map.removeLayer(l));
    baseLayers[k].addTo(map);
    state.baseLayer = k;
    document.querySelectorAll("[data-layer]").forEach(b => b.classList.toggle("active", b.dataset.layer === k));
  }));

  document.getElementById("toggleWeather").addEventListener("change", (e) => toggleWeatherLayer(e.target.checked));
  document.getElementById("toggleRings").addEventListener("change", (e) => { state.showRings = e.target.checked; drawRings(); });
  document.getElementById("toggleLabels").addEventListener("change", (e) => { state.showLabels = e.target.checked; renderMapMarkers(); });
  document.getElementById("radiusSlider").addEventListener("input", (e) => {
    state.radiusNm = Number(e.target.value);
    document.getElementById("radiusLabel").textContent = `${state.radiusNm} nm`;
  });
  document.getElementById("radiusSlider").addEventListener("change", refresh);

  document.getElementById("btnCloseDetail").addEventListener("click", () => {
    state.selectedHex = null;
    state.followHex = null;
    document.getElementById("detailCard").classList.add("hidden");
    renderMapMarkers();
  });
  document.getElementById("btnFollow").addEventListener("click", () => {
    if (!state.selectedHex) return;
    state.followHex = state.followHex === state.selectedHex ? null : state.selectedHex;
    document.getElementById("btnFollow").classList.toggle("primary", Boolean(state.followHex));
  });
  document.getElementById("btnSaveHangar").addEventListener("click", () => {
    const ac = state.aircraft.get(state.selectedHex);
    if (!ac) return;
    state.hangar.unshift({
      hex: ac.hex, callsign: ac.callsign, reg: ac.reg, type: ac.type,
      altFt: ac.altFt, speedKt: ac.speedKt, savedAt: Date.now(),
    });
    saveHangar();
    const btn = document.getElementById("btnSaveHangar");
    btn.textContent = "Saved ✓";
    setTimeout(() => (btn.textContent = "Save to Hangar"), 1200);
  });

  // 3D Viewer Modal
  document.getElementById("btn3D").addEventListener("click", () => {
    const ac = state.aircraft.get(state.selectedHex);
    if (!ac) return;
    document.getElementById("m3dTitle").textContent = ac.callsign || ac.hex.toUpperCase();
    document.getElementById("m3dSubtitle").textContent = `${ac.type || "Aircraft"} • ${ac.cls.modelKind}`;
    document.getElementById("m3dTelemetry").textContent =
      `ALT ${Math.round(ac.altFt || 0).toLocaleString()} ft • SPD ${Math.round(ac.speedKt || 0)} kt • HDG ${Math.round(ac.hdg || 0)}° • Drag to orbit, scroll to zoom`;
    document.getElementById("modal3d").classList.remove("hidden");
    window.SkyWatchViewer3D.open(document.getElementById("canvas3d"), ac.cls.modelKind, ac.speedKt, ac.altFt);
  });
  document.getElementById("btnClose3d").addEventListener("click", () => {
    window.SkyWatchViewer3D.close();
    document.getElementById("modal3d").classList.add("hidden");
  });
  document.getElementById("m3dCamOrbit").addEventListener("click", () => {
    window.SkyWatchViewer3D.setMode("orbit");
    document.getElementById("m3dCamOrbit").classList.add("active");
    document.getElementById("m3dCamChase").classList.remove("active");
  });
  document.getElementById("m3dCamChase").addEventListener("click", () => {
    window.SkyWatchViewer3D.setMode("chase");
    document.getElementById("m3dCamChase").classList.add("active");
    document.getElementById("m3dCamOrbit").classList.remove("active");
  });

  // Hangar JSON export/import
  document.getElementById("btnExportHangar").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state.hangar, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "skywatch-hangar.json";
    a.click();
  });
  document.getElementById("importHangarFile").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (Array.isArray(parsed)) {
        state.hangar = parsed;
        saveHangar();
        renderHangar();
      }
    } catch { alert("Invalid JSON file."); }
  });

  // Weather METAR
  document.getElementById("metarForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const icao = document.getElementById("metarIcao").value.trim().toUpperCase();
    const out = document.getElementById("metarResult");
    if (icao.length < 3) return;
    out.textContent = `Fetching METAR for ${icao}…`;
    try {
      const r = await fetch(`https://aviationweather.gov/api/data/metar?ids=${icao}&format=json`);
      const d = await r.json();
      const m = d?.[0];
      if (!m) { out.textContent = `No METAR found for ${icao}.`; return; }
      out.textContent =
        `${m.icaoId} — ${m.name || ""}\n` +
        `RAW: ${m.rawOb}\n\n` +
        `Temp: ${m.temp ?? "—"}°C  |  Dew: ${m.dewp ?? "—"}°C\n` +
        `Wind: ${m.wdir ?? "—"}° @ ${m.wspd ?? "—"} kt\n` +
        `Vis:  ${m.visib ?? "—"} SM  |  Alt: ${m.altim ?? "—"} hPa\n` +
        `Flight Cat: ${m.fltCat || "—"}`;
    } catch {
      out.textContent = `Could not reach aviationweather.gov (CORS or offline).`;
    }
  });

  // Boot
  drawRings();
  renderHangar();
  startPolling();
  setInterval(tickInterpolation, 120);
})();
