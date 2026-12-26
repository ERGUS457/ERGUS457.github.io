// Local equirectangular projection in nautical miles.
// Good enough for a 20-80 NM scope around a fixed centre.

export function norm360(deg) {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

export function project(lat, lon, lat0, lon0) {
  const east = (lon - lon0) * 60 * Math.cos((lat0 * Math.PI) / 180);
  const north = (lat - lat0) * 60;
  return { east, north };
}

export function distanceNm(point) {
  return Math.hypot(point.east, point.north);
}

export function bearingDeg(point) {
  return norm360((Math.atan2(point.east, point.north) * 180) / Math.PI);
}

export function offsetLatLon(lat, lon, eastNm, northNm) {
  const nextLat = lat + northNm / 60;
  const nextLon = lon + eastNm / (60 * Math.cos((lat * Math.PI) / 180));
  return { lat: nextLat, lon: nextLon };
}

export function advance(lat, lon, headingDeg, speedKt, hours) {
  const rad = (headingDeg * Math.PI) / 180;
  return offsetLatLon(
    lat,
    lon,
    Math.sin(rad) * speedKt * hours,
    Math.cos(rad) * speedKt * hours
  );
}

export function pad3(value) {
  const n = ((Math.round(value) % 360) + 360) % 360;
  return String(n).padStart(3, "0");
}
