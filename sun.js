// Sonnenstand und Bergschatten, ohne Karte und Browser (siehe test/sun.test.js).
(function (root) {
  const RAD = Math.PI / 180, R = 6371008.8;
  const ZONE = "Europe/Vienna"; // gilt in allen Alpenländern
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });

  // Zeitpunkt (ms) -> Ortszeit "2027-07-01T13:00"
  function local(ms) {
    const p = Object.fromEntries(format.formatToParts(new Date(ms)).map((q) => [q.type, q.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  }

  // Ortszeit -> Zeitpunkt (ms), mit Sommerzeit. NaN, wenn der Text keine Zeit ist.
  function moment(text) {
    const wall = Date.parse(`${text.slice(0, 16)}Z`);
    if (Number.isNaN(wall)) return NaN;
    let ms = wall - 3600000;
    for (let i = 0; i < 2; i++) ms += wall - Date.parse(`${local(ms)}Z`);
    return ms;
  }

  // Richtung der Sonne in Grad: azimuth ab Nord über Ost, altitude über dem Horizont samt Lichtbrechung.
  // Formeln nach Meeus wie im Rechner der NOAA.
  function position(ms, lat, lng) {
    const day = ms / 86400000 + 2440587.5 - 2451545, t = day / 36525;
    const L = 280.46646 + t * (36000.76983 + t * 0.0003032);
    const M = (357.52911 + t * (35999.05029 - t * 0.0001537)) * RAD;
    const C = Math.sin(M) * (1.914602 - t * (0.004817 + t * 0.000014)) +
      Math.sin(2 * M) * (0.019993 - t * 0.000101) + Math.sin(3 * M) * 0.000289;
    const node = (125.04 - 1934.136 * t) * RAD;
    const long = (L + C - 0.00569 - 0.00478 * Math.sin(node)) * RAD;
    const tilt = (23.4392911 - t * 0.0130042 + 0.00256 * Math.cos(node)) * RAD;
    const dec = Math.asin(Math.sin(tilt) * Math.sin(long));
    const asc = Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long));
    const hour = (280.46061837 + 360.98564736629 * day + lng) * RAD - asc;
    const la = lat * RAD;
    const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(hour)) / RAD;
    const az = Math.atan2(-Math.sin(hour), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(hour)) / RAD;
    const bend = alt > -1 ? 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * RAD) / 60 : 0;
    return { altitude: alt + bend, azimuth: (az + 360) % 360 };
  }

  // Auf- und Untergang (Oberrand, ebener Horizont) am Tag von `ms` als Zeitpunkte.
  function times(ms, lat, lng) {
    const from = moment(`${local(ms).slice(0, 10)}T00:00`);
    const up = (t) => position(t, lat, lng).altitude > -0.27;
    const out = { rise: null, set: null };
    for (let m = 0, was = up(from); m < 1440; m++) {
      const at = from + (m + 1) * 60000, now = up(at);
      if (now !== was) out[now ? "rise" : "set"] = at;
      was = now;
    }
    return out;
  }

  // Bis zu welcher Höhe liegt jeder Punkt eines quadratischen Höhenrasters im Schatten der Berge?
  // h: n x n Höhen, Zeile 0 im Norden; cell: Rasterweite in Metern. Geht von der Sonne weg durch das
  // Raster und trägt die Schattengrenze von Zeile zu Zeile weiter. Die Erdkrümmung ist berücksichtigt.
  // outside(i, j): Schattengrenze am Rand des Rasters, von Bergen außerhalb (oder weglassen).
  function shadow(h, n, cell, { azimuth, altitude }, outside) {
    const sx = Math.sin(azimuth * RAD), sy = -Math.cos(azimuth * RAD); // zur Sonne, y nach Süden
    const rows = Math.abs(sy) >= Math.abs(sx); // Hauptrichtung Nord-Süd
    const main = rows ? sy : sx, slip = (rows ? sx : sy) / Math.abs(main);
    const fall = (cell / Math.abs(main)) * Math.tan(altitude * RAD);
    const mid = (n - 1) / 2, k = (cell * cell) / (2 * R);
    const bend = (i, j) => ((i - mid) ** 2 + (j - mid) ** 2) * k;
    const out = new Float32Array(n * n).fill(-1e5);
    let before = new Float32Array(n), now = new Float32Array(n); // höchste Sichtkante je Zeile, ohne Krümmung
    const floor = Math.floor(slip), part = slip - floor;
    for (let step = 0; step < n; step++) {
      const a = main > 0 ? n - 1 - step : step; // auf der Sonnenseite beginnen
      for (let b = 0; b < n; b++) {
        const i = rows ? b : a, j = rows ? a : b, at = j * n + i, drop = bend(i, j);
        const left = b + floor;
        let edge;
        if (step === 0 || left < 0 || left + 1 >= n) edge = outside ? outside(i, j) - drop : -1e5;
        else edge = before[left] * (1 - part) + before[left + 1] * part - fall;
        out[at] = edge + drop;
        now[b] = Math.max(edge, h[at] - drop);
      }
      [before, now] = [now, before];
    }
    return out;
  }

  const api = { local, moment, position, times, shadow };
  if (typeof module !== "undefined") module.exports = api;
  else root.Sun = api;
})(this);
