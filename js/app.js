import {
  project,
  distanceNm,
  bearingDeg,
  advance,
  norm360,
  pad3,
} from "./geo.js";

const CENTER = { lat: -6.104, lon: 106.886, label: "Tanjung Priok" };
const SWEEP_RPM = 10;
const TIME_SCALE = 1.4;
const LIVE_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const LIST_LIMIT = 14;

const state = {
  range: 40,
  filter: "all",
  view: "radar",
  paused: false,
  selected: null,
  hovered: null,
  sweep: 25,
  ships: [],
  simAir: [],
  live: [],
  liveMeta: null,
  liveWanted: true,
  reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
  hits: new Map(),
  prev: performance.now(),
  lastLiveFetch: 0,
  lastMapSync: 0,
  leaflet: null,
  markerLayer: null,
  rangeCircle: null,
  centerDot: null,
  markers: new Map(),
};

const el = {
  canvas: document.getElementById("radar"),
  stage: document.getElementById("stage"),
  clock: document.getElementById("clock"),
  status: document.getElementById("linkStatus"),
  liveBtn: document.getElementById("liveBtn"),
  pauseBtn: document.getElementById("pauseBtn"),
  range: document.getElementById("range"),
  rangeOut: document.getElementById("rangeOut"),
  roRange: document.getElementById("roRange"),
  roTracks: document.getElementById("roTracks"),
  dataAge: document.getElementById("dataAge"),
  list: document.getElementById("list"),
  count: document.getElementById("count"),
  dName: document.getElementById("dName"),
  dSub: document.getElementById("dSub"),
  dDist: document.getElementById("dDist"),
  dBear: document.getElementById("dBear"),
  dSpeed: document.getElementById("dSpeed"),
  dHead: document.getElementById("dHead"),
  dAlt: document.getElementById("dAlt"),
  dSource: document.getElementById("dSource"),
  centerLabel: document.getElementById("centerLabel"),
  map: document.getElementById("map"),
  filters: [...document.querySelectorAll("[data-filter]")],
  viewButtons: [...document.querySelectorAll("[data-view]")],
};

const ctx = el.canvas.getContext("2d");

const rootStyle = getComputedStyle(document.documentElement);
const T = {
  ship: rootStyle.getPropertyValue("--ship").trim(),
  air: rootStyle.getPropertyValue("--air").trim(),
  accent: rootStyle.getPropertyValue("--accent").trim(),
  text: rootStyle.getPropertyValue("--text").trim(),
  muted: rootStyle.getPropertyValue("--muted").trim(),
  faint: rootStyle.getPropertyValue("--faint").trim(),
  grid: rootStyle.getPropertyValue("--grid").trim(),
  gridStrong: rootStyle.getPropertyValue("--grid-strong").trim(),
  mono: rootStyle.getPropertyValue("--font-mono").trim(),
  display: rootStyle.getPropertyValue("--font-display").trim(),
};

