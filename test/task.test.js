const test = require("node:test");
const assert = require("node:assert");
const Geo = require("../geo.js");
const Task = require("../task.js");
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);
const M = 111195; // Meter je Breitengrad
const at = (x, y) => ({ lat: 47 + y / M, lng: 13 + x / (M * Math.cos(47 * Math.PI / 180)) });

test("Wind: Gegen-, Rücken- und Seitenwind", () => {
  const o = { ratio: 8, speed: 10 };
  near(Task.overGround(0, { ...o, wind: { from: 0, speed: 5 } }).ratio, 4, 1e-9);
  near(Task.overGround(0, { ...o, wind: { from: 180, speed: 5 } }).ratio, 12, 1e-9);
  near(Task.overGround(90, { ...o, wind: { from: 0, speed: 6 } }).speed, 8, 1e-9);
  assert.equal(Task.overGround(90, { ...o, wind: { from: 0, speed: 10 } }), null);
  assert.equal(Task.overGround(0, { ...o, wind: { from: 0, speed: 9.5 } }), null);
});
test("Wind zwischen zwei Höhen läuft richtig über Nord", () => {
  const w = Task.windAt([{ h: 1000, from: 350, speed: 5 }, { h: 2000, from: 10, speed: 5 }], 1500);
  near(Math.min(w.from, 360 - w.from), 0, 1e-6);
  near(w.speed, 5 * Math.cos(10 * Math.PI / 180), 1e-6);
  assert.equal(Task.windAt([{ h: 1000, from: 90, speed: 5 }], 3000).speed, 5);
});
test("Plan mit eigener Gleitzahl je Abschnitt", () => {
  const track = [0, 4000, 8000].map((d) => ({ d, ground: 500 }));
  const p = Geo.plan([{ track, target: 500, ratio: 4, speed: 5 }, { track, target: 500, ratio: 8, speed: 10 }], { ratio: 8, reserve: 100 });
  assert.deepEqual(p.legs.map((l) => l.depart), [2600, 1600]);
  assert.equal(p.sink, 3000);
  assert.equal(p.nonstop, 3600);
  near(Geo.flight(p.legs, 3600, { ratio: 8, speed: 10, climb: 2 }).time, 1600 + 800, 1e-6);
});
test("Wertung: gleichseitiges Dreieck ist ein geschlossenes FAI-Dreieck", () => {
  const a = at(0, 0), b = at(30000, 0), c = at(15000, 25981);
  const s = Task.score([a, b, c, a]);
  assert.equal(s.kind, "fai");
  assert.equal(s.closed, true);
  near(s.dist, 90000, 300);
  near(s.points, 144, 0.5);
});
test("Wertung: schmales Dreieck ist flach, gerade Strecke frei", () => {
  const a = at(0, 0), b = at(40000, 0), c = at(20000, 8000);
  assert.equal(Task.score([a, b, c, a]).kind, "flach");
  const s = Task.score([a, b]);
  assert.equal(s.kind, "frei");
  near(s.points, 40, 0.1);
});
test("Wertung: halb offenes Dreieck zählt abzüglich der Lücke", () => {
  const a = at(0, 0), b = at(30000, 0), c = at(15000, 25981), end = at(4500, 7794); // 9 km vor dem Start
  const s = Task.score([a, b, c, end]);
  assert.equal(s.kind, "fai");
  assert.equal(s.closed, false);
  near(s.points, 81 * 1.4, 1.5);
});
test("FAI-Bereich: der Rand hat genau 28 %, die Mitte ist gültig", () => {
  const a = at(0, 0), b = at(30000, 5000);
  const share = (c) => {
    const d = [Geo.distance(a, b), Geo.distance(b, c), Geo.distance(a, c)];
    return Math.min(...d) / (d[0] + d[1] + d[2]);
  };
  const areas = Task.faiAreas(a, b);
  assert.equal(areas.length, 2);
  for (const area of areas) {
    for (const c of area) near(share(c), 0.28, 0.002);
    const mid = { lat: area.reduce((s, p) => s + p.lat, 0) / area.length, lng: area.reduce((s, p) => s + p.lng, 0) / area.length };
    assert.ok(share(mid) > 0.28);
  }
});
test("Zylinder: kürzester Weg", () => {
  // gerade durch: nur der Zielzylinder verkürzt
  near(Task.shortest([at(0, 0), { ...at(5000, 300), r: 400 }, { ...at(10000, 0), r: 1000 }]).dist, 9000, 5);
  // hin und zurück: Umkehr am Rand
  near(Task.shortest([at(0, 0), { ...at(10000, 0), r: 2000 }, at(0, 0)]).dist, 16000, 10);
  // ohne Radius bleibt es die Linie durch die Punkte
  near(Task.shortest([at(0, 0), at(3000, 0), at(3000, 4000)]).dist, 7000, 5);
});
