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
test("Abflughöhe über ebenem Gelände: Strecke durch Gleitzahl plus Reserve", () => {
  const p = Geo.plan([{ track: flat(8000, 500), target: 500 }], { ratio: 8, reserve: 100, launch: false });
  assert.equal(p.legs[0].depart, 1600);
  assert.equal(p.legs[0].arrive, 600);
  assert.equal(p.legs[0].obstacle, null);
  assert.equal(p.nonstop, 1600);
});
test("ein Grat dazwischen bestimmt die Abflughöhe", () => {
  const track = [{ d: 0, ground: 1000 }, { d: 4000, ground: 1500 }, { d: 8000, ground: 500 }];
  const p = Geo.plan([{ track, target: 500 }], { ratio: 8, reserve: 100, launch: false });
  assert.equal(p.legs[0].depart, 2100); // 1500 + 100 + 4000/8
  assert.equal(p.legs[0].obstacle, 4000);
  assert.equal(p.legs[0].arrive, 1100);
});
test("mehrere Abschnitte: ohne Nachsteigen zählt die ganze Strecke", () => {
  const legs = [{ track: flat(8000, 500), target: 500 }, { track: flat(8000, 500), target: 500 }];
  const p = Geo.plan(legs, { ratio: 8, reserve: 100, launch: false });
  assert.deepEqual(p.legs.map((l) => l.depart), [1600, 1600]);
  assert.equal(p.nonstop, 2600);
});
test("flacher Startplatz verlangt keine Reserve am Boden", () => {
  const track = [{ d: 0, ground: 1000 }, { d: 100, ground: 1000 }, { d: 1000, ground: 600 }, { d: 2000, ground: 400 }];
  const p = Geo.plan([{ track, target: 400 }], { ratio: 8, reserve: 50, launch: true });
  assert.equal(p.legs[0].depart, 1000);
});
test("Flugablauf: gleitet mit der Gleitzahl und steigt nur, wo Höhe fehlt", () => {
  const track = (ground) => [0, 4000, 8000].map((d) => ({ d, ground }));
  const legs = [{ track: track(500), target: 1000 }, { track: track(500), target: 1500 }];
  const opts = { ratio: 8, reserve: 100 };
  const plan = Geo.plan(legs, opts);
  const f = Geo.flight(plan.legs, 2500, { ratio: 8, speed: 10, climb: 2 });
  // 2500 m minus 1000 m Gleiten = 1500 m; der zweite Abschnitt braucht 1500 + 100 + 1000 = 2600 m
  assert.deepEqual(f.parts.map((p) => p.kind), ["glide", "climb", "glide"]);
  near(f.time, 800 + 550 + 800, 1e-6);
  near(Geo.flightAt(f, 400).h, 2000, 1e-6);
  near(Geo.flightAt(f, 800 + 275).h, 2050, 1e-6);
  near(Geo.flightAt(f, 1e9).h, 1600, 1e-6);
  near(Geo.flightAt(f, 1e9).d, 16000, 1e-6);
});
test("Flugablauf: genug Höhe heißt kein Steigen", () => {
  const plan = Geo.plan([{ track: [{ d: 0, ground: 0 }, { d: 800, ground: 0 }], target: 0 }], { ratio: 8, reserve: 0 });
  const f = Geo.flight(plan.legs, 1000, { ratio: 8, speed: 10, climb: 2 });
  assert.equal(f.parts.length, 1);
  near(Geo.flightAt(f, f.time).h, 900, 1e-6);
});