function rgb(hex) {
  const raw = hex.replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function alpha(hex, a) {
  const { r, g, b } = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SHIP_NAMES = [
  "MV Samudra 7",
  "KM Nusantara",
  "TB Bina Laut",
  "MV Karya 88",
  "SPOB Aman",
  "KM Bahari 3",
  "MV Tanjung 12",
  "KM Sriwijaya",
  "MT Pertamina 4",
  "KM Laut Biru",
  "MV Garuda 9",
  "KM Semarang",
  "TB Samudra Jaya",
  "KM Kepulauan",
  "MV Cakrawala",
  "KM Pelabuhan",
];

const SHIP_TYPES = [
  "Cargo",
  "Tanker",
  "Tug",
  "Passenger",
  "Fishing",
  "Bulk carrier",
  "Container",
];

const AIR_NAMES = [
  "GA-412",
  "QZ-531",
  "JT-610",
  "ID-7120",
  "SQ-956",
  "MH-721",
  "CX-797",
  "TR-288",
  "AK-352",
  "CI-761",
  "PR-536",
  "NH-871",
];

const AIR_TYPES = ["B738", "A320", "B39M", "A339", "AT76", "B77W", "A333"];

function buildSimTraffic() {
  const rand = mulberry32(20261206);
  const spread = 0.72;

  state.ships = SHIP_NAMES.map((name, i) => {
    const lat = CENTER.lat + (rand() - 0.5) * spread;
    const lon = CENTER.lon + (rand() - 0.5) * spread;
    return {
      id: `ship-${i}`,
      kind: "ship",
      name,
      type: SHIP_TYPES[i % SHIP_TYPES.length],
      flag: "ID",
      lat,
      lon,
      heading: rand() * 360,
      speed: 6 + rand() * 12,
      turn: (rand() - 0.5) * 1.6,
      alt: 0,
      source: "sim",
      mobile: true,
      trail: [{ lat, lon }],
    };
  });

  state.simAir = AIR_NAMES.map((name, i) => {
    const lat = CENTER.lat + (rand() - 0.5) * 1.15;
    const lon = CENTER.lon + (rand() - 0.5) * 1.15;
    return {
      id: `air-${i}`,
      kind: "air",
      name,
      type: AIR_TYPES[i % AIR_TYPES.length],
      flag: "ID",
      lat,
      lon,
      heading: rand() * 360,
      speed: 220 + rand() * 260,
      turn: (rand() - 0.5) * 2.2,
      alt: 8000 + rand() * 30000,
      source: "sim",
      mobile: true,
      trail: [{ lat, lon }],
    };
  });
}

function activeContacts() {
  const air = state.live.length ? state.live : state.simAir;
  if (state.filter === "ship") return state.ships;
  if (state.filter === "air") return air;
  return [...state.ships, ...air];
}

function findActive(id) {
  return activeContacts().find((c) => c.id === id) || null;
}

function inRange(contact) {
  const p = project(contact.lat, contact.lon, CENTER.lat, CENTER.lon);
  return distanceNm(p) <= state.range;
}

function kindLabel(contact) {
  return contact.kind === "air" ? "Pesawat" : "Kapal";
}

function ageMs() {
  return state.liveMeta ? Math.max(0, Date.now() - state.liveMeta.generated) : null;
}

function ageText(ms) {
  if (ms === null) return "tidak tersedia";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "baru saja";
  if (minutes < 60) return `${minutes} mnt lalu`;
  const hours = Math.floor(minutes / 60);
  return `${hours} jam lalu`;
}

function setStatus(kind) {
  el.status.dataset.state = kind;
  el.status.textContent =
    kind === "live" ? "ADS-B live" : kind === "stale" ? "ADS-B arsip" : "Simulasi";
}

function applySnapshot(payload) {
  const generated = Date.parse(payload.generated);
  if (!Number.isFinite(generated)) throw new Error("snapshot tanpa waktu");
  const age = Math.max(0, Date.now() - generated);
  if (age > LIVE_MAX_AGE_MS) {
    state.live = [];
    state.liveMeta = { generated, count: 0 };
    setStatus("sim");
    return;
  }

  const ageHours = Math.min(age / 3600000, 1.5);
  state.live = (payload.aircraft || [])
    .filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lon))
    .map((a) => {
      const moved = advance(a.lat, a.lon, a.track || 0, a.gs || 0, ageHours);
      return {
        id: `live-${a.hex || a.flight || Math.random().toString(16).slice(2)}`,
        kind: "air",
        name: (a.flight || a.reg || a.hex || "TANPA NAMA").trim(),
        type: (a.type || "…").trim(),
        flag: "…",
        lat: moved.lat,
        lon: moved.lon,
        heading: a.track || 0,
        speed: a.gs || 0,
        turn: 0,
        alt: Number.isFinite(a.alt) ? a.alt : 0,
        source: "live",
        mobile: true,
        trail: [],
      };
    });

  state.liveMeta = { generated, count: state.live.length };
  setStatus(age > 45 * 60000 ? "stale" : "live");
}

