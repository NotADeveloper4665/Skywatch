/**
 * SkyWatch Radar — Web & Desktop AppImage Core
 * Zero API keys, zero ads, zero adsb.lol.
 * Direct native-CORS live feed: AvioADSB + optional local readsb (zero proxy required).
 */
(function () {
  const DEFAULT_CENTER = { lat: 38.5816, lon: -121.4944 };
  const TRANSITION_SEC = 10.0;
  const PROXY_KEY = "skywatch_cors_proxy_v1";
  const urlProxy = new URLSearchParams(window.location.search).get("proxy") || "";
  if (urlProxy) localStorage.setItem(PROXY_KEY, urlProxy);

  const state = {
    hasLiveData: false,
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
    showTowers: true,
    showAirspace: false,
    showCpa: localStorage.getItem("skywatch_cpa_alerts") !== "0",
    showTcas: localStorage.getItem("skywatch_tcas_vectors") !== "0",
    atcScopeMode: false,
    showApproachCones: false,
    showRareCircles: true,
    showHazards: false,
    showOpenAip: false,
    wxOpacity: 0.55,
    darkContacts: [],
    matchedVoice: [],
    baseLayer: "dark",
    infoCache: new Map(),
    cpaConflicts: [],
    watchlist: JSON.parse(localStorage.getItem("skywatch_watchlist") || "[]"),
    emgHex: null,
    followHex: null,
    selectedHex: null,
    aircraft: new Map(),
    trails: new Map(),
    photoCache: new Map(),
    routeCache: new Map(),
    lastSource: "Connecting…",
    lastPollMs: 0,
    // 4-dot geofence alert zones
    drawMode: false,
    draftDots: [],
    alertZones: [], // [{ id, points: [[lat,lon],...], poly }]
    alertHits: new Set(), // hexes currently inside any zone
    alertLog: [], // [{ hex, callsign, type, altFt, time }]
  };

  // --- Exact Aircraft Classifier (never matches C172/C175/C177 as C-17) ---
  const WIDEBODY = /^(A332|A333|A338|A339|A342|A343|A346|A359|A35K|A388|B744|B748|B763|B764|B772|B773|B77L|B77W|B788|B789|B78X|MD11)/;
  const NARROWBODY = /^(A20N|A21N|A220|A318|A319|A320|A321|B712|B733|B734|B735|B737|B738|B739|B37M|B38M|B39M|B752|B753|E170|E175|E190|E195|E75L|CRJ2|CRJ7|CRJ9|MD8)/;
  const BIZJET = /^(C25A|C25B|C25C|C510|C525|C550|C560|C56X|C650|C680|C68A|C700|C750|CL30|CL35|CL60|E50P|E55P|E35L|FA50|FA7X|FA8X|F900|G280|GL5T|GL7T|GLEX|GLF4|GLF5|GLF6|GA5C|GA6C|LJ35|LJ45|LJ60|PC24)/;
  const MIL_FIGHTER = /^(F15|F16|F18|FA18|F22|F35|A10|T38|T6|F5)/;
  const MIL_HEAVY = /^(C5|C130|KC10|KC46|KC135|E2|E3|E6|E7|P8|B1|B2|B52|U2|RQ4|MQ9|V22|CV22)/;
  const TWIN_PROP = /^(C310|C340|C414|C421|BE55|BE58|BE76|BE95|BE9L|BE20|BE30|B350|PA30|PA31|PA34|PA44|DA42|DA62|DHC6|DH8A|DH8B|DH8C|DH8D|AT43|AT45|AT72|AT76|SW4|PC12)/;
  const LIGHT_PROP = /^(C150|C152|C162|C170|C172|C175|C177|C180|C182|C185|C206|C208|C210|PA18|PA28|PA32|PA46|SR20|SR22|DA40|DA20|M20|RV|B36T|BE33|BE35|BE36|AA5|P28A|P28R)/;
  const HELI = /^(R22|R44|R66|B06|B206|B407|B412|B429|B505|EC30|EC35|EC45|AS50|AS55|AS65|H125|H130|H135|H145|H160|S76|S92|AW09|AW109|AW139|AW169|UH60|HH60|CH47|AH64|MD52|MD60|MD90)/;

  const WIKI_MAP = {
    C152: "Cessna_152", C172: "Cessna_172", C182: "Cessna_182_Skylane", C206: "Cessna_206",
    C208: "Cessna_208_Caravan", C310: "Cessna_310", C340: "Cessna_340", C414: "Cessna_414",
    PA28: "Piper_PA-28_Cherokee", SR22: "Cirrus_SR22", PC12: "Pilatus_PC-12",
    B737: "Boeing_737", B738: "Boeing_737_Next_Generation", B739: "Boeing_737_Next_Generation",
    B38M: "Boeing_737_MAX", B744: "Boeing_747-400", B748: "Boeing_747-8", B752: "Boeing_757",
    B763: "Boeing_767", B772: "Boeing_777", B77W: "Boeing_777", B788: "Boeing_787_Dreamliner",
    B789: "Boeing_787_Dreamliner", A319: "Airbus_A319", A320: "Airbus_A320_family",
    A321: "Airbus_A321", A20N: "Airbus_A320neo_family", A21N: "Airbus_A320neo_family",
    A220: "Airbus_A220", A333: "Airbus_A330", A359: "Airbus_A350", A388: "Airbus_A380",
    E175: "Embraer_E-Jet_family", E75L: "Embraer_E-Jet_family", CRJ7: "Bombardier_CRJ700_series",
    C17: "Boeing_C-17_Globemaster_III", C17A: "Boeing_C-17_Globemaster_III",
    C130: "Lockheed_C-130_Hercules", C5: "Lockheed_C-5_Galaxy", KC135: "Boeing_KC-135_Stratotanker",
    F16: "General_Dynamics_F-16_Fighting_Falcon", F15: "McDonnell_Douglas_F-15_Eagle",
    F18: "McDonnell_Douglas_F/A-18_Hornet", FA18: "Boeing_F/A-18E/F_Super_Hornet",
    F22: "Lockheed_Martin_F-22_Raptor", F35: "Lockheed_Martin_F-35_Lightning_II",
    U2: "Lockheed_U-2", T38: "Northrop_T-38_Talon", A10: "Fairchild_Republic_A-10_Thunderbolt_II",
    R44: "Robinson_R44", R22: "Robinson_R22", H125: "Eurocopter_AS350_%C3%89cureuil",
    EC45: "Eurocopter_EC145", UH60: "Sikorsky_UH-60_Black_Hawk", CH47: "Boeing_CH-47_Chinook",
  };

  function wikiForType(typeCode) {
    const t = String(typeCode || "").toUpperCase().trim();
    if (!t) return null;
    if (WIKI_MAP[t]) return { url: `https://en.wikipedia.org/wiki/${WIKI_MAP[t]}`, label: WIKI_MAP[t].replace(/_/g, " ") };
    return { url: `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(t + " aircraft")}`, label: `${t} aircraft` };
  }

  function classifyAircraft(ac) {
    const t = (ac.type || "").toUpperCase().trim();
    const isC17 = t === "C17" || t === "C17A";
    const sqk = String(ac.squawk || "");
    const isEmergency = sqk === "7500" || sqk === "7600" || sqk === "7700";
    const isFighter = MIL_FIGHTER.test(t);
    const isHeavyMil = isC17 || MIL_HEAVY.test(t);
    const isMil = Boolean(ac.mil) || isFighter || isHeavyMil;
    const isHeli = HELI.test(t) || ac.category === "A7";
    const isTwin = TWIN_PROP.test(t);
    const isLight = LIGHT_PROP.test(t);
    const isWide = WIDEBODY.test(t);
    const isNarrow = NARROWBODY.test(t);
    const isBiz = BIZJET.test(t);
    const isAirliner = isWide || isNarrow;

    let iconKind = "narrowbody";
    if (isHeli) iconKind = "heli";
    else if (isFighter) iconKind = "fighter";
    else if (isHeavyMil) iconKind = "cargo";
    else if (isWide) iconKind = "widebody";
    else if (isBiz) iconKind = "bizjet";
    else if (isTwin) iconKind = "twin_prop";
    else if (isLight) iconKind = "light_prop";
    else if (!isAirliner && (ac.speedKt || 0) < 165 && (ac.altFt || 0) < 12000) iconKind = "light_prop";

    let modelKind = "airliner";
    if (iconKind === "cargo") modelKind = "cargo";
    else if (iconKind === "heli") modelKind = "heli";
    else if (iconKind === "twin_prop") modelKind = "twin_prop";
    else if (iconKind === "light_prop") modelKind = "light_prop";
    else if (iconKind === "fighter" || isMil) modelKind = "mil";

    let group = "other";
    if (isEmergency) group = "emg";
    else if (isMil) group = "mil";
    else if (isHeli) group = "heli";
    else if (isTwin || isLight || iconKind === "light_prop") group = "ga";
    else if (isAirliner || isBiz) group = "airliner";

    return { iconKind, modelKind, group, isMil, isEmergency, isHeli, isAirliner, isGa: isTwin || isLight };
  }

  function colorForAircraft(ac) {
    if (state.alertHits.has(ac.hex) || ac.cls.isEmergency) return "#ef4444";
    if (ac.cls.isMil) return "#f59e0b";
    if (ac.cls.isHeli) return "#fb7185";
    const alt = ac.altFt || 0;
    if (alt < 5000) return "#84cc16";
    if (alt < 20000) return "#38bdf8";
    if (alt < 35000) return "#818cf8";
    return "#e879f9";
  }

  // Distinct crisp SVG silhouettes for every aircraft class
  const ICONS = {
    widebody: "M12 1.5 L13.8 8 L22.5 13.5 L22.5 15.5 L13.8 13 L13.8 18.8 L17.2 21 L17.2 22.6 L12 21.2 L6.8 22.6 L6.8 21 L10.2 18.8 L10.2 13 L1.5 15.5 L1.5 13.5 L10.2 8 Z",
    narrowbody: "M12 2 L13.4 9 L20.8 13.2 L20.8 14.9 L13.4 13 L13.4 18.2 L16 20 L16 21.4 L12 20.3 L8 21.4 L8 20 L10.6 18.2 L10.6 13 L3.2 14.9 L3.2 13.2 L10.6 9 Z",
    bizjet: "M12 2.2 L13.2 9.5 L19.5 14 L19.5 15.4 L13.2 13.6 L13.2 19 L16.2 20.6 L16.2 21.6 L12 20.7 L7.8 21.6 L7.8 20.6 L10.8 19 L10.8 13.6 L4.5 15.4 L4.5 14 L10.8 9.5 Z",
    fighter: "M12 1.2 L13.5 8.5 L19.5 15.5 L19.5 17.5 L13.8 16.5 L13.2 18.8 L15.5 21.2 L12 20.2 L8.5 21.2 L10.8 18.8 L10.2 16.5 L4.5 17.5 L4.5 15.5 L10.5 8.5 Z",
    cargo: "M12 2 L14.2 7.5 L22 10.5 L22 13 L14.2 12 L14.2 18.8 L17.5 19.6 L17.5 21.4 L12 20.6 L6.5 21.4 L6.5 19.6 L9.8 18.8 L9.8 12 L2 13 L2 10.5 L9.8 7.5 Z",
    twin_prop: "M12 2.5 L13.2 9 L16 9 L16 7.5 L17.4 7.5 L17.4 9.5 L21.5 10.5 L21.5 12.2 L13.2 11.4 L13.2 17.8 L16.2 19.4 L16.2 20.8 L12 19.8 L7.8 20.8 L7.8 19.4 L10.8 17.8 L10.8 11.4 L2.5 12.2 L2.5 10.5 L6.6 9.5 L6.6 7.5 L8 7.5 L8 9 L10.8 9 Z",
    light_prop: "M12 3.2 L13.1 8.8 L21 10 L21 11.8 L13.1 11.2 L13.1 17.6 L15.8 19.2 L15.8 20.5 L12 19.7 L8.2 20.5 L8.2 19.2 L10.9 17.6 L10.9 11.2 L3 11.8 L3 10 L10.9 8.8 Z",
    heli: "M12 3.2 C13.9 3.2 15.1 5.2 15.1 8.4 C15.1 10.6 14.1 12.2 13 13 L12.7 19.6 L14.8 20.1 L14.8 21.1 L12.6 20.8 L12.4 22.1 L11.6 22.1 L11.4 20.8 L9.2 21.1 L9.2 20.1 L11.3 19.6 L11 13 C9.9 12.2 8.9 10.6 8.9 8.4 C8.9 5.2 10.1 3.2 12 3.2 Z",
  };

  // --- Built-in Airport Towers with Frequencies + LiveATC Links ---
  const TOWERS = [
    { icao: "KSMF", name: "Sacramento Intl", lat: 38.6954, lon: -121.5908, freq: "TWR 125.70 / GND 121.70" },
    { icao: "KMCC", name: "McClellan Airfield", lat: 38.6676, lon: -121.4006, freq: "TWR 127.00 / CTAF 127.00" },
    { icao: "KMHR", name: "Sacramento Mather", lat: 38.5539, lon: -121.2976, freq: "TWR 120.65 / GND 121.85" },
    { icao: "KSAC", name: "Sacramento Exec", lat: 38.5125, lon: -121.4935, freq: "TWR 119.50 / GND 121.90" },
    { icao: "KLHM", name: "Lincoln Regional", lat: 38.9092, lon: -121.3513, freq: "CTAF 122.70 / AWOS 133.525" },
    { icao: "KBAB", name: "Beale AFB", lat: 39.1361, lon: -121.4366, freq: "TWR 119.40 / APP 124.20" },
    { icao: "KSUU", name: "Travis AFB", lat: 38.2627, lon: -121.9275, freq: "TWR 120.75 / APP 119.90" },
    { icao: "KSFO", name: "San Francisco Intl", lat: 37.6213, lon: -122.3790, freq: "TWR 120.50 / GND 121.80" },
    { icao: "KOAK", name: "Oakland Intl", lat: 37.7126, lon: -122.2197, freq: "TWR 127.20 / GND 121.90" },
    { icao: "KSJC", name: "San Jose Intl", lat: 37.3639, lon: -121.9289, freq: "TWR 124.00 / GND 121.70" },
    { icao: "KRNO", name: "Reno-Tahoe Intl", lat: 39.4991, lon: -119.7681, freq: "TWR 118.70 / GND 121.90" },
    { icao: "KLAX", name: "Los Angeles Intl", lat: 33.9416, lon: -118.4085, freq: "TWR 133.90 / GND 121.65" },
    { icao: "KSEA", name: "Seattle-Tacoma Intl", lat: 47.4502, lon: -122.3088, freq: "TWR 119.90 / GND 121.70" },
    { icao: "KDEN", name: "Denver Intl", lat: 39.8561, lon: -104.6737, freq: "TWR 132.35 / GND 121.85" },
    { icao: "KJFK", name: "John F. Kennedy Intl", lat: 40.6413, lon: -73.7781, freq: "TWR 119.10 / GND 121.90" },
    { icao: "KATL", name: "Atlanta Intl", lat: 33.6407, lon: -84.4277, freq: "TWR 119.10 / GND 121.90" },
    { icao: "KORD", name: "Chicago O'Hare", lat: 41.9742, lon: -87.9073, freq: "TWR 120.75 / GND 121.90" },
  ];

  // --- Geometry helpers ---
  function haversineNm(lat1, lon1, lat2, lon2) {
    const R = 3440.065;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function moveByHeading(lat, lon, hdgDeg, distNm) {
    const R = 3440.065, brng = hdgDeg * Math.PI / 180;
    const phi1 = lat * Math.PI / 180, lam1 = lon * Math.PI / 180, ang = distNm / R;
    const phi2 = Math.asin(Math.sin(phi1) * Math.cos(ang) + Math.cos(phi1) * Math.sin(ang) * Math.cos(brng));
    const lam2 = lam1 + Math.atan2(Math.sin(brng) * Math.sin(ang) * Math.cos(phi1), Math.cos(ang) - Math.sin(phi1) * Math.sin(phi2));
    return { lat: phi2 * 180 / Math.PI, lon: lam2 * 180 / Math.PI };
  }
  function smoothstep(u) { const c = Math.max(0, Math.min(1, u)); return c * c * (3 - 2 * c); }
  function lerpAngleDeg(a, b, t) {
    const diff = ((((b - a) % 360) + 540) % 360) - 180;
    return (a + diff * t + 360) % 360;
  }

  // --- Rare Aircraft 3-Tier Classifier (exact port of Models.kt) ---
  const TIER1_TYPES = new Set([
    "U2","TR1","SR71","B1","B1B","B2","B2A","B52","B21","F22","F35","F117",
    "RQ4","MQ4C","MQ9","MQ1","RQ170","X47","WB57","X15","X37","X59","V280",
    "SU57","J20","AN22","A225","WC135","W135","OC135","O135"
  ]);
  const TIER2_TYPES = new Set([
    "P8","P3","EP3","E3TF","E3CF","E4","E4B","E6","E6B","E8","E2","RC135","R135",
    "VC25","C32","C40","EC130","AC130","MC130","E130","U28","F15","F16","F18","FA18",
    "F14","F4","F5","A10","AV8B","EUFI","RFAL","GRIP","M200","MIG29","SU27","SU35",
    "T38","T45","T6","HAWK","L39","MB39","AT8T","A29","V22","CV22","MV22","UH60","H60",
    "CH47","H47","CH53","H53","AH64","AH1","UH1","MI8","MI24","NH90","MH60","HH60"
  ]);
  const TIER3_TYPES = new Set([
    "C17","C5","C5M","C130","C30J","C2","C27J","A400","AN124","A124","IL76",
    "KC10","KC46","KC35","K35R","K35E","KC130","A388","A380","B744","B748","B742",
    "B743","B74S","B74F","BLCF","A3ST","A337","A345","A346","MD11","DC10","B77W",
    "B77L","B779","A35K"
  ]);
  function classifyRarity(ac) {
    const t = (ac.type || "").trim().toUpperCase();
    const cs = (ac.callsign || "").trim().toUpperCase();
    const op = (ac.desc || "").trim().toUpperCase();
    const isMil = !!ac.cls?.isMil;
    if (TIER1_TYPES.has(t) || /^(MQ|RQ|XQ)/.test(t) || /^X\d/.test(t) ||
        (isMil && /^(REAPER|DARK|DEATH|GHOST|BONE|DRAGON|NASA)/.test(cs))) {
      return { tier: 1, label: "#1 ULTRA RARE", color: "#fbbf24" };
    }
    if (TIER2_TYPES.has(t) || /^(AF1|AF2|EXEC1)/.test(cs) || (isMil && /^(SAM|SPAR)/.test(cs))) {
      return { tier: 2, label: "#2 RARE", color: "#a855f7" };
    }
    if (TIER3_TYPES.has(t) || (isMil && op.includes("MOBILITY"))) {
      return { tier: 3, label: "#3 NOTABLE", color: "#38bdf8" };
    }
    return { tier: 0, label: null, color: null };
  }

  function renderRareCircles() {
    rareGroup.clearLayers();
    if (!state.showRareCircles) return;
    for (const ac of state.aircraft.values()) {
      if (!passesFilter(ac)) continue;
      const r = classifyRarity(ac);
      if (r.tier === 0) continue;
      const radiusM = r.tier === 1 ? 14000 : r.tier === 2 ? 10500 : 8000;
      L.circle([ac.drawLat, ac.drawLon], {
        radius: radiusM,
        color: r.color,
        weight: r.tier === 1 ? 2.4 : 1.7,
        opacity: r.tier === 1 ? 0.92 : 0.72,
        fillColor: r.color,
        fillOpacity: r.tier === 1 ? 0.14 : 0.08,
        dashArray: r.tier === 3 ? "5 5" : null,
        interactive: false,
      }).addTo(rareGroup);
    }
  }
  function pointInPolygon(lat, lon, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      const intersect = ((yi > lon) !== (yj > lon)) && (lat < (xj - xi) * (lon - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // --- Main Radar Map Setup ---
  const map = L.map("map", { center: [state.center.lat, state.center.lon], zoom: 9 });
  const baseLayers = {
    dark: L.layerGroup([
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { attribution: "Tiles &copy; Esri", maxZoom: 16 }),
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, opacity: 0.85 }),
    ]),
    osm: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap", maxZoom: 19 }),
    sat: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { attribution: "Esri World Imagery", maxZoom: 18 }),
  };
  baseLayers.dark.addTo(map);

  let weatherLayer = null;
  let airspaceLayer = null;
  const ringGroup = L.layerGroup().addTo(map);
  const towerGroup = L.layerGroup().addTo(map);
  const coneGroup = L.layerGroup().addTo(map);
  const atcGroup = L.layerGroup().addTo(map);
  const rareGroup = L.layerGroup().addTo(map);
  const zoneGroup = L.layerGroup().addTo(map);
  const draftGroup = L.layerGroup().addTo(map);
  const wxPane = map.createPane("weatherPane");
  wxPane.style.zIndex = 350;
  wxPane.style.pointerEvents = "none";
  const hazardGroup = L.layerGroup().addTo(map);
  const openAipGroup = L.layerGroup().addTo(map);
  const markerGroup = L.layerGroup().addTo(map);
  const trailLine = L.polyline([], { color: "#38bdf8", weight: 2.5, opacity: 0.8 }).addTo(map);
  const predictedLine = L.polyline([], { color: "#fbbf24", weight: 2.2, opacity: 0.88, dashArray: "6 6" }).addTo(map);
  const markers = new Map();

  function getViewCenter() {
    const mc = map.getCenter();
    return { lat: mc.lat, lon: mc.lng };
  }
  function drawRings() {
    ringGroup.clearLayers();
    if (!state.showRings) return;
    if (state.userPos) {
      L.circle([state.userPos.lat, state.userPos.lon], {
        radius: 5 * 1609.344,
        color: "#38bdf8", weight: 2, opacity: 0.78, fillColor: "#38bdf8", fillOpacity: 0.11, dashArray: "6 5", interactive: false,
      }).addTo(ringGroup);
    }
    const vc = getViewCenter();
    [25, 50, Math.min(250, state.radiusNm)].filter((v, i, a) => a.indexOf(v) === i).forEach(nm => L.circle([vc.lat, vc.lon], {
      radius: nm * 1852, color: "#38bdf8", weight: 1, opacity: 0.24, fill: false, dashArray: "4 6", interactive: false,
    }).addTo(ringGroup));
  }

  let loadedAirports = null;
  async function loadAirportDatabase() {
    if (loadedAirports) return;
    try {
      const r = await fetch("./data/airports.json");
      if (!r.ok) return;
      const rows = await r.json();
      if (Array.isArray(rows) && rows.length) {
        loadedAirports = rows.map(a => ({
          icao: a[0], iata: a[1] || "", name: a[2], lat: a[3], lon: a[4], freq: a[5] || "Check AF/D or chart",
        }));
        drawTowers();
      }
    } catch { /* fallback to built-in TOWERS */ }
  }

  function drawTowers() {
    towerGroup.clearLayers();
    if (!state.showTowers) return;
    const src = loadedAirports || TOWERS;
    const b = map.getBounds().pad(0.08);
    // Viewport culling + prefer IATA / towered airports when zoomed way out
    const inView = [];
    for (const tw of src) {
      if (b.contains([tw.lat, tw.lon])) inView.push(tw);
    }
    const maxVisible = map.getZoom() >= 10 ? 90 : map.getZoom() >= 8 ? 55 : 30;
    inView.sort((a, b2) => {
      const scoreA = (a.iata ? 2 : 0) + (a.freq && a.freq.includes("TWR") ? 1 : 0);
      const scoreB = (b2.iata ? 2 : 0) + (b2.freq && b2.freq.includes("TWR") ? 1 : 0);
      return scoreB - scoreA;
    });
    for (const tw of inView.slice(0, maxVisible)) {
      const towerSvg = `<svg class="tower-svg" viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
        <path d="M7.2 18.2 L8.3 10.6 H11.7 L12.8 18.2 Z" fill="currentColor" opacity="0.9"/>
        <path d="M5.2 6.8 H14.8 L13.4 10.3 H6.6 Z" fill="#0f172a" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
        <line x1="8.3" y1="6.8" x2="8.8" y2="10.3" stroke="currentColor" stroke-width="0.85"/>
        <line x1="11.7" y1="6.8" x2="11.2" y2="10.3" stroke="currentColor" stroke-width="0.85"/>
        <rect x="4.5" y="5.2" width="11" height="1.6" rx="0.6" fill="currentColor"/>
        <line x1="10" y1="5.2" x2="10" y2="2.6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
        <circle cx="10" cy="2.1" r="1.15" fill="#fbbf24"/>
        <path d="M3.2 4.1 A3.4 3.4 0 0 0 3.2 8.2" fill="none" stroke="currentColor" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
        <path d="M16.8 4.1 A3.4 3.4 0 0 1 16.8 8.2" fill="none" stroke="currentColor" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
        <line x1="5.6" y1="18.2" x2="14.4" y2="18.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      </svg>`;
      const icon = L.divIcon({
        className: "ac-marker",
        html: `<div class="tower-badge">${towerSvg}<span>${tw.icao}</span></div>`,
      });
      const liveAtcUrl = `https://www.liveatc.net/search/?icao=${tw.icao}`;
      L.marker([tw.lat, tw.lon], { icon }).bindPopup(
        `<strong>${tw.icao} — ${tw.name}</strong><br/>` +
        `<span style="font-family:monospace;font-size:12px;">${tw.freq}</span><br/>` +
        `<a href="${liveAtcUrl}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;font-weight:600;">Listen on LiveATC ↗</a>`
      ).addTo(towerGroup);
    }
  }

  // --- Squawk Code Translator (exact port from Models.kt) ---
  function translateSquawk(sq) {
    const clean = (sq || "").trim();
    if (!clean) return null;
    const mapSq = {
      "7700": ["Emergency", true],
      "7600": ["Radio Failure", true],
      "7500": ["Hijacking", true],
      "7777": ["Military Intercept", true],
      "7400": ["UAS Lost Link", true],
      "1200": ["VFR (US/CA)", false],
      "1201": ["VFR (Glider)", false],
      "1202": ["VFR Glider", false],
      "1255": ["Firefighting", false],
      "1277": ["SAR / Rescue", false],
      "7000": ["VFR (Europe)", false],
      "2000": ["IFR Non-Discrete", false],
      "0000": ["Mode A/C Standby", false],
      "4000": ["Military / Special", false],
      "5000": ["Military Ops", false],
    };
    if (mapSq[clean]) return { code: clean, label: mapSq[clean][0], emergency: mapSq[clean][1] };
    const n = parseInt(clean, 10);
    if (!Number.isNaN(n) && n >= 4400 && n <= 4477) return { code: clean, label: "High-Alt Special", emergency: false };
    return { code: clean, label: "ATC Assigned", emergency: false };
  }

  // --- TCAS-Style CPA Conflict Prediction (exact port of rust_core/src/client.rs) ---
  function computeCpaConflicts() {
    const airborne = [];
    for (const ac of state.aircraft.values()) {
      const altM = (ac.altFt || 0) / 3.28084;
      const spdMps = (ac.speedKt || 0) * 0.514444;
      if (altM > 300 && spdMps > 25 && typeof ac.hdg === "number") {
        airborne.push({ ac, altM, spdMps });
        if (airborne.length >= 250) break;
      }
    }
    const out = [];
    for (let i = 0; i < airborne.length; i++) {
      const A = airborne[i];
      const radA = (A.ac.hdg * Math.PI) / 180;
      const vxA = A.spdMps * Math.sin(radA);
      const vyA = A.spdMps * Math.cos(radA);
      const vzA = (A.ac.vrFpm || 0) * 0.00508;
      for (let j = i + 1; j < airborne.length; j++) {
        const B = airborne[j];
        if (Math.abs(A.altM - B.altM) > 900) continue;
        const dlatM = (B.ac.drawLat - A.ac.drawLat) * 111320;
        const cosLat = Math.max(0.2, Math.abs(Math.cos((A.ac.drawLat * Math.PI) / 180)));
        const dlonM = (B.ac.drawLon - A.ac.drawLon) * 111320 * cosLat;
        if (dlatM * dlatM + dlonM * dlonM > 35000 * 35000) continue;
        const radB = (B.ac.hdg * Math.PI) / 180;
        const vxB = B.spdMps * Math.sin(radB);
        const vyB = B.spdMps * Math.cos(radB);
        const vzB = (B.ac.vrFpm || 0) * 0.00508;
        const rvx = vxB - vxA;
        const rvy = vyB - vyA;
        const rv2 = rvx * rvx + rvy * rvy;
        if (rv2 < 1.0) continue;
        const tCpa = -((dlonM * rvx + dlatM * rvy) / rv2);
        if (tCpa < 0 || tCpa > 120) continue;
        const cx = dlonM + rvx * tCpa;
        const cy = dlatM + rvy * tCpa;
        const minDistNm = Math.hypot(cx, cy) / 1852;
        const cpaAltDiffFt = Math.abs((B.altM + vzB * tCpa) - (A.altM + vzA * tCpa)) * 3.28084;
        if (minDistNm < 3.0 && cpaAltDiffFt < 1000) {
          out.push({
            hexA: A.ac.hex, callA: A.ac.callsign || A.ac.hex.toUpperCase(), latA: A.ac.drawLat, lonA: A.ac.drawLon,
            hexB: B.ac.hex, callB: B.ac.callsign || B.ac.hex.toUpperCase(), latB: B.ac.drawLat, lonB: B.ac.drawLon,
            minSepNm: minDistNm, timeToCpaSec: tCpa, altDiffFt: cpaAltDiffFt,
          });
        }
      }
    }
    return out;
  }

  function drawApproachCones() {
    coneGroup.clearLayers();
    if (!state.showApproachCones) return;
    // 10 NM approach/departure cones along standard major runway axis for visible towers
    const runwayHdg = {
      KSMF: 170, KSFO: 280, KOAK: 300, KSJC: 300, KLAX: 250, KSEA: 160,
      KDEN: 170, KJFK: 310, KATL: 270, KORD: 280, KRNO: 170, KBAB: 150, KSUU: 210,
      KMHR: 220, KSAC: 200, KMCC: 160, KLHM: 150,
    };
    for (const tw of TOWERS) {
      const hdg = runwayHdg[tw.icao] ?? 180;
      [hdg, (hdg + 180) % 360].forEach(dir => {
        const left = moveByHeading(tw.lat, tw.lon, dir - 7, 10);
        const right = moveByHeading(tw.lat, tw.lon, dir + 7, 10);
        L.polygon([[tw.lat, tw.lon], [left.lat, left.lon], [right.lat, right.lon]], {
          color: "#38bdf8", weight: 1, opacity: 0.4, fillColor: "#38bdf8", fillOpacity: 0.08, interactive: false,
        }).addTo(coneGroup);
      });
    }
  }

  function matchesWatchlist(ac) {
    if (!state.watchlist.length) return null;
    const hay = `${ac.callsign || ""} ${ac.reg || ""} ${ac.hex || ""} ${ac.type || ""} ${ac.squawk || ""}`.toUpperCase();
    for (const rule of state.watchlist) {
      if (rule && hay.includes(rule.toUpperCase())) return rule;
    }
    return null;
  }

  function renderAtcOverlay() {
    atcGroup.clearLayers();
    const needCompute = state.showCpa || state.showTcas || state.atcScopeMode;
    state.cpaConflicts = needCompute ? computeCpaConflicts() : [];
    const conflictHexes = new Set();
    if (state.showTcas) {
      for (const c of state.cpaConflicts) {
        conflictHexes.add(c.hexA);
        conflictHexes.add(c.hexB);
        L.polyline([[c.latA, c.lonA], [c.latB, c.lonB]], {
          color: "#ef4444", weight: 2.2, opacity: 0.92, dashArray: "6 4", interactive: false,
        }).addTo(atcGroup);
        const midLat = (c.latA + c.latB) / 2;
        const midLon = (c.lonA + c.lonB) / 2;
        L.marker([midLat, midLon], {
          interactive: false,
          icon: L.divIcon({
            className: "ac-marker",
            html: `<div class="cpa-mid-tag">CPA ${c.minSepNm.toFixed(1)} NM / ${Math.round(c.timeToCpaSec)}s</div>`,
          }),
        }).addTo(atcGroup);
      }
    }

    const cpaPill = document.getElementById("cpaPill");
    if (state.cpaConflicts.length > 0 && state.showCpa) {
      cpaPill.textContent = `⚠ CPA ALERTS: ${state.cpaConflicts.length} pair${state.cpaConflicts.length === 1 ? "" : "s"}`;
      cpaPill.classList.remove("hidden");
    } else {
      cpaPill.classList.add("hidden");
    }

    // 5 NM separation rings for selected aircraft or TCAS conflict pairs
    for (const ac of state.aircraft.values()) {
      const isSel = ac.hex === state.selectedHex;
      const inConflict = conflictHexes.has(ac.hex);
      if ((isSel && state.showTcas) || inConflict) {
        L.circle([ac.drawLat, ac.drawLon], {
          radius: 5 * 1852,
          color: inConflict ? "#ef4444" : "#38bdf8",
          weight: inConflict ? 2.0 : 1.25,
          opacity: inConflict ? 0.85 : 0.45,
          fill: false,
          dashArray: inConflict ? "5 4" : "3 5",
          interactive: false,
        }).addTo(atcGroup);
      }

      // ATC Scope Mode: 2-minute velocity vectors + 2-line phosphor data blocks
      if (state.atcScopeMode && passesFilter(ac)) {
        const speedKt = ac.speedKt || 0;
        if (speedKt >= 20 && typeof ac.hdg === "number") {
          const tip = moveByHeading(ac.drawLat, ac.drawLon, ac.hdg, (speedKt / 60) * 2);
          L.polyline([[ac.drawLat, ac.drawLon], [tip.lat, tip.lon]], {
            color: inConflict ? "#ef4444" : "#22c55e",
            weight: 1.4,
            opacity: 0.72,
            interactive: false,
          }).addTo(atcGroup);
        }
        const fl = Math.round((ac.altFt || 0) / 100).toString().padStart(3, "0");
        const vsSym = (ac.vrFpm || 0) > 250 ? "↑" : (ac.vrFpm || 0) < -250 ? "↓" : "→";
        const sqk = ac.squawk ? ` ${ac.squawk}` : "";
        const line1 = ac.callsign || ac.hex.toUpperCase();
        const line2 = `${fl}${vsSym} ${Math.round(speedKt)}KT${sqk}`;
        L.marker([ac.drawLat, ac.drawLon], {
          interactive: false,
          icon: L.divIcon({
            className: "ac-marker",
            iconSize: [0, 0],
            html: `<div class="atc-block${inConflict ? " conflict" : ""}">${line1}<br/>${line2}</div>`,
          }),
        }).addTo(atcGroup);
      }
    }
  }

  function updateEmergencyBanner() {
    const banner = document.getElementById("emgBanner");
    let hit = null;
    for (const ac of state.aircraft.values()) {
      if (ac.squawk === "7700" || ac.squawk === "7600" || ac.squawk === "7500") { hit = ac; break; }
    }
    if (hit) {
      const tr = translateSquawk(hit.squawk);
      state.emgHex = hit.hex;
      document.getElementById("emgBannerText").textContent =
        `🚨 SQUAWK ${hit.squawk} (${tr ? tr.label : "Emergency"}) • ${hit.callsign || hit.hex.toUpperCase()}`;
      banner.classList.remove("hidden");
    } else {
      state.emgHex = null;
      banner.classList.add("hidden");
    }
  }

  async function toggleAirspace(on) {
    state.showAirspace = on;
    if (!on) { if (airspaceLayer) { map.removeLayer(airspaceLayer); airspaceLayer = null; } return; }
    try {
      const b = map.getBounds();
      const geom = `${b.getWest().toFixed(3)},${b.getSouth().toFixed(3)},${b.getEast().toFixed(3)},${b.getNorth().toFixed(3)}`;
      const url = `https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Class_Airspace/FeatureServer/0/query?where=CLASS+IN+('B','C','D')&geometry=${encodeURIComponent(geom)}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=NAME,CLASS&returnGeometry=true&f=geojson&resultRecordCount=35`;
      const data = await fetchJsonCors(url, 10000);
      if (airspaceLayer) map.removeLayer(airspaceLayer);
      airspaceLayer = L.geoJSON(data, {
        style: (f) => {
          const c = f?.properties?.CLASS;
          const col = c === "B" ? "#3b82f6" : c === "C" ? "#a855f7" : "#38bdf8";
          return { color: col, weight: 1.5, fillColor: col, fillOpacity: 0.08 };
        },
        onEachFeature: (f, layer) => layer.bindPopup(`<strong>Class ${f?.properties?.CLASS || "?"}</strong><br/>${f?.properties?.NAME || ""}`),
      }).addTo(map);
    } catch (e) { console.warn("Airspace error:", e); }
  }

  async function toggleWeatherLayer(on) {
    state.showWeather = on;
    if (!on) { if (weatherLayer) { map.removeLayer(weatherLayer); weatherLayer = null; } return; }
    try {
      const data = await fetchJsonCors("https://api.rainviewer.com/public/weather-maps.json", 8000);
      const latest = data?.radar?.past?.slice(-1)?.[0];
      if (!latest) return;
      const host = data.host || "https://tilecache.rainviewer.com";
      if (weatherLayer) map.removeLayer(weatherLayer);
      weatherLayer = L.tileLayer(`${host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`, { opacity: state.wxOpacity, maxZoom: 12, pane: "weatherPane" }).addTo(map);
    } catch (e) { console.warn("Weather overlay error:", e); }
  }

  // --- Siren 4-dot Alert Zone Drawing ---
  function setDrawMode(on) {
    state.drawMode = on;
    state.draftDots = [];
    draftGroup.clearLayers();
    document.getElementById("btnDrawZone").classList.toggle("active", on);
    document.getElementById("drawBanner").classList.toggle("hidden", !on);
    document.getElementById("btnClearZonesBanner").classList.toggle("hidden", state.alertZones.length === 0);
    document.getElementById("drawBannerText").textContent = "Tap 4 points on the map to create an alert zone (0/4)";
    map.getContainer().style.cursor = on ? "crosshair" : "";
  }

  function closeDetailDrawer() {
    state.selectedHex = null;
    state.followHex = null;
    document.getElementById("detailCard").classList.add("hidden");
    document.getElementById("btnFollow").textContent = "Follow on Map";
    updateSelectedLines(null);
    renderMapMarkers();
  }

  map.on("click", (e) => {
    if (!state.drawMode) {
      if (state.selectedHex) closeDetailDrawer();
      return;
    }
    state.draftDots.push([e.latlng.lat, e.latlng.lng]);
    L.circleMarker(e.latlng, { radius: 6, color: "#fff", weight: 2, fillColor: "#ef4444", fillOpacity: 1 }).addTo(draftGroup);
    if (state.draftDots.length >= 2) {
      L.polyline(state.draftDots, { color: "#ef4444", weight: 2, dashArray: "5 5" }).addTo(draftGroup);
    }
    document.getElementById("drawBannerText").textContent =
      `Tap 4 points on the map to create an alert zone (${state.draftDots.length}/4)`;
    if (state.draftDots.length === 4) {
      const pts = [...state.draftDots];
      const id = Date.now();
      const poly = L.polygon(pts, { color: "#ef4444", weight: 2.2, fillColor: "#ef4444", fillOpacity: 0.14, dashArray: "6 5" }).addTo(zoneGroup);
      const zone = { id, points: pts, poly };
      poly.on("click", (ev) => {
        if (state.drawMode) return;
        L.DomEvent.stopPropagation(ev);
        const idx = state.alertZones.findIndex(z => z.id === id);
        let inside = 0;
        for (const ac of state.aircraft.values()) {
          if (pointInPolygon(ac.drawLat, ac.drawLon, zone.points)) inside++;
        }
        const wrap = document.createElement("div");
        wrap.innerHTML = `<strong>Alert Zone #${idx + 1}</strong><br/><span style="font-size:12px;">${inside} aircraft inside</span><br/>`;
        const btn = document.createElement("button");
        btn.textContent = "Remove Zone";
        btn.style.cssText = "margin-top:6px;padding:4px 10px;border:none;border-radius:6px;background:#ef4444;color:#fff;font-weight:700;cursor:pointer;";
        btn.addEventListener("click", () => { map.closePopup(); removeAlertZone(id); });
        wrap.appendChild(btn);
        L.popup().setLatLng(ev.latlng).setContent(wrap).openOn(map);
      });
      state.alertZones.push(zone);
      setDrawMode(false);
      checkAlerts();
      renderAll();
    }
  });

  function checkAlerts() {
    const newHits = new Set();
    for (const ac of state.aircraft.values()) {
      let reason = null;
      if (state.alertZones.length > 0) {
        for (const z of state.alertZones) {
          if (pointInPolygon(ac.drawLat, ac.drawLon, z.points)) { reason = "Inside geofence"; break; }
        }
      }
      if (!reason && (ac.squawk === "7700" || ac.squawk === "7600" || ac.squawk === "7500")) {
        const tr = translateSquawk(ac.squawk);
        reason = `Squawk ${ac.squawk} (${tr ? tr.label : "Emergency"})`;
      }
      if (!reason) {
        const w = matchesWatchlist(ac);
        if (w) reason = `Watchlist: ${w}`;
      }
      if (reason) {
        newHits.add(ac.hex);
        if (!state.alertHits.has(ac.hex)) {
          state.alertLog.unshift({
            hex: ac.hex, callsign: ac.callsign || ac.hex.toUpperCase(),
            type: ac.type || "Unknown", altFt: ac.altFt, reason, time: Date.now(),
          });
          if (state.alertLog.length > 60) state.alertLog.pop();
        }
      }
    }
    state.alertHits = newHits;
    updateEmergencyBanner();
    const totalCount = newHits.size + (state.showCpa ? state.cpaConflicts.length : 0);
    const badge = document.getElementById("alertBadge");
    if (totalCount > 0) { badge.textContent = String(totalCount); badge.classList.remove("hidden"); }
    else { badge.classList.add("hidden"); }
  }

  function removeAlertZone(id) {
    const idx = state.alertZones.findIndex(z => z.id === id);
    if (idx === -1) return;
    zoneGroup.removeLayer(state.alertZones[idx].poly);
    state.alertZones.splice(idx, 1);
    document.getElementById("btnClearZonesBanner").classList.toggle("hidden", state.alertZones.length === 0);
    checkAlerts();
    renderAll();
  }

  function clearAllZones() {
    zoneGroup.clearLayers();
    state.alertZones = [];
    state.alertHits.clear();
    state.alertLog = [];
    document.getElementById("btnClearZonesBanner").classList.add("hidden");
    checkAlerts();
    renderAll();
  }

  function renderAlerts() {
    const sum = document.getElementById("alertSummary");
    const cpaList = document.getElementById("cpaList");
    const watchList = document.getElementById("watchList");
    const zoneList = document.getElementById("zoneList");
    const list = document.getElementById("alertList");
    sum.textContent = `${state.alertZones.length} zone(s) • ${state.cpaConflicts.length} TCAS/CPA pair(s) • ${state.alertHits.size} active hit(s) • ${state.watchlist.length} watch rule(s)`;

    if (!state.showCpa) {
      cpaList.innerHTML = `<div class="muted-note">CPA alerts are disabled. Toggle above to re-enable.</div>`;
    } else if (!state.cpaConflicts.length) {
      cpaList.innerHTML = `<div class="muted-note">No active TCAS / CPA traffic conflicts right now.</div>`;
    } else {
      cpaList.innerHTML = state.cpaConflicts.map(c => `
        <div class="alert-item cpa-item" data-cpa-hex="${c.hexA}">
          <div class="alert-item-head">
            <strong class="mono">⚠ ${c.callA} × ${c.callB}</strong>
            <span style="font-size:11px;color:#fca5a5;">CPA in ${Math.round(c.timeToCpaSec)}s</span>
          </div>
          <div class="alert-item-meta">Min sep: ${c.minSepNm.toFixed(2)} NM • Vert: ${Math.round(c.altDiffFt)} ft</div>
        </div>
      `).join("");
      cpaList.querySelectorAll("[data-cpa-hex]").forEach(el => {
        el.addEventListener("click", () => { switchTab("radar"); selectAircraft(el.getAttribute("data-cpa-hex")); });
      });
    }

    watchList.innerHTML = state.watchlist.map((r, i) =>
      `<span class="watch-chip">${r} <button data-rm-watch="${i}" aria-label="Remove rule">×</button></span>`
    ).join("");
    watchList.querySelectorAll("[data-rm-watch]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.watchlist.splice(Number(btn.getAttribute("data-rm-watch")), 1);
        localStorage.setItem("skywatch_watchlist", JSON.stringify(state.watchlist));
        checkAlerts(); renderAll();
      });
    });
    if (state.alertZones.length === 0) {
      zoneList.innerHTML = "";
    } else {
      zoneList.innerHTML = state.alertZones.map((z, i) => {
        let inside = 0;
        for (const ac of state.aircraft.values()) {
          if (pointInPolygon(ac.drawLat, ac.drawLon, z.points)) inside++;
        }
        return `
          <div class="zone-item">
            <div>
              <strong class="mono">Zone #${i + 1}</strong>
              <span class="zone-meta">${inside} inside right now</span>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="btn small" data-focus-zone="${z.id}">Focus</button>
              <button class="btn small danger" data-remove-zone="${z.id}">Remove</button>
            </div>
          </div>`;
      }).join("");
      zoneList.querySelectorAll("[data-focus-zone]").forEach(btn => {
        btn.addEventListener("click", () => {
          const z = state.alertZones.find(item => item.id === Number(btn.getAttribute("data-focus-zone")));
          if (!z) return;
          switchTab("radar");
          map.fitBounds(z.poly.getBounds(), { padding: [40, 40] });
        });
      });
      zoneList.querySelectorAll("[data-remove-zone]").forEach(btn => {
        btn.addEventListener("click", () => removeAlertZone(Number(btn.getAttribute("data-remove-zone"))));
      });
    }
    if (!state.alertLog.length) {
      list.innerHTML = "";
      return;
    }
    list.innerHTML = state.alertLog.map(a => `
      <div class="alert-item" data-hex="${a.hex}">
        <div class="alert-item-head">
          <strong class="mono">🚨 ${a.callsign}</strong>
          <span style="font-size:11px;color:#fca5a5;">${new Date(a.time).toLocaleTimeString()}</span>
        </div>
        <div class="alert-item-meta">${a.reason ? `${a.reason} • ` : ""}Type: ${a.type} • Alt: ${Math.round(a.altFt || 0).toLocaleString()} ft</div>
      </div>
    `).join("");
    list.querySelectorAll("[data-hex]").forEach(el => {
      el.addEventListener("click", () => {
        const hex = el.getAttribute("data-hex");
        switchTab("radar");
        selectAircraft(hex);
        const ac = state.aircraft.get(hex);
        if (ac) map.setView([ac.drawLat, ac.drawLon], Math.max(map.getZoom(), 10));
      });
    });
  }

  // --- SVG Icon Builder ---
  function makeIcon(ac) {
    const col = colorForAircraft(ac);
    const rot = Math.round(ac.hdg || 0);
    const isSel = ac.hex === state.selectedHex;
    const isHit = state.alertHits.has(ac.hex);
    const size = isSel ? 32 : (ac.cls.iconKind === "widebody" || ac.cls.iconKind === "cargo" ? 28 : 24);
    const path = ICONS[ac.cls.iconKind] || ICONS.narrowbody;
    const labelHtml = state.showLabels ? `<span class="ac-label">${ac.callsign || ac.reg || ac.hex.toUpperCase()}</span>` : "";
    const stroke = isSel || isHit ? "#ffffff" : "#070d18";
    let svgInner;
    if (ac.cls.iconKind === "heli") {
      svgInner = `
        <g stroke="${stroke}" stroke-width="0.85" stroke-linejoin="round">
          <line x1="8.1" y1="5.2" x2="8.1" y2="11.6" stroke="${col}" stroke-width="1.05" stroke-linecap="round" opacity="0.85"/>
          <line x1="15.9" y1="5.2" x2="15.9" y2="11.6" stroke="${col}" stroke-width="1.05" stroke-linecap="round" opacity="0.85"/>
          <path d="${path}" fill="${col}"/>
          <line x1="4.6" y1="2.4" x2="19.4" y2="14.2" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="19.4" y1="2.4" x2="4.6" y2="14.2" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="4.6" y1="2.4" x2="19.4" y2="14.2" stroke="${col}" stroke-width="1.35" stroke-linecap="round"/>
          <line x1="19.4" y1="2.4" x2="4.6" y2="14.2" stroke="${col}" stroke-width="1.35" stroke-linecap="round"/>
          <circle cx="12" cy="8.3" r="1.45" fill="${stroke}"/>
          <circle cx="12" cy="8.3" r="0.65" fill="#e2e8f0"/>
        </g>`;
    } else {
      svgInner = `<path d="${path}" fill="${col}" stroke="${stroke}" stroke-width="0.9"/>`;
    }
    return L.divIcon({
      className: `ac-marker${isHit ? " ac-flash" : ""}`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      html: `<div style="position:relative;width:${size}px;height:${size}px;">
        <svg viewBox="0 0 24 24" width="${size}" height="${size}" style="transform:rotate(${rot}deg);filter:drop-shadow(0 1px 2px rgba(0,0,0,0.85));">
          ${svgInner}
        </svg>${labelHtml}
      </div>`,
    });
  }

  // --- Multi-strategy CORS Fetch Helper ---
  async function fetchJsonCors(url, timeoutMs = 8000) {
    const tryFetch = async (u) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const r = await fetch(u, { signal: ctrl.signal, cache: "no-store" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.json();
      } finally { clearTimeout(timer); }
    };
    const isLocal = location.hostname === "127.0.0.1" || location.hostname === "localhost";
    const relay = (window.SKYWATCH_CONFIG?.DEFAULT_RELAY_URL || "").replace(/\/+$/, "");
    if (isLocal && (url.includes("opendata.adsb.fi") || url.includes("aviationweather.gov"))) {
      return await tryFetch(`/api/proxy?url=${encodeURIComponent(url)}`);
    }
    if (relay && (url.includes("aviationweather.gov") || url.includes("hexdb.io"))) {
      return await tryFetch(`${relay}/?url=${encodeURIComponent(url)}`);
    }
    return await tryFetch(url);
  }

  // --- Normalization & Smart Blend (NO adsb.lol) ---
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
        lat: r.lat, lon: r.lon,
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
        reg: "", type: "", desc: s[2] || "",
        lat: s[6], lon: s[5],
        altFt: Math.round((s[7] || s[13] || 0) * 3.28084),
        speedKt: Math.round((s[9] || 0) * 1.94384),
        hdg: Number(s[10] || 0),
        vrFpm: Math.round((s[11] || 0) * 196.85),
        squawk: String(s[14] || ""),
        category: "", mil: false, source: "OpenSky",
      });
    }
    return out;
  }
  function buildDemoAircraft() {
    const c = getViewCenter();
    const t = Date.now() / 1000;
    const defs = [
      { hex: "a6731f", callsign: "N5182E", reg: "N5182E", type: "C172", altFt: 2450, speedKt: 102, hdg: 173, vrFpm: -120, offLat: 0.12, offLon: -0.08 },
      { hex: "a34b2c", callsign: "N310RR", reg: "N310RR", type: "C310", altFt: 4200, speedKt: 168, hdg: 271, vrFpm: 520, offLat: 0.04, offLon: 0.16 },
      { hex: "a59c01", callsign: "SWA2121", reg: "N460WN", type: "B738", altFt: 28500, speedKt: 448, hdg: 96, vrFpm: 0, offLat: -0.18, offLon: -0.28 },
      { hex: "a88d44", callsign: "UAL412", reg: "N24518", type: "A320", altFt: 35000, speedKt: 462, hdg: 215, vrFpm: -400, offLat: 0.30, offLon: 0.24 },
      { hex: "ae0123", callsign: "REACH401", reg: "07-7176", type: "C17", altFt: 24000, speedKt: 410, hdg: 305, vrFpm: 0, mil: true, offLat: -0.25, offLon: 0.35 },
      { hex: "ae1455", callsign: "VIPER11", reg: "89-2041", type: "F16", altFt: 18500, speedKt: 515, hdg: 42, vrFpm: 1600, mil: true, offLat: 0.22, offLon: -0.24 },
      { hex: "a12399", callsign: "REACHMED", reg: "N911EC", type: "EC45", altFt: 1200, speedKt: 118, hdg: 128, vrFpm: 0, offLat: -0.05, offLon: 0.08 },
    ];
    return defs.map((d, i) => {
      const m = moveByHeading(c.lat + d.offLat, c.lon + d.offLon, d.hdg, (t * (d.speedKt / 3600)) % 25);
      return { ...d, lat: m.lat, lon: m.lon, squawk: i === 5 ? "4000" : "1200", category: d.type === "EC45" ? "A7" : "A3", source: "Demo Sim" };
    });
  }

  const blendCache = new Map();
  const providerRates = {
    adsbfi:  { lastAttemptMs: 0, cooldownMs: 0, fails: 0 },
    avio:    { lastAttemptMs: 0, cooldownMs: 0, fails: 0 },
  };
  const providerDue = (k, now, min) => (now - providerRates[k].lastAttemptMs) >= Math.max(min, providerRates[k].cooldownMs);
  const markProvider = (k, now, ok) => {
    const p = providerRates[k]; p.lastAttemptMs = now;
    if (ok) { p.fails = 0; p.cooldownMs = 0; }
    else { p.fails = Math.min(p.fails + 1, 6); p.cooldownMs = Math.min(120000, 10000 * (2 ** (p.fails - 1))); }
  };

  function mergeBlended(incoming, priority, tag, nowMs) {
    for (const raw of incoming || []) {
      const key = String(raw.hex || "").trim().toLowerCase();
      if (!key || typeof raw.lat !== "number" || typeof raw.lon !== "number") continue;
      const ex = blendCache.get(key);
      if (ex) {
        if (priority >= ex.priority || (nowMs - ex.updatedMs) > 3000) {
          ex.ac.lat = raw.lat; ex.ac.lon = raw.lon;
          if (Number.isFinite(raw.altFt)) ex.ac.altFt = raw.altFt;
          if (Number.isFinite(raw.speedKt) && raw.speedKt > 0) ex.ac.speedKt = raw.speedKt;
          if (Number.isFinite(raw.hdg)) ex.ac.hdg = raw.hdg;
          if (Number.isFinite(raw.vrFpm)) ex.ac.vrFpm = raw.vrFpm;
        }
        if (!ex.ac.callsign && raw.callsign) ex.ac.callsign = raw.callsign;
        if (!ex.ac.reg && raw.reg) ex.ac.reg = raw.reg;
        if (!ex.ac.type && raw.type) ex.ac.type = raw.type;
        if (!ex.ac.desc && raw.desc) ex.ac.desc = raw.desc;
        if (!ex.ac.squawk && raw.squawk) ex.ac.squawk = raw.squawk;
        if (!ex.ac.category && raw.category) ex.ac.category = raw.category;
        if (raw.mil) ex.ac.mil = true;
        if (!ex.sources.includes(tag)) ex.sources.push(tag);
        ex.ac.source = ex.sources.join(" + ");
        ex.priority = Math.max(ex.priority, priority);
        ex.updatedMs = nowMs;
      } else {
        const label = tag === "opensky" ? "opensky (gap-fill)" : tag;
        blendCache.set(key, { ac: { ...raw, hex: key, source: label }, sources: [label], priority, updatedMs: nowMs });
      }
    }
  }

  let lastPolledCenter = null;
  let panTimer = 0;
  async function fetchFeed(mode) {
    const c = getViewCenter();
    lastPolledCenter = { lat: c.lat, lon: c.lon };
    const lat = c.lat.toFixed(4), lon = c.lon.toFixed(4), dist = Math.min(250, state.radiusNm);
    const nowMs = Date.now();
    if (mode === "demo") return { list: buildDemoAircraft(), source: "Demo Mode (offline)" };
    const isLocalHost = location.hostname === "127.0.0.1" || location.hostname === "localhost";
    const hasFreeRelay = Boolean(window.SKYWATCH_CONFIG?.DEFAULT_RELAY_URL);
    if (mode === "auto" && !isLocalHost && !window.SKYWATCH_CONFIG?.READSB_URL) {
      if (nowMs - (fetchFeed._lastAvioMs || 0) < 10500) {
        if (blendCache.size > 0) {
          return { list: Array.from(blendCache.values()).map(e => e.ac), source: "AvioADSB (cached live)" };
        }
        return { list: null, source: "Waiting for AvioADSB cooldown…" };
      }
      fetchFeed._lastAvioMs = nowMs;
    }

    const isLocal = location.hostname === "127.0.0.1" || location.hostname === "localhost";
    const hasRelay = Boolean(window.SKYWATCH_CONFIG?.DEFAULT_RELAY_URL);
    const attempts = {
      adsbfi: async () => {
        const d = await fetchJsonCors(`https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${dist}`);
        return { list: normalizeReadsb(d.aircraft || d.ac, "adsb.fi"), source: "adsb.fi v3 (live)", tag: "adsb.fi", prio: 4 };
      },
      avio: async () => {
        const d = await fetchJsonCors(`https://avioadsb.org/v1/point/${lat}/${lon}/${Math.min(100, dist)}`);
        return { list: normalizeReadsb(d.ac || d.aircraft, "AvioADSB"), source: "AvioADSB (live direct)", tag: "avioadsb", prio: 3 };
      },
      readsb: async () => {
        const rUrl = window.SKYWATCH_CONFIG?.READSB_URL;
        if (!rUrl) throw new Error("No local readsb URL configured");
        const d = await fetchJsonCors(rUrl, 5000);
        return { list: normalizeReadsb(d.aircraft || d.ac, "readsb"), source: "Local readsb (live)", tag: "readsb", prio: 4 };
      },
    };

    if (mode !== "auto") {
      try {
        const r = await attempts[mode]();
        if (r && r.list.length > 0) return r;
      } catch (e) { console.warn(mode, e); }
      return state.hasLiveData ? { list: null, source: "Reconnecting…" } : { list: [], source: `${mode} unreachable` };
    }

    const tasks = [];
    if (isLocal) {
      tasks.push("adsbfi");
    } else {
      tasks.push("avio");
    }
    if (window.SKYWATCH_CONFIG?.READSB_URL) tasks.push("readsb");

    const okTags = [];
    const results = await Promise.allSettled(tasks.map(k => attempts[k]().then(r => ({ k, r }))));
    results.forEach((st, i) => {
      if (st.status === "fulfilled" && Array.isArray(st.value.r.list)) {
        const { k, r } = st.value;
        markProvider(k, nowMs, r.list.length > 0);
        mergeBlended(r.list, r.prio, r.tag, nowMs);
        if (r.list.length > 0) okTags.push(r.tag);
      } else { markProvider(tasks[i], nowMs, false); }
    });
    for (const [hex, entry] of blendCache.entries()) {
      const dView = haversineNm(c.lat, c.lon, entry.ac.lat, entry.ac.lon);
      if (nowMs - entry.updatedMs > 90000 || dView > state.radiusNm + 20) blendCache.delete(hex);
    }
    if (blendCache.size > 0) {
      return {
        list: Array.from(blendCache.values()).map(e => e.ac),
        source: okTags.length ? `${okTags.join(" + ")} (live direct)` : "Live cache (updating…)",
      };
    }
    return state.hasLiveData ? { list: null, source: "Reconnecting AvioADSB…" } : { list: [], source: "AvioADSB rate-limited or unreachable — retrying (or pick Demo Mode)" };
  }

  // --- Ingestion & 10s Smoothstep Interpolation ---
  function ingestAircraft(list, source) {
    const now = performance.now(), seen = new Set(), c = getViewCenter();
    for (const raw of list) {
      if (!raw.hex) continue;
      seen.add(raw.hex);
      const cls = classifyAircraft(raw);
      const distNm = haversineNm(c.lat, c.lon, raw.lat, raw.lon);
      const ex = state.aircraft.get(raw.hex);
      if (!ex) {
        state.aircraft.set(raw.hex, { ...raw, cls, distNm, drawLat: raw.lat, drawLon: raw.lon, fixLat: raw.lat, fixLon: raw.lon, fixMs: now, startOffLat: 0, startOffLon: 0, transStartMs: now });
      } else {
        const snap = haversineNm(ex.drawLat, ex.drawLon, raw.lat, raw.lon) > 10;
        Object.assign(ex, raw, {
          cls, distNm, fixLat: raw.lat, fixLon: raw.lon, fixMs: now,
          startOffLat: snap ? 0 : ex.drawLat - raw.lat,
          startOffLon: snap ? 0 : ex.drawLon - raw.lon,
          transStartMs: now,
          drawLat: snap ? raw.lat : ex.drawLat,
          drawLon: snap ? raw.lon : ex.drawLon,
        });
      }
      let tr = state.trails.get(raw.hex);
      if (!tr) { tr = []; state.trails.set(raw.hex, tr); }
      const last = tr[tr.length - 1];
      if (!last || haversineNm(last[0], last[1], raw.lat, raw.lon) > 0.08) {
        tr.push([raw.lat, raw.lon]); if (tr.length > 60) tr.shift();
      }
    }
    for (const hex of Array.from(state.aircraft.keys())) {
      if (!seen.has(hex)) {
        state.aircraft.delete(hex);
        const m = markers.get(hex); if (m) { markerGroup.removeLayer(m); markers.delete(hex); }
      }
    }
    state.lastSource = source;
    state.lastPollMs = Date.now();
    checkAlerts();
    renderAll();
  }

  function passesFilter(ac) {
    // Poll culling: only render aircraft within selected radiusNm of the currently viewed map center
    const vc = getViewCenter();
    const viewDist = haversineNm(vc.lat, vc.lon, ac.drawLat ?? ac.lat, ac.drawLon ?? ac.lon);
    if (viewDist > state.radiusNm + 5) return false;
    if (state.filter !== "all" && ac.cls.group !== state.filter) return false;
    if (state.search) {
      const q = state.search.toLowerCase();
      if (!`${ac.callsign} ${ac.reg} ${ac.hex} ${ac.type} ${ac.desc}`.toLowerCase().includes(q)) return false;
    }
    return true;
  }

  function updateSelectedLines(sel) {
    if (!sel) { trailLine.setLatLngs([]); predictedLine.setLatLngs([]); return; }
    const past = [...(state.trails.get(sel.hex) || []), [sel.drawLat, sel.drawLon]];
    trailLine.setLatLngs(past);
    // Non-linear speed-scaled prediction:
    // slower craft turn faster / are less predictable (short lookahead ~0.6–1.4 min)
    // faster jets hold straighter tracks (long lookahead ~5–7.5 min, capped at 75 NM)
    const speedKt = Math.max(0, sel.speedKt || 0);
    const predEl = document.getElementById("detPredMeta");
    if (speedKt >= 5) {
      const lookaheadMin = Math.max(0.6, Math.min(7.5, speedKt / 75));
      const totalNm = Math.min(75, (speedKt / 60) * lookaheadMin);
      const steps = 6;
      const pts = [[sel.drawLat, sel.drawLon]];
      for (let i = 1; i <= steps; i++) {
        const p = moveByHeading(sel.drawLat, sel.drawLon, sel.drawHdg ?? sel.hdg ?? 0, (totalNm * i) / steps);
        pts.push([p.lat, p.lon]);
      }
      predictedLine.setLatLngs(pts);
      if (predEl && state.selectedHex === sel.hex) {
        predEl.textContent = `Predicted vector: +${lookaheadMin.toFixed(1)} min (${totalNm.toFixed(1)} NM) — scaled by ${Math.round(speedKt)} kt`;
        predEl.classList.remove("hidden");
      }
    } else {
      predictedLine.setLatLngs([]);
      if (predEl && state.selectedHex === sel.hex) predEl.classList.add("hidden");
    }
  }

  function renderMapMarkers() {
    let visible = 0;
    for (const ac of state.aircraft.values()) {
      const show = passesFilter(ac);
      let m = markers.get(ac.hex);
      if (!show) { if (m) { markerGroup.removeLayer(m); markers.delete(ac.hex); } continue; }
      visible++;
      if (!m) {
        m = L.marker([ac.drawLat, ac.drawLon], { icon: makeIcon(ac) }).addTo(markerGroup);
        m.on("click", (ev) => { L.DomEvent.stopPropagation(ev); selectAircraft(ac.hex); });
        markers.set(ac.hex, m);
      } else {
        m.setLatLng([ac.drawLat, ac.drawLon]);
        m.setIcon(makeIcon(ac));
      }
    }
    document.getElementById("countPill").textContent = `${visible} ac`;
    document.getElementById("statusLine").textContent = `${state.lastSource} • updated ${new Date(state.lastPollMs).toLocaleTimeString()}`;
    if (state.selectedHex) {
      const sel = state.aircraft.get(state.selectedHex);
      if (sel) { updateSelectedLines(sel); updateDetailStats(sel); }
    } else updateSelectedLines(null);
  }

  let lastHeavyTickMs = 0;
  function tickInterpolation(now = performance.now()) {
    for (const ac of state.aircraft.values()) {
      const ageSec = Math.min(22, (now - ac.fixMs) / 1000);
      const u = (now - ac.transStartMs) / (TRANSITION_SEC * 1000);
      const rem = 1 - smoothstep(u);
      const hdgDeg = ac.hdg || 0;
      const spdKt = ac.speedKt || 0;
      const dr = moveByHeading(ac.fixLat, ac.fixLon, hdgDeg, spdKt * (ageSec / 3600));
      const candLat = dr.lat + ac.startOffLat * rem;
      const candLon = dr.lon + ac.startOffLon * rem;
      if (spdKt >= 5 && typeof ac.drawLat === "number" && typeof ac.drawLon === "number") {
        // Clamp motion strictly forward along heading so stale fixes never pull aircraft backwards
        const dLat = candLat - ac.drawLat;
        const cosLat = Math.max(0.2, Math.abs(Math.cos((ac.drawLat * Math.PI) / 180)));
        const dLon = (candLon - ac.drawLon) * cosLat;
        const rad = (hdgDeg * Math.PI) / 180;
        const fwdDot = dLat * Math.cos(rad) + dLon * Math.sin(rad);
        const jumpNm = haversineNm(ac.drawLat, ac.drawLon, candLat, candLon);
        if (jumpNm > 8 || fwdDot >= 0) {
          ac.drawLat = candLat;
          ac.drawLon = candLon;
        }
        // else: hold position smoothly until the aircraft catches up to the delayed fix
      } else {
        ac.drawLat = candLat;
        ac.drawLon = candLon;
      }
      ac.drawHdg = lerpAngleDeg(ac.drawHdg ?? ac.hdg ?? 0, ac.hdg ?? 0, 0.14);
      const m = markers.get(ac.hex);
      if (m) {
        m.setLatLng([ac.drawLat, ac.drawLon]);
        const svg = m.getElement()?.querySelector("svg");
        if (svg) svg.style.transform = `rotate(${ac.drawHdg.toFixed(1)}deg)`;
      }
    }
    if (now - lastHeavyTickMs > 650) {
      lastHeavyTickMs = now;
      checkAlerts();
      renderRareCircles();
      if (state.atcScopeMode || state.showCpa || state.showTcas) renderAtcOverlay();
    }
    if (state.selectedHex) {
      const sel = state.aircraft.get(state.selectedHex);
      if (sel) {
        updateSelectedLines(sel);
        if (state.followHex === sel.hex) map.panTo([sel.drawLat, sel.drawLon], { animate: false });
      }
    }
    requestAnimationFrame(tickInterpolation);
  }

  function renderTable() {
    const tbody = document.getElementById("acTableBody");
    const items = Array.from(state.aircraft.values()).filter(passesFilter);
    items.sort((a, b) => state.sort === "alt" ? b.altFt - a.altFt : state.sort === "spd" ? b.speedKt - a.speedKt : state.sort === "call" ? (a.callsign || a.hex).localeCompare(b.callsign || b.hex) : a.distNm - b.distNm);
    tbody.innerHTML = items.map(ac => `
      <tr data-hex="${ac.hex}">
        <td class="mono"><strong>${state.alertHits.has(ac.hex) ? "🚨 " : ""}${ac.callsign || ac.hex.toUpperCase()}</strong></td>
        <td class="mono">${ac.type || "—"}</td>
        <td class="mono">${ac.reg || "—"}</td>
        <td class="mono">${Math.round(ac.altFt || 0).toLocaleString()}</td>
        <td class="mono">${Math.round(ac.speedKt || 0)}</td>
        <td class="mono">${Math.round(ac.hdg || 0)}°</td>
        <td class="mono">${(ac.distNm || 0).toFixed(1)}</td>
        <td class="mono">${ac.squawk || "—"}</td>
      </tr>`).join("");
    tbody.querySelectorAll("tr").forEach(tr => tr.addEventListener("click", () => {
      switchTab("radar");
      const hex = tr.getAttribute("data-hex");
      selectAircraft(hex);
      const ac = state.aircraft.get(hex);
      if (ac) map.setView([ac.drawLat, ac.drawLon], Math.max(map.getZoom(), 10));
    }));
  }

  function renderAll() { renderMapMarkers(); renderRareCircles(); renderAtcOverlay(); renderTable(); renderAlerts(); }

  // --- Detail Card + Open Photo Cascade (Planespotters hex -> reg -> Wikimedia) + Wikipedia ---
  function updateDetailStats(ac) {
    document.getElementById("detCallsign").textContent = ac.callsign || ac.hex.toUpperCase();
    document.getElementById("detMeta").textContent = [ac.type || "Unknown", ac.reg || ac.hex.toUpperCase(), ac.source].filter(Boolean).join(" • ");
    document.getElementById("detAlt").textContent = `${Math.round(ac.altFt || 0).toLocaleString()} ft`;
    document.getElementById("detSpd").textContent = `${Math.round(ac.speedKt || 0)} kt`;
    document.getElementById("detHdg").textContent = `${Math.round(ac.hdg || 0)}°`;
    document.getElementById("detVs").textContent = `${ac.vrFpm >= 0 ? "+" : ""}${Math.round(ac.vrFpm || 0)} fpm`;
    const sqInfo = translateSquawk(ac.squawk);
    document.getElementById("detSqk").textContent = sqInfo ? `${sqInfo.code} (${sqInfo.label})` : "—";
    document.getElementById("detDist").textContent = `${(ac.distNm || 0).toFixed(1)} nm`;

    const rarity = classifyRarity(ac);
    const rEl = document.getElementById("detRarity");
    if (rarity.tier > 0) {
      rEl.textContent = `◎ ${rarity.label}`;
      rEl.style.borderColor = rarity.color;
      rEl.style.color = rarity.color;
      rEl.classList.remove("hidden");
    } else { rEl.classList.add("hidden"); }
    const wk = wikiForType(ac.type);
    const wikiEl = document.getElementById("detWiki");
    if (wk) { wikiEl.href = wk.url; wikiEl.textContent = `Wikipedia: ${wk.label} ↗`; wikiEl.classList.remove("hidden"); }
    else { wikiEl.classList.add("hidden"); }
    fetchModelPurpose(ac);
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
      else { img.classList.add("hidden"); fb.classList.remove("hidden"); fb.textContent = "No open photo found"; }
      return;
    }
    img.classList.add("hidden"); fb.classList.remove("hidden"); fb.textContent = "Loading photo…";
    let url = null;
    try {
      const d = await fetchJsonCors(`https://api.planespotters.net/pub/photos/hex/${ac.hex}`, 6500);
      url = d?.photos?.[0]?.thumbnail_large?.src || d?.photos?.[0]?.thumbnail?.src || null;
    } catch { /* next fallback */ }
    if (!url && ac.reg) {
      try {
        const d = await fetchJsonCors(`https://api.planespotters.net/pub/photos/reg/${encodeURIComponent(ac.reg)}`, 6500);
        url = d?.photos?.[0]?.thumbnail_large?.src || d?.photos?.[0]?.thumbnail?.src || null;
      } catch { /* next fallback */ }
    }
    if (!url && ac.type && WIKI_MAP[ac.type.toUpperCase()]) {
      try {
        const title = WIKI_MAP[ac.type.toUpperCase()];
        const d = await fetchJsonCors(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`, 6500);
        url = d?.thumbnail?.source || null;
      } catch { /* none */ }
    }
    state.photoCache.set(ac.hex, url);
    if (state.selectedHex === ac.hex) fetchPhoto(ac);
  }

  function renderFlightPlan(ac, fp) {
    const el = document.getElementById("detRoute");
    const bar = document.getElementById("detFpBar");
    const fill = document.getElementById("detFpFill");
    if (!fp || !fp.route) {
      el.textContent = "";
      bar.classList.add("hidden");
      return;
    }
    let extra = "";
    if (fp.orig && fp.dest) {
      const totalNm = haversineNm(fp.orig.lat, fp.orig.lon, fp.dest.lat, fp.dest.lon);
      const flownNm = haversineNm(fp.orig.lat, fp.orig.lon, ac.drawLat, ac.drawLon);
      const remNm = haversineNm(ac.drawLat, ac.drawLon, fp.dest.lat, fp.dest.lon);
      const pct = Math.max(2, Math.min(98, Math.round((flownNm / Math.max(1, totalNm)) * 100)));
      const etaMin = (ac.speedKt || 0) > 25 ? Math.round((remNm / ac.speedKt) * 60) : null;
      const etaStr = etaMin != null ? ` • ETA ${Math.floor(etaMin / 60) > 0 ? `${Math.floor(etaMin / 60)}h ` : ""}${etaMin % 60}m` : "";
      extra = ` • ${Math.round(remNm)} nm left (${pct}%)${etaStr}\n${fp.orig.name} → ${fp.dest.name}`;
      fill.style.width = `${pct}%`;
      bar.classList.remove("hidden");
    } else {
      bar.classList.add("hidden");
    }
    el.textContent = `Flight Plan: ${fp.route}${extra}`;
  }

  async function fetchRoute(ac) {
    const el = document.getElementById("detRoute");
    const bar = document.getElementById("detFpBar");
    if (!ac.callsign) { el.textContent = ""; bar.classList.add("hidden"); return; }
    if (state.routeCache.has(ac.callsign)) {
      renderFlightPlan(ac, state.routeCache.get(ac.callsign));
      return;
    }
    el.textContent = "Loading flight plan…";
    bar.classList.add("hidden");
    try {
      const rt = window.SkyWatchEnrichment ? await window.SkyWatchEnrichment.fetchCallsign(ac.callsign, fetchJsonCors) : null;
      if (!rt || !rt.origin || !rt.dest) { state.routeCache.set(ac.callsign, null); if (state.selectedHex === ac.hex) renderFlightPlan(ac, null); return; }
      const fp = { route: `${rt.origin.code}-${rt.dest.code}`, orig: rt.origin, dest: rt.dest };
      state.routeCache.set(ac.callsign, fp);
      if (state.selectedHex === ac.hex) renderFlightPlan(ac, fp);
    } catch {
      state.routeCache.set(ac.callsign, null);
      if (state.selectedHex === ac.hex) renderFlightPlan(ac, null);
    }
  }

  async function fetchModelPurpose(ac) {
    const el = document.getElementById("detPurpose");
    if (!el) return;
    const key = `${ac.hex}|${ac.type || ""}`;
    if (state.infoCache.has(key)) {
      const txt = state.infoCache.get(key);
      if (txt) { el.textContent = txt; el.classList.remove("hidden"); } else { el.classList.add("hidden"); }
      return;
    }
    el.classList.add("hidden");
    state.infoCache.set(key, "");
    const pieces = [];

    const wk = wikiForType(ac.type);
    if (wk && WIKI_MAP[ac.type?.toUpperCase()]) {
      try {
        const ws = await fetchJsonCors(`https://en.wikipedia.org/api/rest_v1/page/summary/${WIKI_MAP[ac.type.toUpperCase()]}`, 6000);
        if (ws?.extract) {
          const shortDesc = ws.extract.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
          pieces.push(shortDesc.length > 210 ? shortDesc.slice(0, 207) + "…" : shortDesc);
        }
      } catch { /* ignore */ }
    }
    const finalTxt = pieces.join(" • ");
    state.infoCache.set(key, finalTxt);
    if (state.selectedHex === ac.hex && finalTxt) { el.textContent = finalTxt; el.classList.remove("hidden"); }

    // Modular adsbdb.com + Planespotters 24h enrichment
    if (window.SkyWatchEnrichment) {
      window.SkyWatchEnrichment.enrichAll(ac, fetchJsonCors).then(({ aircraft: enrAc, route: enrRt }) => {
        if (state.selectedHex !== ac.hex) return;
        if (enrAc) {
          const bits = [
            [enrAc.manufacturer, enrAc.type].filter(Boolean).join(" "),
            enrAc.owner ? `Owner: ${enrAc.owner}` : "",
            enrAc.country || "",
          ].filter(Boolean);
          if (bits.length) {
            el.textContent = `${bits.join(" • ")}${finalTxt ? ` • ${finalTxt}` : ""}`;
            el.classList.remove("hidden");
          }
          if (enrAc.photoUrl) {
            const img = document.getElementById("detPhoto");
            const fb = document.getElementById("detPhotoFallback");
            if (img && img.classList.contains("hidden")) {
              img.src = enrAc.photoUrl;
              img.classList.remove("hidden");
              if (fb) fb.classList.add("hidden");
            }
          }
        }
        if (enrRt && enrRt.origin && enrRt.dest) {
          const fp = {
            route: `${enrRt.origin.code}-${enrRt.dest.code}`,
            orig: enrRt.origin,
            dest: enrRt.dest,
          };
          state.routeCache.set(ac.callsign, fp);
          renderFlightPlan(ac, fp);
        }
      }).catch(() => {});
    }

    // Optional Airframes.io ACARS/VDL2/HFDL messages
    const commsEl = document.getElementById("detComms");
    if (commsEl && window.SkyWatchComms) {
      commsEl.classList.add("hidden");
      window.SkyWatchComms.fetchAirframesMessages(ac, fetchJsonCors).then(res => {
        if (state.selectedHex !== ac.hex || !res) return;
        if (res.messages && res.messages.length) {
          commsEl.textContent = `ACARS/VDL2 (${res.messages.length}): ${res.messages[0].text}`;
        } else {
          commsEl.textContent = res.note;
        }
        commsEl.classList.remove("hidden");
      }).catch(() => {});
    }
  }

  // --- Weather Tab: Live + Predicted Radar Map (RainViewer Past + Nowcast) ---
  let wxMap = null, wxFrames = [], wxLayers = [], wxIdx = 0, wxPlaying = true, wxTimer = 0;
  async function initWeatherMap() {
    if (!wxMap) {
      const c = state.userPos || state.center;
      wxMap = L.map("wxMap", { center: [c.lat, c.lon], zoom: 7 });
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { attribution: "&copy; Esri", maxZoom: 16 }).addTo(wxMap);
    } else {
      setTimeout(() => wxMap.invalidateSize(), 60);
    }
    try {
      const data = await fetchJsonCors("https://api.rainviewer.com/public/weather-maps.json", 8000);
      const host = data.host || "https://tilecache.rainviewer.com";
      const past = (data?.radar?.past || []).map(f => ({ ...f, pred: false }));
      const future = (data?.radar?.nowcast || []).map(f => ({ ...f, pred: true }));
      wxFrames = [...past, ...future];
      wxLayers.forEach(l => wxMap.removeLayer(l));
      wxLayers = wxFrames.map(f => L.tileLayer(`${host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, { opacity: 0, maxZoom: 12 }).addTo(wxMap));
      const slider = document.getElementById("wxSlider");
      slider.max = String(Math.max(0, wxFrames.length - 1));
      wxIdx = Math.max(0, past.length - 1);
      showWxFrame(wxIdx);
      clearInterval(wxTimer);
      wxTimer = setInterval(() => { if (wxPlaying && wxFrames.length) showWxFrame((wxIdx + 1) % wxFrames.length); }, 850);
    } catch {
      document.getElementById("wxTimestamp").textContent = "Radar unavailable";
    }
  }
  function showWxFrame(i) {
    if (!wxFrames.length) return;
    wxIdx = i;
    wxLayers.forEach((l, k) => l.setOpacity(k === i ? 0.65 : 0));
    const f = wxFrames[i];
    document.getElementById("wxSlider").value = String(i);
    document.getElementById("wxTimestamp").textContent = new Date(f.time * 1000).toLocaleTimeString();
    const tag = document.getElementById("wxTag");
    tag.textContent = f.pred ? "FORECAST" : "LIVE/PAST";
    tag.classList.toggle("forecast", f.pred);
  }

  // --- Polling & UI Wiring ---
  let pollTimer = 0;
  async function refresh() {
    const res = await fetchFeed(state.feed);
    if (res.list === null) { state.lastSource = res.source; document.getElementById("statusLine").textContent = res.source; return; }
    if (res.source.includes("(live)")) state.hasLiveData = true;
    ingestAircraft(res.list, res.source);
  }
  function startPolling() { clearInterval(pollTimer); refresh(); pollTimer = setInterval(refresh, 15000); }

  function switchTab(name) {
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
    document.getElementById("viewRadar").classList.toggle("active", name === "radar");
    document.getElementById("viewList").classList.toggle("active", name === "list");
    document.getElementById("viewAlerts").classList.toggle("active", name === "alerts");
    document.getElementById("viewWeather").classList.toggle("active", name === "weather");
    if (name === "radar") setTimeout(() => map.invalidateSize(), 60);
    if (name === "alerts") renderAlerts();
    if (name === "weather") initWeatherMap();
  }

  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.tab)));
  document.querySelectorAll(".chip").forEach(ch => ch.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
    ch.classList.add("active"); state.filter = ch.dataset.filter; renderAll();
  }));
  document.getElementById("searchInput").addEventListener("input", e => { state.search = e.target.value.trim(); renderAll(); });
  document.getElementById("feedSelect").addEventListener("change", e => { state.feed = e.target.value; refresh(); });
  document.getElementById("sortSelect").addEventListener("change", e => { state.sort = e.target.value; renderTable(); });
  document.getElementById("btnRefresh").addEventListener("click", refresh);
  document.getElementById("btnLayers").addEventListener("click", () => document.getElementById("layerMenu").classList.toggle("hidden"));
  document.getElementById("btnDrawZone").addEventListener("click", () => { switchTab("radar"); setDrawMode(!state.drawMode); });
  document.getElementById("btnCancelDraw").addEventListener("click", () => setDrawMode(false));
  document.getElementById("btnNewZoneAlerts").addEventListener("click", () => { switchTab("radar"); setDrawMode(true); });
  document.getElementById("btnClearZones").addEventListener("click", clearAllZones);
  document.getElementById("btnClearZonesBanner").addEventListener("click", clearAllZones);

  function requestUserLocation(silent = false) {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      pos => {
        state.userPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        state.center = { ...state.userPos };
        map.setView([state.userPos.lat, state.userPos.lon], 11);
        drawRings();
        refresh();
      },
      err => { if (!silent) alert("Location unavailable: " + err.message); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }
  document.getElementById("btnLocate").addEventListener("click", () => requestUserLocation(false));

  document.querySelectorAll("[data-layer]").forEach(btn => btn.addEventListener("click", () => {
    const k = btn.dataset.layer;
    Object.values(baseLayers).forEach(l => map.removeLayer(l));
    baseLayers[k].addTo(map);
    state.baseLayer = k;
    document.querySelectorAll("[data-layer]").forEach(b => b.classList.toggle("active", b.dataset.layer === k));
  }));
  document.getElementById("toggleWeather").addEventListener("change", e => toggleWeatherLayer(e.target.checked));
  document.getElementById("toggleTowers").addEventListener("change", e => { state.showTowers = e.target.checked; drawTowers(); });
  document.getElementById("toggleAirspace").addEventListener("change", e => toggleAirspace(e.target.checked));
  document.getElementById("toggleRings").addEventListener("change", e => { state.showRings = e.target.checked; drawRings(); });
  document.getElementById("toggleLabels").addEventListener("change", e => { state.showLabels = e.target.checked; renderMapMarkers(); });
  const elCpaLayer = document.getElementById("toggleCpa");
  const elCpaAlerts = document.getElementById("toggleCpaAlerts");
  const elTcasVec = document.getElementById("toggleTcasVectors");
  elCpaLayer.checked = state.showCpa;
  elCpaAlerts.checked = state.showCpa;
  elTcasVec.checked = state.showTcas;
  const setCpaEnabled = (on) => {
    state.showCpa = on;
    elCpaLayer.checked = on;
    elCpaAlerts.checked = on;
    localStorage.setItem("skywatch_cpa_alerts", on ? "1" : "0");
    renderAtcOverlay(); checkAlerts(); renderAlerts();
  };
  elCpaLayer.addEventListener("change", e => setCpaEnabled(e.target.checked));
  elCpaAlerts.addEventListener("change", e => setCpaEnabled(e.target.checked));
  elTcasVec.addEventListener("change", e => {
    state.showTcas = e.target.checked;
    localStorage.setItem("skywatch_tcas_vectors", e.target.checked ? "1" : "0");
    renderAtcOverlay(); checkAlerts(); renderAlerts();
  });
  document.getElementById("toggleAtcScope").addEventListener("change", e => {
    state.atcScopeMode = e.target.checked;
    document.getElementById("map").classList.toggle("map-atc-scope", state.atcScopeMode);
    renderAtcOverlay(); checkAlerts(); renderAlerts();
  });
  document.getElementById("toggleApproachCones").addEventListener("change", e => { state.showApproachCones = e.target.checked; drawApproachCones(); });
  document.getElementById("toggleRareCircles").addEventListener("change", e => { state.showRareCircles = e.target.checked; renderRareCircles(); });
  document.getElementById("cpaPill").addEventListener("click", () => switchTab("alerts"));
  document.getElementById("btnJumpEmg").addEventListener("click", () => {
    if (state.emgHex) { switchTab("radar"); selectAircraft(state.emgHex); }
  });
  document.getElementById("btnAddWatch").addEventListener("click", () => {
    const inp = document.getElementById("watchInput");
    const val = inp.value.trim().toUpperCase();
    if (!val || state.watchlist.includes(val)) return;
    state.watchlist.push(val);
    localStorage.setItem("skywatch_watchlist", JSON.stringify(state.watchlist));
    inp.value = "";
    checkAlerts(); renderAll();
  });
  document.getElementById("watchInput").addEventListener("keydown", e => {
    if (e.key === "Enter") document.getElementById("btnAddWatch").click();
  });
  document.getElementById("radiusSlider").addEventListener("input", e => {
    state.radiusNm = Number(e.target.value); document.getElementById("radiusLabel").textContent = `${state.radiusNm} nm`;
  });
  document.getElementById("radiusSlider").addEventListener("change", refresh);



  document.getElementById("btnCloseDetail").addEventListener("click", closeDetailDrawer);
  document.getElementById("btnFollow").addEventListener("click", () => {
    if (!state.selectedHex) return;
    state.followHex = state.followHex === state.selectedHex ? null : state.selectedHex;
    document.getElementById("btnFollow").textContent = state.followHex ? "Following (Stop)" : "Follow on Map";
  });

  // Weather Radar controls
  document.getElementById("btnWxPlay").addEventListener("click", () => {
    wxPlaying = !wxPlaying;
    document.getElementById("btnWxPlay").textContent = wxPlaying ? "Pause" : "Play";
  });
  document.getElementById("wxSlider").addEventListener("input", e => showWxFrame(Number(e.target.value)));

  // METAR form
  document.getElementById("metarForm").addEventListener("submit", async e => {
    e.preventDefault();
    const icao = document.getElementById("metarIcao").value.trim().toUpperCase();
    const out = document.getElementById("metarResult");
    if (icao.length < 3) return;
    out.textContent = `Fetching METAR for ${icao}…`;
    try {
      const [metarArr, tafArr] = await Promise.all([
        fetchJsonCors(`https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icao)}&format=json`, 8000).catch(() => null),
        fetchJsonCors(`https://aviationweather.gov/api/data/taf?ids=${encodeURIComponent(icao)}&format=json`, 8000).catch(() => null),
      ]);
      const m = Array.isArray(metarArr) ? metarArr[0] : null;
      const t = Array.isArray(tafArr) ? tafArr[0] : null;
      if (!m) { out.textContent = `No METAR found for ${icao}.`; return; }
      const tafTxt = t?.rawTAF ? `\n\nTAF: ${t.rawTAF}` : "";
      out.textContent = `${m.icaoId} — ${m.name || ""}\nRAW: ${m.rawOb}\n\nTemp: ${m.temp ?? "—"}°C  |  Dew: ${m.dewp ?? "—"}°C\nWind: ${m.wdir ?? "—"}° @ ${m.wspd ?? "—"} kt\nVis:  ${m.visib ?? "—"} SM  |  Alt: ${m.altim ?? "—"} hPa\nFlight Cat: ${m.fltCat || "—"}${tafTxt}`;
    } catch { out.textContent = "Could not reach aviationweather.gov via relay."; }
  });

  // --- AIRMET / SIGMET Hazard Polygons & PIREPs Layer (AviationWeather.gov v4.0) ---
  async function toggleHazards(on) {
    state.showHazards = on;
    hazardGroup.clearLayers();
    if (!on || !window.SkyWatchWeather) return;
    const [sigs, pireps] = await Promise.all([
      window.SkyWatchWeather.fetchAirSigmets(fetchJsonCors),
      window.SkyWatchWeather.fetchPireps("KSMF", 200, fetchJsonCors),
    ]);
    if (!state.showHazards) return;
    for (const s of (sigs || []).slice(0, 40)) {
      const coords = Array.isArray(s.coords) ? s.coords.map(c => [Number(c.lat), Number(c.lon)]).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1])) : [];
      if (coords.length < 3) continue;
      const col = /CONV|TS|ICE/i.test(s.hazard || "") ? "#ef4444" : "#f59e0b";
      L.polygon(coords, { color: col, weight: 1.6, fillColor: col, fillOpacity: 0.14, dashArray: "5 4" })
        .bindPopup(`<strong>${s.airSigmetType || "SIGMET"}: ${s.hazard || "Hazard"}</strong><br/><span style="font-size:11px;">${s.rawAirSigmet || ""}</span>`)
        .addTo(hazardGroup);
    }
    for (const p of (pireps || []).slice(0, 35)) {
      const lat = Number(p.lat), lon = Number(p.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      L.circleMarker([lat, lon], { radius: 4.5, color: "#0f172a", weight: 1, fillColor: "#fbbf24", fillOpacity: 0.9 })
        .bindPopup(`<strong>PIREP</strong><br/><span style="font-family:monospace;font-size:11px;">${p.rawOb || ""}</span>`)
        .addTo(hazardGroup);
    }
  }

  // --- OpenAIP Airspace, Airports & NavAids Overlay ---
  async function toggleOpenAip(on) {
    state.showOpenAip = on;
    openAipGroup.clearLayers();
    if (!on || !window.SkyWatchOpenAIP) return;
    if (!window.SkyWatchOpenAIP.hasKey()) {
      document.getElementById("statusLine").textContent = "OpenAIP: add optional API key in ◫ Layers (gracefully disabled)";
      return;
    }
    const data = await window.SkyWatchOpenAIP.fetchOverlay(map.getBounds(), fetchJsonCors);
    if (!state.showOpenAip || !data.ok) return;
    for (const as of data.airspaces) {
      const geo = as.geometry;
      if (!geo) continue;
      const col = window.SkyWatchOpenAIP.colorForType(as.type);
      L.geoJSON(geo, { style: { color: col, weight: 1.3, fillColor: col, fillOpacity: 0.08 } })
        .bindPopup(`<strong>${as.name || "Airspace"}</strong>`)
        .addTo(openAipGroup);
    }
    for (const nav of data.navaids) {
      const coords = nav.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      L.circleMarker([coords[1], coords[0]], { radius: 4, color: "#38bdf8", weight: 1.5, fillColor: "#0f172a", fillOpacity: 0.9 })
        .bindPopup(`<strong>${nav.identifier || ""} — ${nav.name || "NavAid"}</strong><br/><span style="font-family:monospace;font-size:11px;">${nav.frequency?.value || ""} ${nav.frequency?.unit || ""}</span>`)
        .addTo(openAipGroup);
    }
  }

  function renderDarkContacts() {
    const el = document.getElementById("darkContactList");
    if (!el) return;
    if (!state.darkContacts.length && !state.matchedVoice.length) { el.innerHTML = ""; return; }
    const darkHtml = state.darkContacts.map(d => `
      <div class="alert-item" style="border-color:#f97316;">
        <div class="alert-item-head">
          <strong class="mono" style="color:#fdba74;">⚠ DARK: ${d.callsign}</strong>
          <span style="font-size:11px;color:#fdba74;">${d.freq || d.source}</span>
        </div>
        <div class="alert-item-meta">Uncorrelated / no active ADS-B track${d.text ? ` • "${d.text}"` : ""}</div>
      </div>`).join("");
    const okHtml = state.matchedVoice.map(m => `
      <div class="alert-item" style="border-color:#22c55e;">
        <div class="alert-item-head">
          <strong class="mono" style="color:#86efac;">✓ ${m.callsign}</strong>
          <span style="font-size:11px;color:#86efac;">Correlated</span>
        </div>
        <div class="alert-item-meta">Matched live ADS-B track${m.text ? ` • "${m.text}"` : ""}</div>
      </div>`).join("");
    el.innerHTML = darkHtml + okHtml;
  }

  document.getElementById("toggleHazards")?.addEventListener("change", e => toggleHazards(e.target.checked));
  document.getElementById("toggleOpenAip").addEventListener("change", e => toggleOpenAip(e.target.checked));
  document.getElementById("wxOpacitySlider").addEventListener("input", e => {
    const pct = Number(e.target.value);
    state.wxOpacity = pct / 100;
    document.getElementById("wxOpacityLabel").textContent = `${pct}%`;
    if (weatherLayer) weatherLayer.setOpacity(state.wxOpacity);
  });

  const openaipInp = document.getElementById("openaipKeyInput");
  if (openaipInp && window.SKYWATCH_CONFIG) {
    openaipInp.value = window.SKYWATCH_CONFIG.OPENAIP_API_KEY || "";
    openaipInp.addEventListener("change", e => {
      window.SKYWATCH_CONFIG.setOption("skywatch_openaip_key", "OPENAIP_API_KEY", e.target.value);
      if (state.showOpenAip) toggleOpenAip(true);
    });
  }
  const readsbInp = document.getElementById("readsbInput");
  if (readsbInp && window.SKYWATCH_CONFIG) {
    readsbInp.value = window.SKYWATCH_CONFIG.READSB_URL || "";
    readsbInp.addEventListener("change", e => {
      window.SKYWATCH_CONFIG.setOption("skywatch_readsb_url", "READSB_URL", e.target.value);
    });
  }

  document.getElementById("btnCorrelateVoice").addEventListener("click", () => {
    const raw = (document.getElementById("voiceTranscriptInput").value || "").trim();
    if (!raw || !window.SkyWatchComms) return;
    let entries = [];
    try {
      const parsed = JSON.parse(raw);
      entries = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      entries = raw.split(/[,;\r\n]+/).map(s => s.trim()).filter(Boolean);
    }
    const res = window.SkyWatchComms.correlateVoiceTranscript(entries, state.aircraft);
    state.darkContacts = res.dark;
    state.matchedVoice = res.matched;
    renderDarkContacts();
  });
  document.getElementById("btnClearDark").addEventListener("click", () => {
    state.darkContacts = []; state.matchedVoice = [];
    document.getElementById("voiceTranscriptInput").value = "";
    renderDarkContacts();
  });

  // Auto-poll & cull when panning/zooming to a new area (e.g. Eureka, SF, etc.)
  map.on("moveend", () => {
    drawRings();
    drawTowers();
    if (state.followHex) return;
    const vc = getViewCenter();
    const movedNm = lastPolledCenter ? haversineNm(lastPolledCenter.lat, lastPolledCenter.lon, vc.lat, vc.lon) : 999;
    renderAll();
    if (movedNm >= 8) {
      clearTimeout(panTimer);
      panTimer = setTimeout(() => {
        if (state.feed === "demo") refresh();
        else refresh();
      }, 900);
    }
  });

  // Boot
  drawRings();
  drawTowers();
  loadAirportDatabase();
  startPolling();
  requestUserLocation(true);
  requestAnimationFrame(tickInterpolation);
})();
