import test from "node:test";
import assert from "node:assert/strict";

import {
  norm360,
  project,
  distanceNm,
  bearingDeg,
  offsetLatLon,
  advance,
  pad3,
} from "../js/geo.js";

const near = (actual, expected, tolerance = 1e-6) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`
  );
};

test("norm360 wraps negative and overflowing angles", () => {
  near(norm360(-10), 350);
  near(norm360(370), 10);
  near(norm360(0), 0);
});

test("one degree of latitude is 60 nautical miles", () => {
  const point = project(1, 0, 0, 0);
  near(point.north, 60);
  near(point.east, 0);
  near(distanceNm(point), 60);
});

test("one degree of longitude shrinks with latitude", () => {
  const point = project(0, 1, 0, 0);
  near(point.east, 60);
  const atSixty = project(60, 1, 60, 0);
  near(atSixty.east, 30, 1e-9);
});

test("bearing is measured clockwise from north", () => {
  near(bearingDeg({ east: 0, north: 10 }), 0);
  near(bearingDeg({ east: 10, north: 0 }), 90);
  near(bearingDeg({ east: 0, north: -10 }), 180);
  near(bearingDeg({ east: -10, north: 0 }), 270);
});

test("offset and advance agree for due east travel", () => {
  const direct = offsetLatLon(0, 0, 30, 0);
  const moved = advance(0, 0, 90, 30, 1);
  near(moved.lat, direct.lat);
  near(moved.lon, direct.lon);
  near(moved.lon, 0.5);
});

test("advance moves north at heading zero", () => {
  const moved = advance(0, 0, 0, 60, 1);
  near(moved.lat, 1);
  near(moved.lon, 0);
});

test("pad3 produces a three digit bearing", () => {
  assert.equal(pad3(4), "004");
  assert.equal(pad3(359.6), "000");
  assert.equal(pad3(-1), "359");
});
