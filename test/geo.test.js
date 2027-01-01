// Ausführen: node --test
const test = require("node:test");
const assert = require("node:assert");
const Geo = require("../geo.js");

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);

test("ein Breitengrad ist rund 111,2 km lang", () => {
  near(Geo.distance({ lat: 47, lng: 13 }, { lat: 48, lng: 13 }), 111195, 5);
});
test("Gleitzahl und Winkel", () => {
  const g = Geo.glide(8000, 2000, 1000);
  assert.equal(g.ratio, 8);
  near(g.angle, 7.125, 0.001);
});
test("bergauf gibt es keine Gleitzahl", () => {
  const g = Geo.glide(1000, 500, 600);
  assert.equal(g.ratio, null);
  assert.ok(g.angle < 0);
});
test("zwei gleiche Punkte", () => {
  const g = Geo.glide(0, 500, 500);
  assert.equal(g.ratio, null);
  assert.equal(g.angle, null);
});
test("Zwischenpunkte reichen vom Anfang bis zum Ende", () => {
  const a = { lat: 47, lng: 13 }, b = { lat: 47.01, lng: 13 };
  const s = Geo.samples(a, b, 100, 400);
  assert.equal(s.length, 13);
  near(s[12].d, Geo.distance(a, b), 1e-6);
});
test("Terrarium-Höhe", () => assert.equal(Geo.decode(135, 208, 128), 2000.5));
