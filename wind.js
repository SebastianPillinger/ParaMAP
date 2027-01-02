// Windkarte, Rechenteil ohne Karte und Browser (siehe test/wind.test.js).
// Felder liegen als Raster vor: { south, west, dLat, dLng, rows, cols }, Zeile 0 im Süden.
(function (root) {
  const DATA = "https://openmeteo.s3.amazonaws.com/";
  // Ungefähre Höhe der Druckflächen in m. Die echte Höhe kommt aus der Vorhersage.
  const STANDARD = { 1000: 110, 975: 320, 950: 540, 925: 760, 850: 1460, 700: 3010, 600: 4200, 500: 5570, 400: 7190 };
  const MODELS = {
    d2: {
      title: "ICON-D2 (2 km, 2 Tage)", dir: "dwd_icon_d2_native", levels: [1000, 975, 950, 850, 700, 600, 500, 400],
      // Höhen über Grund, teils aus einer zweiten Datei
      ground: [{ h: 10, dir: "dwd_icon_d2_native" }, { h: 180, dir: "dwd_icon_d2_native_model_level" }],
      terrain: "data/dwd_icon_d2_native/static/HSURF.om", cells: "data/dwd_icon_d2_native/static/coordinates.om",
      raster: { south: 43.1, west: -4, dLat: 0.02, dLng: 0.03, rows: 751, cols: 817 },
    },
    ecmwf: {
      title: "ECMWF IFS (25 km, 6 Tage)", dir: "ecmwf_ifs025", levels: [1000, 925, 850, 700, 600, 500, 400],
      ground: [{ h: 10, dir: "ecmwf_ifs025" }, { h: 100, dir: "ecmwf_ifs025" }],
      terrain: "data/ecmwf_ifs025/static/HSURF.om",
      raster: { south: 32, west: -16, dLat: 0.25, dLng: 0.25, rows: 121, cols: 209 },
      ranges: [{ start: 488, end: 609 }, { start: 656, end: 865 }], // der Ausschnitt dazu im Weltgitter
    },
  };

  // km/h und Farbe, wie auf Windkarten üblich: blau schwach, grün, gelb, rot, violett stark.
  const COLORS = [
    [0, 98, 113, 184], [5, 61, 110, 163], [10, 74, 148, 170], [15, 74, 157, 120], [20, 77, 171, 62], [30, 222, 208, 50],
    [40, 240, 145, 40], [50, 222, 62, 48], [65, 190, 40, 130], [80, 130, 50, 170], [100, 75, 30, 110],
  ];
  const ramp = new Uint8Array(101 * 3);
  for (let v = 0, k = 1; v <= 100; v++) {
    while (v > COLORS[k][0]) k++;
    const a = COLORS[k - 1], b = COLORS[k], t = (v - a[0]) / (b[0] - a[0]);
    for (let c = 0; c < 3; c++) ramp[v * 3 + c] = Math.round(a[c + 1] + (b[c + 1] - a[c + 1]) * t);
  }
  const color = (kmh) => { const i = Math.min(100, Math.round(kmh)) * 3; return [ramp[i], ramp[i + 1], ramp[i + 2]]; };

  // "2027-01-02T06:00:00Z" und "2027-01-02T12:00Z" -> Adresse der Datei
  const fileUrl = (dir, run, time) =>
    `${DATA}data_spatial/${dir}/${run.slice(0, 10).replaceAll("-", "/")}/${run.slice(11, 13)}${run.slice(14, 16)}Z/` +
    `${time.slice(0, 16).replaceAll(":", "")}.om`;

  const nearest = (times, when) =>
    times.reduce((best, t, i) => (Math.abs(Date.parse(t) - when) < Math.abs(Date.parse(times[best]) - when) ? i : best), 0);

  // Druckflächen unter und über einer Höhe
  function around(levels, h) {
    const up = levels.findIndex((p) => STANDARD[p] > h);
    return up < 0 ? levels.slice(-1) : levels.slice(Math.max(0, up - 1), up + 1);
  }

  // Zu jedem Rasterpunkt die drei nächsten Modellzellen mit Gewicht. Ohne Zelle in der Nähe bleibt das Gewicht 0.
  function cellWeights(lat, lng, r) {
    const size = 0.04, bCols = Math.ceil((r.cols * r.dLng) / size) + 4, bRows = Math.ceil((r.rows * r.dLat) / size) + 4;
    const bin = (la, ln) => {
      const y = Math.floor((la - r.south) / size) + 2, x = Math.floor((ln - r.west) / size) + 2;
      return y >= 0 && y < bRows && x >= 0 && x < bCols ? y * bCols + x : -1;
    };
    const first = new Int32Array(bCols * bRows).fill(-1), next = new Int32Array(lat.length);
    for (let i = 0; i < lat.length; i++) {
      const b = bin(lat[i], lng[i]);
      if (b >= 0) { next[i] = first[b]; first[b] = i; }
    }
    const n = r.rows * r.cols, cell = new Int32Array(n * 3), weight = new Float32Array(n * 3);
    for (let y = 0, k = 0; y < r.rows; y++) {
      const la = r.south + y * r.dLat, shrink = Math.cos((la * Math.PI) / 180);
      for (let x = 0; x < r.cols; x++, k += 3) {
        const ln = r.west + x * r.dLng, b = bin(la, ln);
        let d0 = Infinity, d1 = Infinity, d2 = Infinity, c0 = 0, c1 = 0, c2 = 0;
        for (let dy = -bCols; dy <= bCols; dy += bCols)
          for (let dx = -1; dx <= 1; dx++)
            for (let i = first[b + dy + dx] ?? -1; i >= 0; i = next[i]) {
              const ey = lat[i] - la, ex = (lng[i] - ln) * shrink, d = ey * ey + ex * ex;
              if (d < d0) { d2 = d1; c2 = c1; d1 = d0; c1 = c0; d0 = d; c0 = i; }
              else if (d < d1) { d2 = d1; c2 = c1; d1 = d; c1 = i; }
              else if (d < d2) { d2 = d; c2 = i; }
            }
        if (d2 > 0.0025) continue; // weiter als rund 5 km: außerhalb des Modells
        const w0 = 1 / (d0 + 1e-7), w1 = 1 / (d1 + 1e-7), w2 = 1 / (d2 + 1e-7), sum = w0 + w1 + w2;
        cell[k] = c0; cell[k + 1] = c1; cell[k + 2] = c2;
        weight[k] = w0 / sum; weight[k + 1] = w1 / sum; weight[k + 2] = w2 / sum;
      }
    }
    return { cell, weight };
  }
  function toRaster({ cell, weight }, values) {
    const out = new Float32Array(cell.length / 3);
    for (let i = 0, k = 0; i < out.length; i++, k += 3)
      out[i] = weight[k] ? values[cell[k]] * weight[k] + values[cell[k + 1]] * weight[k + 1] + values[cell[k + 2]] * weight[k + 2] : NaN;
    return out;
  }

  // Wind in einer Höhe über dem Meer, an jedem Rasterpunkt zwischen den Werten darunter und darüber gemittelt.
  // ground: [{ h: über Grund, u, v }], levels: [{ h: Raster der Höhen, u, v }], beide von unten nach oben.
  // below und above: irgendwo fehlt die nächste Druckfläche darunter oder darüber.
  function slice(height, terrain, ground, levels) {
    const n = terrain.length, u = new Float32Array(n), v = new Float32Array(n), top = ground[ground.length - 1];
    let below = false, above = false;
    for (let i = 0; i < n; i++) {
      const base = terrain[i];
      // Unter dem Modellgelände gilt der unterste Wert, damit der Rand beim Zeichnen sauber bleibt.
      let lo = ground[0], loH = base + lo.h, hi = null, hiH = 0;
      for (let k = 1; k < ground.length; k++) {
        const h = base + ground[k].h;
        if (h <= height) { lo = ground[k]; loH = h; } else { hi = ground[k]; hiH = h; break; }
      }
      if (!hi) {
        for (const level of levels) {
          const h = level.h[i];
          if (h <= base + top.h) continue; // im Berg oder knapp darüber: dort gelten die Werte über Grund
          if (h <= height) { lo = level; loH = h; } else { hi = level; hiH = h; break; }
        }
        if (!hi) above = true;
        if (lo === top && levels.length && levels[0].h[i] > height) below = true;
      }
      const t = hi && height > loH ? (height - loH) / (hiH - loH) : 0;
      u[i] = t ? lo.u[i] + (hi.u[i] - lo.u[i]) * t : lo.u[i];
      v[i] = t ? lo.v[i] + (hi.v[i] - lo.v[i]) * t : lo.v[i];
    }
    return { u, v, below, above };
  }

  // Wert zwischen den Rasterpunkten, NaN außerhalb
  function sample(r, field, lat, lng) {
    const y = (lat - r.south) / r.dLat, x = (lng - r.west) / r.dLng;
    if (!(y >= 0 && x >= 0 && y <= r.rows - 1 && x <= r.cols - 1)) return NaN;
    const y0 = Math.min(r.rows - 2, Math.floor(y)), x0 = Math.min(r.cols - 2, Math.floor(x)), ty = y - y0, tx = x - x0;
    const i = y0 * r.cols + x0;
    return (field[i] * (1 - tx) + field[i + 1] * tx) * (1 - ty) + (field[i + r.cols] * (1 - tx) + field[i + r.cols + 1] * tx) * ty;
  }
  // u weht nach Osten, v nach Norden. from: Richtung, aus der der Wind kommt.
  const toWind = (u, v) => ({ speed: Math.hypot(u, v), from: ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360 });

  const api = { DATA, MODELS, COLORS, ramp, color, fileUrl, nearest, around, cellWeights, toRaster, slice, sample, toWind };
  if (typeof module !== "undefined") module.exports = api;
  else root.Wind = api;
})(this);
