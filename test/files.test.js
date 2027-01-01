const test = require("node:test");
const assert = require("node:assert");
const Files = require("../files.js");
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);
const ROUTE = [
  { lat: 47.12345, lng: 13.54321, h: 1800, r: null, name: 'Hoher "Berg", Süd; & <b>' },
  { lat: -0.5, lng: -70.999999, h: null, r: 2000, name: null },
  { lat: 47.12345, lng: 13.54321, h: 1800, r: null, name: 'Hoher "Berg", Süd; & <b>' },
];
const same = (a, b, tol) => { assert.equal(a.length, b.length); a.forEach((p, i) => { near(p.lat, b[i].lat, tol); near(p.lng, b[i].lng, tol); }); };

test("Link hin und zurück", () => {
  const r = Files.fromHash("#" + Files.toHash(ROUTE, { g: 8.5, w: 270 }));
  same(r.points, ROUTE, 6e-6);
  assert.deepEqual(r.points.map((p) => [p.h, p.r, p.name]), ROUTE.map((p) => [p.h, p.r, p.name]));
  assert.deepEqual(r.settings, { g: 8.5, w: 270 });
});
test("kaputter Link", () => {
  assert.equal(Files.fromHash("#x"), null);
  assert.deepEqual(Files.fromHash("#p=abc;99,500;47,13,x,-5,%E0").points, [{ lat: 47, lng: 13, h: null, r: null, name: null }]);
  assert.throws(() => Files.fromHash("#p=" + Array(100).fill("47,13").join(";")));
});
test("CUP hin und zurück", () => {
  const cup = Files.toCup(ROUTE, "Test");
  assert.match(cup, /4707\.407N,01332\.593E,1800\.0m/);
  assert.match(cup, /0030\.000S,07100\.000W/); // 59,99994 Minuten werden zu vollen Graden
  const back = Files.read(cup).route;
  same(back, ROUTE, 2e-5);
  assert.equal(back[1].r, 2000);
});
test("CUP aus der Beschreibung von Naviter", () => {
  const cup = `name,code,country,lat,lon,elev,style,rwdir,rwlen,freq,desc
"Lesce","LJBL",SI,4621.379N,01410.467E,504.0m,5,144,1130.0m,123.500,"Home, Airfield"
"Cross Hands","CSS",UK,5147.809N,00405.003W,525ft,1,,,,
-----Related Tasks-----
,"Lesce","Lesce","Cross Hands","???"
Options,NoStart=12:34:56
ObsZone=0,Style=2,R1=0.4km,A1=180
ObsZone=1,Style=1,R1=3km,A1=45
"zweite","Lesce","Lesce"`;
  const r = Files.read(cup).route;
  assert.equal(r.length, 2);
  near(r[0].lat, 46.356317, 1e-5);
  near(r[1].lng, -4.083383, 1e-5);
  assert.deepEqual(r.map((p) => p.r), [400, 3000]);
  assert.equal(r[1].h, 160);
  assert.throws(() => Files.read("name,code,country,lat,lon\n"), /keine Strecke/);
});
test("XCTrack-Datei und QR-Inhalt", () => {
  same(Files.read(Files.toXctsk(ROUTE)).route, ROUTE, 2e-6);
  const plain = Files.toQr(ROUTE, false), task = Files.toQr(ROUTE, true);
  assert.match(plain, /^XCTSK:\{"T":"W","V":2/);
  same(Files.read(plain).route, ROUTE, 6e-6);
  assert.deepEqual(Files.read(task).route.map((p) => p.r), [400, 2000, 400]);
});
test("GPX ist gültiges XML", () => {
  const g = Files.toGpx(ROUTE, "A & B");
  assert.match(g, /<name>A &#38; B<\/name>/);
  assert.ok(!/<b>/.test(g));
});
test("Luftraumdatei wird erkannt, Unbekanntes abgelehnt", () => {
  assert.ok(Files.read("* x\nAC D\nAN Y\nDP 47:00:00N 013:00:00E\n").airspace);
  assert.throws(() => Files.read("hallo"), /Dateiformat/);
});
