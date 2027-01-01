const test = require("node:test");
const assert = require("node:assert");
const Airspace = require("../airspace.js");
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);

const FILE = `*VERSION: 2.1
AC D
AY CTR
AN CTR TEST * Bemerkung
AH 4500ft AMSL
AL GND
DP 47:00:00N 013:00:00E
DP 47:00:00N 013:30:00E
DP 47:15.000N 013:30.000E
DP 47:15:00 N 013:00:00 E
AC E
AN TMA E
AH FL125
AL 1000ft AGL
V X=47:10:00N 013:15:00E
DC 5
AC R
AN BOGEN
AH UNL
AL 2000m MSL
V X=47:00:00N 014:00:00E
V D=-
DA 10,90,270
AC C
AN KAPUTT
AH FL100
AL GND
DP unsinn
`;
test("OpenAir lesen", () => {
  const { list, broken } = Airspace.parse(FILE);
  assert.equal(broken, 1);
  assert.deepEqual(list.map((a) => [a.name, a.kind, a.level]),
    [["CTR TEST", "D CTR", "warn"], ["TMA E", "E", "free"], ["BOGEN", "R", "warn"]]);
  near(list[0].ceiling.m, 1371.6, 0.01);
  near(list[0].points[2].lat, 47.25, 1e-9);
  near(list[1].ceiling.m, 3810, 0.01);
  assert.equal(list[1].floor.ref, "agl");
  assert.equal(list[2].floor.m, 2000);
  near(list[1].box[2] - 47 - 10 / 60, 5 / 60, 0.001); // 5 NM sind 5 Breitenminuten
  // gegen den Uhrzeigersinn von Ost nach West geht es über Norden
  assert.ok(Airspace.inside(list[2], { lat: 47.1, lng: 14 }));
  assert.ok(!Airspace.inside(list[2], { lat: 46.9, lng: 14 }));
});
test("Bogen zwischen zwei Punkten", () => {
  const { list } = Airspace.parse(`AC P\nAN B\nAH 1000m AGL\nAL SFC\nV X=47:00:00N 013:00:00E\nV D=+\nDB 47:10:00N 013:00:00E, 46:50:00N 013:00:00E\n`);
  assert.ok(Airspace.inside(list[0], { lat: 47, lng: 13.1 })); // im Uhrzeigersinn über Osten
  assert.ok(!Airspace.inside(list[0], { lat: 47, lng: 12.9 }));
});
test("Höhengrenzen", () => {
  assert.equal(Airspace.limit("FL 95").ref, "fl");
  near(Airspace.limit("1500 MSL").m, 457.2, 0.01);
  assert.equal(Airspace.limit("300M AGL").m, 300);
  assert.equal(Airspace.limit("2500m AMSL").m, 2500);
  assert.equal(Airspace.limit("UNLIM").m, Infinity);
});
test("Strecke trifft Luftraum nur in der passenden Höhe", () => {
  const { list } = Airspace.parse(FILE);
  const track = (h) => [12.9, 13.1, 13.2, 13.6].map((lng, d) => ({ lat: 47.1, lng, d, ground: 600, h: [h] }));
  const low = Airspace.along(list, track(1200));
  assert.equal(low.length, 1); // Klasse E zählt nicht
  assert.deepEqual([low[0].hits[0].from, low[0].hits[0].to], [1, 2]);
  const high = Airspace.along(list, track(1500));
  assert.equal(high[0].spans.length, 1);
  assert.equal(high[0].hits.length, 0);
});
