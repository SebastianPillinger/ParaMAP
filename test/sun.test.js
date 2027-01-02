const test = require("node:test");
const assert = require("node:assert");
const Sun = require("../sun.js");
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);

// Referenz: Solar Position Algorithm des NREL (pvlib 0.16.2), Schmittenhöhe
test("Sonnenstand stimmt mit dem NREL-Algorithmus überein", () => {
  for (const [ms, lat, lng, altitude, azimuth] of [
    [1832494140000, 46.479, 7.917, 21.572, 156.637],
    [1887103800000, 45.787, 14.61, 33.213, 192.828],
    [1825590660000, 46.857, 14.68, 22.531, 207.630],
    [1783339620000, 44.717, 15.575, 64.293, 216.215],
    [1777993800000, 45.356, 6.31, 36.228, 255.876],
  ]) {
    const p = Sun.position(ms, lat, lng);
    near(p.altitude, altitude, 0.02);
    near(p.azimuth, azimuth, 0.03);
  }
});
test("Auf- und Untergang im Winter und Sommer", () => {
  const at = (day) => {
    const t = Sun.times(Sun.moment(`${day}T13:00`), 47.3286, 12.7386);
    return [Sun.local(t.rise).slice(11), Sun.local(t.set).slice(11)];
  };
  assert.deepEqual(at("2027-01-02"), ["07:56", "16:31"]); // Referenz 07:56:08 und 16:29:55
  assert.deepEqual(at("2027-07-01"), ["05:16", "21:10"]); // Referenz 05:16:21 und 21:09:09
});
test("Ortszeit mit Sommerzeit", () => {
  assert.equal(new Date(Sun.moment("2027-07-01T13:00")).toISOString(), "2027-07-01T11:00:00.000Z");
  assert.equal(new Date(Sun.moment("2027-01-02T13:00")).toISOString(), "2027-01-02T12:00:00.000Z");
  assert.ok(Number.isNaN(Sun.moment("")));
});
for (const [name, azimuth, toShade] of [["Süd", 180, [0, -1]], ["Ost", 90, [-1, 0]], ["Nordwest", 315, [0.7071, 0.7071]]])
  test(`Sonne im ${name}: ein 1000 m hoher Turm wirft bei 45° einen 1000 m langen Schatten`, () => {
    const n = 101, cell = 50, h = new Float32Array(n * n);
    for (let j = 49; j <= 51; j++) for (let i = 49; i <= 51; i++) h[j * n + i] = 1000;
    const s = Sun.shadow(h, n, cell, { azimuth, altitude: 45 });
    const at = (m) => s[Math.round(50 + (toShade[1] * m) / cell) * n + Math.round(50 + (toShade[0] * m) / cell)];
    near(at(500), 500, 90);
    assert.ok(at(800) > 0 && at(1200) < 0);
    assert.ok(at(-300) < 0, "zur Sonne hin kein Schatten");
  });
test("Schatten kommen auch von Bergen außerhalb des Rasters", () => {
  const s = Sun.shadow(new Float32Array(100), 10, 100, { azimuth: 180, altitude: 45 }, () => 600);
  near(s[9 * 10 + 5], 600, 1);
  near(s[4 * 10 + 5], 100, 1);
});
