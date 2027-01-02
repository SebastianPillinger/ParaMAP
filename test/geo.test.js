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

const flat = (dist, ground) => [0, dist / 2, dist].map((d) => ({ d, ground }));
const run = (legs, opts, start = 1000) => Geo.route(legs, start, { ratio: 8, speed: 10, climb: 2, reserve: 100, launch: false, ...opts });
test("Abflughöhe über ebenem Gelände: Strecke durch Gleitzahl plus Reserve", () => {
  const p = run([{ track: flat(8000, 500), target: 500 }]);
  assert.equal(p.legs[0].depart, 1600);
  assert.equal(p.legs[0].arrive, 600);
  assert.equal(p.legs[0].obstacle, null);
  assert.equal(p.nonstop, 1600);
});
test("ein Grat dazwischen bestimmt die Abflughöhe", () => {
  const track = [{ d: 0, ground: 1000 }, { d: 4000, ground: 1500 }, { d: 8000, ground: 500 }];
  const p = run([{ track, target: 500 }]);
  assert.equal(p.legs[0].depart, 2100); // 1500 + 100 + 4000/8
  assert.equal(p.legs[0].obstacle, 4000);
  assert.equal(p.legs[0].arrive, 1100);
});
test("mehrere Abschnitte: ohne Nachsteigen zählt die ganze Strecke", () => {
  const legs = [{ track: flat(8000, 500), target: 500 }, { track: flat(8000, 500), target: 500 }];
  const p = run(legs, {}, 3000);
  assert.deepEqual(p.legs.map((l) => l.depart), [1600, 1600]);
  assert.equal(p.nonstop, 2600);
  assert.equal(p.arrival, 1000);
  assert.deepEqual(p.wing.at(-1), [16000, 1000]);
});
test("flacher Startplatz verlangt keine Reserve am Boden", () => {
  const track = [{ d: 0, ground: 1000 }, { d: 100, ground: 1000 }, { d: 1000, ground: 600 }, { d: 2000, ground: 400 }];
  near(run([{ track, target: 400 }], { reserve: 50, launch: true }).legs[0].depart, 1000, 1e-9);
});
test("Flugablauf: gleitet mit der Gleitzahl und steigt nur, wo Höhe fehlt", () => {
  const legs = [{ track: flat(8000, 500), target: 1000 }, { track: flat(8000, 500), target: 1500 }];
  const { flight: f } = run(legs, {}, 2500);
  // 2500 m minus 1000 m Gleiten = 1500 m; der zweite Abschnitt braucht 1500 + 100 + 1000 = 2600 m
  assert.deepEqual(f.parts.map((p) => p.kind), ["glide", "climb", "glide"]);
  near(f.time, 800 + 550 + 800, 1e-6);
  near(Geo.flightAt(f, legs, 400).h, 2000, 1e-6);
  near(Geo.flightAt(f, legs, 800 + 275).h, 2050, 1e-6);
  near(Geo.flightAt(f, legs, 1e9).h, 1600, 1e-6);
  near(Geo.flightAt(f, legs, 1e9).d, 16000, 1e-6);
});
test("Flugablauf: genug Höhe heißt kein Steigen", () => {
  const legs = [{ track: [{ d: 0, ground: 0 }, { d: 800, ground: 0 }], target: 0 }];
  const { flight: f } = run(legs, { reserve: 0 });
  assert.equal(f.parts.length, 1);
  near(Geo.flightAt(f, legs, f.time).h, 900, 1e-6);
});

const fine = (dist, ground) => Array.from({ length: dist / 50 + 1 }, (_, i) => ({ d: i * 50, ground }));
test("eigene Gleitzahl je Abschnitt", () => {
  const legs = [[4, 5], [8, 10]].map(([ratio, speed]) => ({ track: flat(8000, 500), target: 500, air: () => ({ ratio, speed }) }));
  const p = run(legs, {}, 3600);
  assert.deepEqual(p.legs.map((l) => l.depart), [2600, 1600]);
  assert.equal(p.nonstop, 3600);
  near(p.flight.time, 1600 + 800, 1e-6);
});
test("Gegenwind, der mit der Höhe zunimmt: gegen die geschlossene Lösung", () => {
  // Gleitzahl 10 - h/500, also dh/dd = -1 / (10 - h/500)  ->  10 h - h²/1000 wächst rückwärts um die Strecke
  const air = (k, h) => ({ ratio: 10 - h / 500, speed: 10 });
  const p = run([{ track: fine(8000, 0), target: 900, air }], {}, 4000);
  const c = 10 * 1000 - 1000 ** 2 / 1000 + 8000, exact = (10 - Math.sqrt(100 - 4 * c / 1000)) * 500;
  near(p.legs[0].depart, exact, 8);
  near(p.legs[0].arrive, 1000, 8);
  near(p.nonstop, p.legs[0].depart, 1e-6);
});
test("die Uhrzeit zählt: auch das Steigen davor verschiebt sie", () => {
  // Ab 1500 s nach dem Abflug halbiert Gegenwind die Gleitzahl. Ohne das Steigen wäre man vorher am Ziel.
  const air = (k, h, t) => (t < 1500 ? { ratio: 8, speed: 10 } : { ratio: 4, speed: 5 });
  const legs = [0, 1].map(() => ({ track: fine(4000, 0), target: 900, air }));
  const p = run(legs, {}, 1500);
  // Ankunft nach 400 s mit 1000 m, steigen auf 1500 m dauert 250 s: alles noch vor 1500 s
  near(p.legs[1].depart, 1500, 1);
  const slow = run(legs, { climb: 0.4 }, 1500); // steigen dauert jetzt über 1100 s
  near(slow.legs[1].depart, 2000, 15);
  assert.ok(slow.flight.parts[2].t0 > 1500);
});
test("kein Vorankommen wird mit Ort und Höhe gemeldet", () => {
  const air = (k, h) => (h > 1200 ? null : { ratio: 2, speed: 3 });
  const { stuck } = run([{ track: fine(2000, 0), target: 900, air }], {}, 1100);
  assert.equal(stuck.leg, 0);
  assert.ok(stuck.h > 1200);
});
