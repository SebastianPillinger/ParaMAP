const test = require("node:test");
const assert = require("node:assert");
const Wind = require("../wind.js");
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);
const f = (...v) => Float32Array.from(v);
const ground = [{ h: 10, u: f(1), v: f(0) }, { h: 180, u: f(3), v: f(0) }];
const levels = [{ h: f(1400), u: f(10), v: f(0) }, { h: f(3000), u: f(20), v: f(8) }];

test("Adresse der Vorhersagedatei", () => {
  assert.equal(Wind.fileUrl("dwd_icon_d2_native", "2027-01-02T06:00:00Z", "2027-01-02T12:00Z"),
    "https://openmeteo.s3.amazonaws.com/data_spatial/dwd_icon_d2_native/2027/01/02/0600Z/2027-01-02T1200.om");
});
test("Richtung ist die, aus der der Wind kommt", () => {
  for (const [u, v, from] of [[5, 0, 270], [0, 5, 180], [-5, 0, 90], [0, -5, 0]]) near(Wind.toWind(u, v).from, from, 1e-9);
});
test("Zwischen zwei Druckflächen wird nach der echten Höhe gemittelt", () => {
  const w = Wind.slice(2200, f(500), ground, levels);
  near(w.u[0], 15, 1e-5); near(w.v[0], 4, 1e-5);
  assert.deepEqual([w.below, w.above], [false, false]);
});
test("Druckflächen im Berg zählen nicht", () => {
  // Gelände 1900 m: 1400er-Fläche liegt im Berg, also zwischen 2080 m (180 m über Grund) und 3000 m
  near(Wind.slice(2540, f(1900), ground, levels).u[0], 11.5, 1e-5);
  near(Wind.slice(1995, f(1900), ground, levels).u[0], 2, 1e-5);
  near(Wind.slice(1000, f(1900), ground, levels).u[0], 1, 1e-5); // unter dem Gelände: Bodenwert
});
test("Fehlende Druckflächen werden gemeldet", () => {
  assert.equal(Wind.slice(1000, f(0), ground, levels).below, true);
  assert.equal(Wind.slice(3500, f(0), ground, levels).above, true);
  assert.deepEqual(Wind.around([1000, 950, 850, 700, 600], 2000), [850, 700]);
  assert.deepEqual(Wind.around([1000, 950], 9000), [950]);
  assert.deepEqual(Wind.around([1000, 950], 50), [1000]);
});
test("Modellzellen landen an der richtigen Stelle im Raster", () => {
  const lat = [], lng = [];
  for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) { lat.push(46.9 + y * 0.02 + (x % 2) * 0.007); lng.push(12.9 + x * 0.028); }
  const r = { south: 47, west: 13, dLat: 0.02, dLng: 0.03, rows: 40, cols: 40 };
  const w = Wind.cellWeights(f(...lat), f(...lng), r);
  const la = Wind.toRaster(w, lat), ln = Wind.toRaster(w, lng);
  near(Wind.sample(r, la, 47.333, 13.5), 47.333, 0.006);
  near(Wind.sample(r, ln, 47.333, 13.5), 13.5, 0.008);
  assert.ok(Number.isNaN(Wind.sample(r, la, 46.9, 13.5)));
});
test("Farben: Stützwerte stimmen, Sturm läuft nicht über", () => {
  for (const [v, ...c] of Wind.COLORS) assert.deepEqual(Wind.color(v), c);
  assert.deepEqual(Wind.color(250), Wind.color(100));
});
