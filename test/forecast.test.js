const test = require("node:test");
const assert = require("node:assert");
const Forecast = require("../forecast.js");
const Geo = require("../geo.js");
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);
const T0 = Date.UTC(2027, 0, 3), HOUR = 3600000;

// Antwort wie von Open-Meteo: je Feld eine Liste mit einem Wert je Stunde
const place = (elevation, fields) => ({
  elevation,
  hourly: { time: [0, 1].map((i) => T0 / 1000 + i * 3600), ...fields },
});
const wind = (name, speed, from, h) => ({
  [`wind_speed_${name}`]: speed, [`wind_direction_${name}`]: from, ...(h && { [`geopotential_height_${name}`]: h }),
});
const valley = Forecast.parse(place(600, {
  ...wind("10m", [1, 1], [90, 90]), ...wind("180m", [2, 2], [90, 90]),
  ...wind("950hPa", [9, 9], [0, 0], [500, 500]), // liegt im Berg
  ...wind("850hPa", [5, 15], [270, 270], [1500, 1500]), ...wind("700hPa", [15, 15], [270, 270], [3000, 3000]),
  wind_gusts_10m: [4, 11],
}), { lat: 47, lng: 13 });
const at = (h, hours = 0) => Forecast.wind(Forecast.weights([valley], { lat: 47, lng: 13 }), h, T0 + hours * HOUR);

test("Höhe: zwischen den Flächen gemittelt, Flächen im Berg zählen nicht", () => {
  near(at(2250).speed, 10, 1e-9); near(at(2250).from, 270, 1e-9);
  near(at(610).speed, 1, 1e-9); near(at(610).from, 90, 1e-9);
  near(at(300).speed, 1, 1e-9);
  near(at(5000).speed, 15, 1e-9);
  // 780 m: 2 aus Ost, 1500 m: 5 aus West, in der Mitte also 1,5 aus West
  near(at(1140).speed, 1.5, 1e-9); near(at(1140).from, 270, 1e-9);
});
test("Uhrzeit: zwischen den Stunden gemittelt, danach gilt die letzte", () => {
  near(at(1500, 0.5).speed, 10, 1e-9);
  near(at(1500, 1).speed, 15, 1e-9);
  near(at(1500, 9).speed, 15, 1e-9);
});
test("Ort: am Stützpunkt gilt sein Wert, in der Mitte das Mittel", () => {
  const other = Forecast.parse(place(600, { ...wind("10m", [3, 3], [90, 90]), ...wind("180m", [3, 3], [90, 90]) }), { lat: 47, lng: 13.1 });
  const w = (lng) => Forecast.wind(Forecast.weights([valley, other], { lat: 47, lng }), 600, T0).speed;
  near(w(13), 1, 0.02); near(w(13.05), 2, 1e-6); near(w(13.1), 3, 0.02);
});
test("ohne Vorhersage gibt es keinen Wind statt Windstille", () => {
  const none = Forecast.parse(place(600, { ...wind("10m", [1, null], [90, null]), ...wind("180m", [2, null], [90, null]) }), { lat: 47, lng: 13 });
  const near1 = Forecast.weights([none], { lat: 47, lng: 13 });
  assert.equal(Forecast.wind(near1, 1000, T0 + HOUR), null);
  assert.equal(Forecast.wind(near1, 1000, T0).speed, 2);
});
test("Böen: nur aus der Flugzeit", () => {
  assert.equal(Forecast.gust([valley], T0 + 0.5 * HOUR, T0 + HOUR), 11);
  assert.equal(Forecast.gust([valley], T0 - 3 * HOUR, T0 - 0.5 * HOUR), 4);
});
test("Stützpunkte: alle Punkte dabei, höchstens rund 25", () => {
  const stops = [{ lat: 47, lng: 12 }, { lat: 47.3, lng: 13 }, { lat: 47.3, lng: 15 }];
  const list = Forecast.along(stops, Geo);
  assert.ok(list.length <= 27);
  for (const s of stops) assert.ok(list.some((p) => Math.abs(p.lat - s.lat) + Math.abs(p.lng - s.lng) < 1e-9));
  assert.equal(Forecast.along([stops[0]], Geo).length, 1);
});
