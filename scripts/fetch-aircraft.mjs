import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const CENTER = { lat: -6.104, lon: 106.886 };
const RADIUS_NM = 100;
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "aircraft.json");

const ENDPOINT = `https://api.adsb.lol/v2/point/${CENTER.lat}/${CENTER.lon}/${RADIUS_NM}`;

function clean(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function round(value, digits = 1) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function readExisting() {
  try {
    return await readFile(OUT, "utf8");
  } catch {
    return null;
  }
}

async function main() {
  let payload;

  try {
    const response = await fetch(ENDPOINT, {
      headers: {
        accept: "application/json",
        "user-agent": "radar-nusantara/1.0 (+https://github.com/ERGUS457)",
      },
      signal: AbortSignal.timeout(25000),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    const seen = new Set();

    const aircraft = (Array.isArray(data.ac) ? data.ac : [])
      .filter((plane) => Number.isFinite(plane.lat) && Number.isFinite(plane.lon))
      .filter((plane) => {
        const key = plane.hex || `${plane.lat},${plane.lon}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((plane) => ({
        hex: clean(plane.hex),
        flight: clean(plane.flight),
        reg: clean(plane.r),
        type: clean(plane.t),
        lat: round(plane.lat, 5),
        lon: round(plane.lon, 5),
        alt: typeof plane.alt_baro === "number" ? Math.round(plane.alt_baro) : null,
        gs: round(plane.gs, 1),
        track: round(plane.track, 1),
      }));

    payload = {
      generated: new Date().toISOString(),
      source: "adsb.lol",
      center: [CENTER.lat, CENTER.lon],
      radius_nm: RADIUS_NM,
      count: aircraft.length,
      aircraft,
    };

    console.log(`[adsb] ${aircraft.length} pesawat dalam ${RADIUS_NM} NM`);
  } catch (error) {
    console.warn(`[adsb] refresh gagal: ${error.message}`);
    const existing = await readExisting();
    if (existing) {
      console.warn("[adsb] snapshot lama dipertahankan");
      return;
    }

    payload = {
      generated: new Date(0).toISOString(),
      source: "none",
      center: [CENTER.lat, CENTER.lon],
      radius_nm: RADIUS_NM,
      count: 0,
      aircraft: [],
    };
  }

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`[adsb] ditulis ke ${OUT}`);
}

await main();
