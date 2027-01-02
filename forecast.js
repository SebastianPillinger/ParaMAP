// Windvorhersage für die Gleitrechnung: Wind an jedem Ort, in jeder Höhe und zu jeder Zeit des Flugs.
// Werte von Open-Meteo an Stützpunkten, dazwischen gemittelt. Rechenteil getestet in test/forecast.test.js.
(function (root) {
  const RAD = Math.PI / 180, HOUR = 3600000;
  const SPAN = 36; // Stunden ab Mitternacht des Flugtags
  const GROUND = [10, 80, 180]; // m über dem Modellgelände
  const LEVELS = [950, 900, 850, 800, 700, 600, 500]; // Druckflächen, rund 500 bis 5.500 m
  const FIELDS = [
    "wind_gusts_10m",
    ...GROUND.flatMap((h) => [`wind_speed_${h}m`, `wind_direction_${h}m`]),
    ...LEVELS.flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`, `geopotential_height_${l}hPa`]),
  ];

  // Antwort für einen Ort -> Stützpunkt { lat, lng, t0, hours }. Jede Stunde ist ein Profil
  // { h, u, v, gust } von unten nach oben, oder null, wenn es dafür keine Vorhersage gibt.
  function parse(place, { lat, lng }) {
    const now = place.hourly, base = Number.isFinite(place.elevation) ? place.elevation : 0;
    const hours = now.time.map((_, i) => {
      const out = { h: [], u: [], v: [], gust: now.wind_gusts_10m?.[i] ?? null };
      const add = (h, name) => {
        const speed = now[`wind_speed_${name}`]?.[i], from = now[`wind_direction_${name}`]?.[i];
        if (![h, speed, from].every(Number.isFinite) || h <= (out.h.at(-1) ?? -Infinity)) return;
        out.h.push(h);
        out.u.push(-speed * Math.sin(from * RAD));
        out.v.push(-speed * Math.cos(from * RAD));
      };
      for (const h of GROUND) add(base + h, `${h}m`);
      // Druckflächen im Berg oder knapp darüber fallen weg: dort gelten die Werte über Grund.
      for (const l of LEVELS) add(now[`geopotential_height_${l}hPa`]?.[i], `${l}hPa`);
      return out.h.length > 1 ? out : null;
    });
    return { lat, lng, t0: now.time[0] * 1000, hours };
  }

  // Wind eines Profils in der Höhe h über dem Meer. Darunter und darüber gilt der nächste Wert.
  function level(p, h) {
    const n = p.h.length;
    if (h <= p.h[0]) return [p.u[0], p.v[0]];
    if (h >= p.h[n - 1]) return [p.u[n - 1], p.v[n - 1]];
    let k = 1;
    while (p.h[k] < h) k++;
    const f = (h - p.h[k - 1]) / (p.h[k] - p.h[k - 1]);
    return [p.u[k - 1] + (p.u[k] - p.u[k - 1]) * f, p.v[k - 1] + (p.v[k] - p.v[k - 1]) * f];
  }

  const metres = (a, b) => // genau genug für die Gewichte
    Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(a.lat * RAD)) * 111195;

  // Wie stark jeder Stützpunkt an einem Ort zählt: je näher, desto mehr.
  function weights(samples, place) {
    const all = samples.map((s) => ({ s, w: 1 / (metres(s, place) + 50) ** 3 }));
    const max = Math.max(...all.map((a) => a.w)), near = all.filter((a) => a.w > max * 0.01);
    const sum = near.reduce((t, a) => t + a.w, 0);
    return near.map((a) => ({ s: a.s, w: a.w / sum }));
  }

  // Wind in der Höhe h zum Zeitpunkt ms: { from: Grad, speed: m/s }. null ohne Vorhersage für diese Zeit.
  function wind(near, h, ms) {
    let u = 0, v = 0;
    for (const { s, w } of near) {
      const t = Math.max(0, Math.min(s.hours.length - 1, (ms - s.t0) / HOUR)), i = Math.floor(t);
      const a = s.hours[i], b = s.hours[i + 1] ?? a, f = t - i;
      if (!a || !b) return null;
      const p = level(a, h), q = f ? level(b, h) : p;
      u += w * (p[0] + (q[0] - p[0]) * f);
      v += w * (p[1] + (q[1] - p[1]) * f);
    }
    return { from: (Math.atan2(-u, -v) / RAD + 360) % 360, speed: Math.hypot(u, v) };
  }

  // Stärkste Böe am Boden an den Stützpunkten zwischen zwei Zeitpunkten, in m/s
  function gust(samples, from, to) {
    const all = samples.flatMap((s) => s.hours.filter((p, i) => p && s.t0 + i * HOUR > from - HOUR && s.t0 + i * HOUR < to + HOUR)
      .map((p) => p.gust)).filter(Number.isFinite);
    return all.length ? Math.max(...all) : null;
  }

  // Stützpunkte entlang der Strecke: jeder Punkt und dazwischen alle paar Kilometer, höchstens rund 25.
  function along(stops, Geo) {
    const total = stops.slice(1).reduce((sum, b, i) => sum + Geo.distance(stops[i], b), 0);
    const step = Math.max(4000, total / Math.max(1, 25 - stops.length));
    return [stops[0], ...stops.slice(1).flatMap((b, i) => Geo.samples(stops[i], b, step, 25).slice(1))];
  }

  // ---- Laden ----
  const cache = new Map(); // Ort, Flugtag und Abrufstunde -> Versprechen auf einen Stützpunkt
  async function request(places, midnight) {
    const list = (value) => places.map(value).join(",");
    const hour = (ms) => new Date(ms).toISOString().slice(0, 16);
    const answer = await fetch("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      latitude: list((p) => p.lat), longitude: list((p) => p.lng),
      elevation: list(() => "nan"), cell_selection: "nearest", // Gelände des Modells, nicht das echte
      models: "icon_seamless", hourly: FIELDS.join(","), wind_speed_unit: "ms", timeformat: "unixtime",
      start_hour: hour(midnight), end_hour: hour(midnight + SPAN * HOUR),
    }));
    if (answer.status === 429) throw new Error("Open-Meteo hat gerade zu viele Anfragen von deinem Anschluss, versuch es später wieder");
    if (answer.status === 400) throw new Error("für diesen Tag gibt es keine");
    if (!answer.ok) throw new Error("der Dienst antwortet nicht");
    const data = [(await answer.json())].flat();
    return places.map((p, i) => parse(data[i], p));
  }

  // Lädt die Stützpunkte für den Tag, der um `midnight` (ms) beginnt. Schon geladene kommen aus dem Speicher.
  function load(places, midnight) {
    const age = Math.floor(Date.now() / HOUR), want = new Map(), missing = [];
    for (const p of places) { // auf rund 1 km gerundet: feiner ist das Modell nicht
      const at = { lat: Number(p.lat.toFixed(2)), lng: Number(p.lng.toFixed(2)) };
      const key = `${at.lat} ${at.lng} ${midnight} ${age}`;
      if (want.has(key)) continue;
      want.set(key, at);
      if (!cache.has(key)) missing.push(key);
    }
    if (missing.length) {
      const all = request(missing.map((key) => want.get(key)), midnight);
      missing.forEach((key, i) => {
        const one = all.then((list) => list[i]);
        cache.set(key, one);
        one.catch(() => setTimeout(() => cache.delete(key), 30000)); // nicht bei jeder Änderung neu anfragen
      });
    }
    return Promise.all([...want.keys()].map((key) => cache.get(key)));
  }

  const api = { parse, level, weights, wind, gust, along, load, metres };
  if (typeof module !== "undefined") module.exports = api;
  else root.Forecast = api;
})(this);