async function refreshLive() {
  if (!state.liveWanted) return;
  state.lastLiveFetch = Date.now();
  try {
    const res = await fetch(`data/aircraft.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    applySnapshot(payload);
  } catch (error) {
    if (!state.live.length) setStatus("sim");
    el.dataAge.textContent = "Sumber: simulasi (ADS-B tidak terbaca)";
  }
}

/* ---------- simulation ---------- */

function moveContacts(dtSec) {
  const hours = (dtSec / 3600) * TIME_SCALE;
  const all = [...state.ships, ...state.simAir, ...state.live];
  for (const c of all) {
    if (!c.mobile) continue;
    const next = advance(c.lat, c.lon, c.heading, c.speed, hours);
    c.lat = next.lat;
    c.lon = next.lon;
    c.heading = norm360(c.heading + (c.turn || 0) * dtSec);

    if (c.id.startsWith("ship-")) {
      const p = project(c.lat, c.lon, CENTER.lat, CENTER.lon);
      if (distanceNm(p) > 34) {
        const back = bearingDeg(p);
        c.heading = norm360(back + 180 + (Math.random() - 0.5) * 40);
      }
    }

    if (c.trail) {
      c.trail.push({ lat: c.lat, lon: c.lon });
      if (c.trail.length > 12) c.trail.shift();
    }
  }
}

/* ---------- canvas ---------- */

let cssW = 0;
let cssH = 0;
let dpr = 1;

function resize() {
  const rect = el.stage.getBoundingClientRect();
  cssW = Math.max(1, rect.width);
  cssH = Math.max(1, rect.height);
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  el.canvas.width = Math.round(cssW * dpr);
  el.canvas.height = Math.round(cssH * dpr);
  el.canvas.style.width = `${cssW}px`;
  el.canvas.style.height = `${cssH}px`;
}

function drawGrid(cx, cy, R) {
  ctx.save();
  ctx.lineWidth = 1;

  ctx.strokeStyle = T.grid;
  ctx.beginPath();
  ctx.moveTo(cx - R, cy);
  ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R);
  ctx.lineTo(cx, cy + R);
  ctx.stroke();

  for (let i = 1; i <= 4; i += 1) {
    const r = (R * i) / 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = i === 4 ? T.gridStrong : T.grid;
    ctx.lineWidth = i === 4 ? 1.4 : 1;
    ctx.stroke();

    ctx.font = `10px ${T.mono}`;
    ctx.fillStyle = alpha(T.muted, 0.6);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(String(Math.round((state.range * i) / 4)), cx + 6, cy - r);
  }

  for (let deg = 0; deg < 360; deg += 10) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const long = deg % 30 === 0;
    const inner = R - (long ? 13 : 7);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
    ctx.lineTo(cx + Math.cos(rad) * R, cy + Math.sin(rad) * R);
    ctx.strokeStyle = long ? T.gridStrong : T.grid;
    ctx.stroke();
  }

  ctx.font = `11px ${T.mono}`;
  ctx.fillStyle = alpha(T.muted, 0.9);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("N", cx, cy - R + 22);
  ctx.fillText("S", cx, cy + R - 20);
  ctx.fillText("E", cx + R - 20, cy);
  ctx.fillText("W", cx - R + 20, cy);

  ctx.restore();
}

function drawSweep(cx, cy, R) {
  const base = ((state.sweep - 90) * Math.PI) / 180;
  const trail = (78 * Math.PI) / 180;
  const steps = 34;

  for (let i = 0; i < steps; i += 1) {
    const a1 = base - (i / steps) * trail;
    const a2 = base - ((i + 1) / steps) * trail;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, a2, a1);
    ctx.closePath();
    ctx.fillStyle = alpha(T.accent, 0.055 * (1 - i / steps));
    ctx.fill();
  }

  ctx.save();
  ctx.strokeStyle = alpha(T.accent, 0.75);
  ctx.lineWidth = 1.6;
  ctx.shadowColor = alpha(T.accent, 0.55);
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(base) * R, cy + Math.sin(base) * R);
  ctx.stroke();
  ctx.restore();
}

function drawTrail(contact, cx, cy, R, color, strength) {
  if (!contact.trail || contact.trail.length < 2) {
    if (contact.kind === "air" && contact.speed) {
      const rad = (contact.heading * Math.PI) / 180;
      const length = Math.min(20, 6 + contact.speed * 0.025);
      const p = project(contact.lat, contact.lon, CENTER.lat, CENTER.lon);
      const x = cx + (p.east / state.range) * R;
      const y = cy - (p.north / state.range) * R;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - Math.sin(rad) * length, y + Math.cos(rad) * length);
      ctx.strokeStyle = alpha(color, 0.28 * strength);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    return;
  }

  ctx.beginPath();
  contact.trail.forEach((point, index) => {
    const p = project(point.lat, point.lon, CENTER.lat, CENTER.lon);
    const x = cx + (p.east / state.range) * R;
    const y = cy - (p.north / state.range) * R;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = alpha(color, 0.22 * strength);
  ctx.lineWidth = 1;
  ctx.stroke();
}

function contactXY(contact, cx, cy, R) {
  const p = project(contact.lat, contact.lon, CENTER.lat, CENTER.lon);
  return {
    x: cx + (p.east / state.range) * R,
    y: cy - (p.north / state.range) * R,
    distance: distanceNm(p),
    bearing: bearingDeg(p),
  };
}

function drawGlyph(contact, x, y, strength) {
  const color = contact.kind === "air" ? T.air : T.ship;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((contact.heading * Math.PI) / 180);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.5 + 0.5 * strength;

  if (contact.kind === "air") {
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(4.2, -1.5);
    ctx.lineTo(4.2, 3);
    ctx.lineTo(0, 5.5);
    ctx.lineTo(-4.2, 3);
    ctx.lineTo(-4.2, -1.5);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawLabel(contact, x, y, strength, selected) {
  const padX = 5;
  const text = selected ? contact.name : contact.name;
  ctx.font = `${selected ? 11 : 10}px ${T.mono}`;
  const width = ctx.measureText(text).width + padX * 2;
  const height = selected ? 20 : 16;
  const bx = Math.min(Math.max(x + 9, 4), cssW - width - 4);
  const by = Math.min(Math.max(y - height - 6, 4), cssH - height - 4);

  ctx.fillStyle = selected ? alpha(T.accent, 0.14) : alpha(T.text, 0.06);
  ctx.beginPath();
  ctx.roundRect(bx, by, width, height, 5);
  ctx.fill();

  if (selected) {
    ctx.strokeStyle = alpha(T.accent, 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.fillStyle = selected ? T.accent : alpha(T.text, 0.45 + strength * 0.35);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + padX, by + height / 2 + 0.5);
}

function drawContact(entry, cx, cy, R) {
  const { contact, x, y, distance, bearing } = entry;
  const color = contact.kind === "air" ? T.air : T.ship;
  const diff = norm360(state.sweep - bearing);
  const strength = state.paused || state.reduced ? 0.9 : Math.max(0.32, 1 - diff / 120);

  drawTrail(contact, cx, cy, R, color, strength);

  if (contact.id === state.selected) {
    ctx.save();
    ctx.strokeStyle = alpha(T.accent, 0.85);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x - 19, y);
    ctx.lineTo(x - 13, y);
    ctx.moveTo(x + 13, y);
    ctx.lineTo(x + 19, y);
    ctx.moveTo(x, y - 19);
    ctx.lineTo(x, y - 13);
    ctx.moveTo(x, y + 13);
    ctx.lineTo(x, y + 19);
    ctx.stroke();
    ctx.restore();
  }

  drawGlyph(contact, x, y, strength);

  const showLabel =
    contact.id === state.selected ||
    contact.id === state.hovered ||
    distance < state.range * 0.45;

  if (showLabel) {
    drawLabel(contact, x, y, strength, contact.id === state.selected);
  }

  state.hits.set(contact.id, { x, y });
}

function drawCenter(cx, cy) {
  ctx.fillStyle = alpha(T.accent, 0.9);
  ctx.beginPath();
  ctx.arc(cx, cy, 2.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `9px ${T.mono}`;
  ctx.fillStyle = alpha(T.muted, 0.75);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("TJK", cx, cy + 7);
}

function draw() {
  if (!cssW || !cssH) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const cx = cssW / 2;
  const cy = cssH / 2;
  const R = Math.max(30, Math.min(cssW, cssH) / 2 - 30);

  state.hits.clear();
  drawGrid(cx, cy, R);
  drawSweep(cx, cy, R);

  const entries = activeContacts()
    .map((contact) => ({ contact, ...contactXY(contact, cx, cy, R) }))
    .filter((entry) => entry.distance <= state.range * 1.02)
    .sort((a, b) => b.distance - a.distance);

  for (const entry of entries) drawContact(entry, cx, cy, R);
  drawCenter(cx, cy);
}

/* ---------- map view ---------- */

const LEAFLET_VERSION = "1.9.4";
const LEAFLET_CSS = `https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist/leaflet.css`;
const LEAFLET_JS = `https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist/leaflet.js`;
let leafletPromise = null;

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = LEAFLET_CSS;
    css.crossOrigin = "";
    document.head.append(css);

    const script = document.createElement("script");
    script.src = LEAFLET_JS;
    script.async = true;
    script.crossOrigin = "";
    script.onload = () => {
      if (window.L) resolve(window.L);
      else reject(new Error("Leaflet tidak tersedia"));
    };
    script.onerror = () => reject(new Error("Leaflet gagal dimuat"));
    document.head.append(script);
  });

  return leafletPromise;
}

function initMap(L) {
  if (state.leaflet) return;

  state.leaflet = L.map(el.map, {
    center: [CENTER.lat, CENTER.lon],
    zoom: 10,
    zoomControl: false,
    attributionControl: false,
    minZoom: 6,
    maxZoom: 15,
    zoomAnimation: !state.reduced,
    fadeAnimation: !state.reduced,
    markerZoomAnimation: !state.reduced,
    worldCopyJump: true,
  });

  L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
    subdomains: "abcd",
    maxZoom: 19,
    detectRetina: true,
  }).addTo(state.leaflet);

  state.rangeCircle = L.circle([CENTER.lat, CENTER.lon], {
    radius: state.range * 1852,
    color: T.accent,
    weight: 1,
    opacity: 0.55,
    fill: false,
    dashArray: "5 7",
    interactive: false,
  }).addTo(state.leaflet);

  state.centerDot = L.circleMarker([CENTER.lat, CENTER.lon], {
    radius: 4,
    color: T.accent,
    weight: 2,
    fillColor: T.accent,
    fillOpacity: 1,
    interactive: false,
  }).addTo(state.leaflet);

  state.markerLayer = L.layerGroup().addTo(state.leaflet);
}

function fitMap() {
  if (!state.leaflet || state.view !== "map") return;
  state.leaflet.fitBounds(state.rangeCircle.getBounds(), {
    padding: [24, 24],
    animate: !state.reduced,
  });
}

function syncMap(force = false) {
  if (!state.leaflet || state.view !== "map") return;
  const L = window.L;
  const entries = activeContacts().filter(inRange);
  const seen = new Set();

  for (const contact of entries) {
    seen.add(contact.id);
    const color = contact.kind === "air" ? T.air : T.ship;
    let marker = state.markers.get(contact.id);

    if (!marker) {
      marker = L.circleMarker([contact.lat, contact.lon], {
        radius: 5,
        color,
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.85,
      }).addTo(state.markerLayer);

      const label = document.createElement("span");
      label.textContent = contact.name;
      marker.bindTooltip(label, {
        direction: "top",
        offset: [0, -6],
        className: "map-tip",
      });
      marker.on("click", () => select(contact.id));
      state.markers.set(contact.id, marker);
    }

    marker.setLatLng([contact.lat, contact.lon]);
    const selected = contact.id === state.selected;
    marker.setStyle({
      color,
      fillColor: color,
      weight: selected ? 2.5 : 1.5,
      fillOpacity: selected ? 1 : 0.85,
    });
    marker.setRadius(selected ? 8 : 5);
  }

  for (const [id, marker] of state.markers) {
    if (!seen.has(id)) {
      marker.remove();
      state.markers.delete(id);
    }
  }

  if (force) state.leaflet.invalidateSize();
}

async function showMap() {
  try {
    const L = await loadLeaflet();
    if (state.view !== "map") return;
    if (!state.leaflet) el.map.replaceChildren();
    initMap(L);
    syncMap(true);
    fitMap();
    window.setTimeout(() => {
      if (state.leaflet) state.leaflet.invalidateSize();
    }, 280);
  } catch {
    leafletPromise = null;
    el.map.innerHTML =
      '<p class="map-fallback">Peta tidak bisa dimuat. Periksa koneksi lalu pilih Peta lagi.</p>';
  }
}

function setView(view) {
  state.view = view;
  const isMap = view === "map";

  for (const button of el.viewButtons) {
    const on = button.dataset.view === view;
    button.classList.toggle("is-on", on);
    button.setAttribute("aria-pressed", String(on));
  }

  el.stage.classList.toggle("is-map", isMap);
  el.canvas.hidden = isMap;
  el.map.hidden = !isMap;
  state.hovered = null;

  if (isMap) {
    showMap();
  } else if (state.leaflet) {
    resize();
  }
}

/* ---------- DOM panels ---------- */

let lastListSig = "";

function renderList() {
  const entries = activeContacts()
    .filter(inRange)
    .map((contact) => ({ contact, ...contactXY(contact, 0, 0, 1) }))
    .sort((a, b) => a.distance - b.distance);

  el.count.textContent = String(entries.length);
  el.roTracks.textContent = String(entries.length);

  const shown = entries.slice(0, LIST_LIMIT);
  const signature = `${state.filter}|${shown
    .map((e) => `${e.contact.id}:${e.contact.name}:${e.distance.toFixed(1)}`)
    .join("|")}`;
  if (signature === lastListSig) return;
  lastListSig = signature;

  const focused = document.activeElement?.closest?.(".contact")?.dataset.id;

  const items = shown.map(({ contact, distance, bearing }) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "contact";
    btn.dataset.id = contact.id;
    btn.setAttribute("aria-current", contact.id === state.selected ? "true" : "false");
    btn.setAttribute("aria-label", `${contact.name}, ${kindLabel(contact)}, ${distance.toFixed(1)} mil laut, bearing ${pad3(bearing)} derajat`);

    const glyph = document.createElement("span");
    glyph.className = "contact-glyph";
    glyph.dataset.kind = contact.kind;
    glyph.setAttribute("aria-hidden", "true");

    const main = document.createElement("span");
    const name = document.createElement("span");
    name.className = "contact-name";
    name.textContent = contact.name;
    const meta = document.createElement("span");
    meta.className = "contact-meta";
    meta.textContent = `${kindLabel(contact)} · ${distance.toFixed(1)} NM`;
    main.append(name, meta);

    const brg = document.createElement("span");
    brg.className = "contact-brg";
    brg.textContent = `${pad3(bearing)}°`;

    btn.append(glyph, main, brg);
    li.append(btn);
    return li;
  });

  el.list.replaceChildren(...items);

  if (focused) {
    el.list.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
}

function renderDetail() {
  const contact = state.selected ? findActive(state.selected) : null;

  if (!contact) {
    el.dName.textContent = "Belum ada kontak";
    el.dSub.textContent = "Klik blip di radar atau pilih dari daftar.";
    el.dDist.textContent = "…";
    el.dBear.textContent = "…";
    el.dSpeed.textContent = "…";
    el.dHead.textContent = "…";
    el.dAlt.textContent = "…";
    el.dSource.textContent = "Sumber: —";
    return;
  }

  const { distance, bearing } = contactXY(contact, 0, 0, 1);
  el.dName.textContent = contact.name;
  el.dSub.textContent = `${kindLabel(contact)} · ${contact.type || "…"} · ${
    contact.source === "live" ? "ADS-B" : "Simulasi"
  }`;
  el.dDist.textContent = `${distance.toFixed(1)} NM`;
  el.dBear.textContent = `${pad3(bearing)}°`;
  el.dSpeed.textContent = `${Math.round(contact.speed)} kt`;
  el.dHead.textContent = `${pad3(contact.heading)}°`;
  el.dAlt.textContent =
    contact.kind === "air" && contact.alt
      ? `${Math.round(contact.alt).toLocaleString("id-ID")} ft`
      : "…";
  el.dSource.textContent =
    contact.source === "live"
      ? `Sumber: snapshot ADS-B · ${ageText(ageMs())}`
      : "Sumber: simulasi lokal";
}

function renderStatusLine() {
  const age = ageMs();
  if (state.live.length && age !== null) {
    const label = age > 45 * 60000 ? "arsip" : "snapshot";
    el.dataAge.textContent = `ADS-B ${label} · ${ageText(age)} · ${state.live.length} pesawat`;
  } else {
    el.dataAge.textContent = "Sumber: simulasi lokal";
  }
}

/* ---------- interactions ---------- */

function select(id) {
  state.selected = id;
  lastListSig = "";
  renderList();
  renderDetail();
  syncMap();
}

function hitTest(clientX, clientY) {
  const rect = el.canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  let best = null;
  let bestDistance = 18;
  for (const [id, point] of state.hits) {
    const d = Math.hypot(point.x - x, point.y - y);
    if (d < bestDistance) {
      best = id;
      bestDistance = d;
    }
  }
  return best;
}

el.canvas.addEventListener("pointerdown", (event) => {
  const id = hitTest(event.clientX, event.clientY);
  if (id) select(id);
});

el.canvas.addEventListener("pointermove", (event) => {
  const id = hitTest(event.clientX, event.clientY);
  state.hovered = id;
  el.canvas.style.cursor = id ? "pointer" : "crosshair";
});

el.canvas.addEventListener("pointerleave", () => {
  state.hovered = null;
});

el.list.addEventListener("click", (event) => {
  const button = event.target.closest(".contact");
  if (!button) return;
  select(button.dataset.id);
});

for (const button of el.filters) {
  button.addEventListener("click", () => {
    state.filter = button.dataset.filter;
    for (const other of el.filters) {
      const on = other === button;
      other.classList.toggle("is-on", on);
      other.setAttribute("aria-pressed", String(on));
    }
    lastListSig = "";
    renderList();
    syncMap();
  });
}

for (const button of el.viewButtons) {
  button.addEventListener("click", () => setView(button.dataset.view));
}

el.range.addEventListener("input", () => {
  state.range = Number(el.range.value);
  el.rangeOut.textContent = `${state.range} NM`;
  el.roRange.textContent = String(state.range);
  lastListSig = "";
  renderList();

  if (state.leaflet) {
    state.rangeCircle.setRadius(state.range * 1852);
    if (state.view === "map") {
      syncMap();
      fitMap();
    }
  }
});

el.pauseBtn.addEventListener("click", () => {
  state.paused = !state.paused;
  el.pauseBtn.setAttribute("aria-pressed", String(state.paused));
  el.pauseBtn.textContent = state.paused ? "Lanjut" : "Jeda";
});

el.liveBtn.addEventListener("click", () => {
  state.liveWanted = !state.liveWanted;
  el.liveBtn.setAttribute("aria-pressed", String(state.liveWanted));
  if (state.liveWanted) {
    refreshLive();
  } else {
    state.live = [];
    state.liveMeta = null;
    setStatus("sim");
    lastListSig = "";
    renderList();
    renderDetail();
    syncMap();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    state.selected = null;
    lastListSig = "";
    renderList();
    renderDetail();
    syncMap();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.liveWanted) {
    if (Date.now() - state.lastLiveFetch > 60000) refreshLive();
  }
});

if (matchMedia("(prefers-reduced-motion: reduce)").addEventListener) {
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", (event) => {
    state.reduced = event.matches;
  });
}

/* ---------- boot ---------- */

function tickClock() {
  const now = new Date();
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  const ss = String(now.getUTCSeconds()).padStart(2, "0");
  el.clock.textContent = `${hh}:${mm}:${ss} UTC`;
}

let lastListAt = 0;
let lastDetailAt = 0;
let lastStatusAt = 0;

function frame(now) {
  const dt = Math.min((now - state.prev) / 1000, 0.12);
  state.prev = now;

  if (!state.paused) {
    moveContacts(dt);
    if (!state.reduced) state.sweep = norm360(state.sweep + dt * SWEEP_RPM * 6);
  }

  if (state.view === "radar") draw();

  if (state.view === "map" && now - state.lastMapSync > 900) {
    state.lastMapSync = now;
    syncMap();
  }

  if (now - lastListAt > 900) {
    lastListAt = now;
    renderList();
  }
  if (now - lastDetailAt > 240) {
    lastDetailAt = now;
    renderDetail();
  }
  if (now - lastStatusAt > 1000) {
    lastStatusAt = now;
    renderStatusLine();
    tickClock();
  }

  requestAnimationFrame(frame);
}

function boot() {
  buildSimTraffic();
  el.centerLabel.textContent = `${Math.abs(CENTER.lat).toFixed(3)}°S ${CENTER.lon.toFixed(3)}°E`;
  el.roRange.textContent = String(state.range);
  el.rangeOut.textContent = `${state.range} NM`;
  el.liveBtn.setAttribute("aria-pressed", "true");

  resize();
  new ResizeObserver(resize).observe(el.stage);

  renderList();
  renderDetail();
  renderStatusLine();
  tickClock();
  setStatus("sim");

  const params = new URLSearchParams(window.location.search);
  if (params.get("view") === "map" || window.location.hash === "#peta") {
    setView("map");
  }

  refreshLive();
  setInterval(() => {
    if (state.liveWanted && document.visibilityState === "visible") refreshLive();
  }, 5 * 60 * 1000);

  requestAnimationFrame(frame);
}

boot();
