// Reine Rechenfunktionen, ohne Karte und Browser (siehe test/geo.test.js).
(function (root) {
  const R = 6371008.8; // mittlerer Erdradius in Metern
  const rad = (g) => (g * Math.PI) / 180;

  // Horizontale Entfernung zweier Punkte {lat, lng} in Metern (Haversine).
  function distance(a, b) {
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Nötiger Gleitwinkel für eine Strecke. ratio ist null, wenn es nicht abwärts geht.
  function glide(dist, fromHeight, toHeight) {
    const drop = fromHeight - toHeight;
    return {
      dist,
      drop,
      angle: dist > 0 ? (Math.atan2(drop, dist) * 180) / Math.PI : null,
      ratio: dist > 0 && drop > 0 ? dist / drop : null,
    };
  }

  // Zwischenpunkte entlang der Linie, höchstens alle `step` Meter und höchstens `max` Abschnitte.
  function samples(a, b, step, max) {
    const d = distance(a, b);
    const n = Math.max(1, Math.min(max, Math.ceil(d / step)));
    return Array.from({ length: n + 1 }, (_, i) => ({
      lat: a.lat + ((b.lat - a.lat) * i) / n,
      lng: a.lng + ((b.lng - a.lng) * i) / n,
      d: (d * i) / n,
    }));
  }

  // Rechnet eine Strecke durch: nötige Abflughöhen, eigener Gleitweg und zeitlicher Ablauf.
  // legs: [{ track: [{ d, ground }], target, air }], d in Metern ab Abschnittsbeginn, target ist die Höhe,
  //   über der die Ankunft liegen soll. air(k, h, t) liefert { ratio, speed } über Grund zwischen den
  //   Punkten k und k + 1 in der Höhe h, t Sekunden nach dem Abflug, oder null, wenn man dort nicht
  //   vorankommt. Ohne air gelten ratio und speed aus opts.
  // opts: ratio (Gleitzahl), speed und climb (m/s), reserve (m), launch (Start am Boden).
  // Ergebnis: legs mit base, dist, depart, arrive, obstacle, h (Höhe je Punkt), t0, time, ratio und speed
  //   (Mittel über Grund); nonstop: Starthöhe, mit der es ohne Nachsteigen reicht; wing: Gleitweg ab
  //   Start ohne Steigen als [[d, h]]; arrival: dessen Höhe am Ziel; flight: siehe fly().
  // Kommt man nicht voran: { stuck: { leg, k, h, t } }.
  function route(legs, start, opts) {
    const calm = { ratio: opts.ratio, speed: opts.speed };
    const rate = (leg, k, h, t) => (leg.air ? leg.air(k, h, t) : calm);

    // Vorwärts gleiten ab Höhe h und Zeit t. Liefert Höhe und Zeit an jedem Punkt.
    function glideOver(n, h, t) {
      const { track } = legs[n], hs = [h], ts = [t];
      for (let k = 0; k + 1 < track.length; k++) {
        const dist = track[k + 1].d - track[k].d, go = rate(legs[n], k, h, t);
        if (!go) return { stuck: { leg: n, k, h, t } };
        h -= dist / go.ratio;
        t += dist / go.speed;
        hs.push(h);
        ts.push(t);
      }
      return { h: hs, t: ts };
    }
    // Rückwärts: kleinste Höhe am Anfang, um über allem Gelände zu bleiben und am Ende `goal` zu haben.
    // clock: wann man ungefähr an jedem Punkt ist.
    function need(n, goal, clock) {
      const { track } = legs[n];
      let h = goal, obstacle = null; // Entfernung zum Gelände, das die Höhe bestimmt; null: das Ziel bestimmt sie
      for (let k = track.length - 1; k >= 0; k--) {
        const { d, ground } = track[k];
        if (k + 1 < track.length) {
          const go = rate(legs[n], k, h, clock[k]);
          if (!go) return { stuck: { leg: n, k, h, t: clock[k] } };
          h += (track[k + 1].d - d) / go.ratio;
        }
        // Vom Startplatz weg baut sich der Abstand zum Hang erst auf: die Reserve wächst über 1 km.
        const near = n === 0 && opts.launch;
        if (near && d > 0 && d < 200) continue;
        const low = ground + opts.reserve * (near ? Math.min(1, d / 1000) : 1);
        if (low > h + 0.5) {
          h = low;
          obstacle = d;
        }
      }
      return { h, obstacle };
    }

    // Eigener Gleitweg ab Start
    const wing = [[0, start]], wingClock = [];
    let arrival = start, t = 0, base = 0;
    for (let n = 0; n < legs.length; n++) {
      const path = arrival === null ? { stuck: true } : glideOver(n, arrival, t), { track } = legs[n];
      if (path.stuck) { // der Rest nur als Schätzung für die Uhrzeit
        arrival = null;
        wingClock.push(track.map((q) => t + q.d / opts.speed));
      } else {
        path.h.forEach((h, k) => k && wing.push([base + track[k].d, h]));
        wingClock.push(path.t);
        arrival = path.h.at(-1);
      }
      t = wingClock[n].at(-1);
      base += track.at(-1).d;
    }
    let nonstop = -Infinity;
    for (let n = legs.length - 1; n >= 0; n--) {
      const low = need(n, Math.max(nonstop, legs[n].target + opts.reserve), wingClock[n]);
      nonstop = low.stuck ? Infinity : low.h;
      if (low.stuck) break;
    }

    // Die nötige Höhe hängt vom Wind ab, der Wind von der Uhrzeit, und die von Höhe und Steigen davor:
    // ein paar Mal durchrechnen, bis sich die Zeiten nicht mehr ändern.
    let clock = wingClock;
    for (let round = 0; ; round++) {
      let base = 0;
      const out = [];
      for (let n = 0; n < legs.length; n++) {
        const low = need(n, legs[n].target + opts.reserve, clock[n]);
        if (low.stuck) return low;
        const path = glideOver(n, low.h, clock[n][0]);
        if (path.stuck) return path;
        const dist = legs[n].track.at(-1).d, arrive = path.h.at(-1), time = path.t.at(-1) - path.t[0];
        out.push({ base, dist, depart: low.h, arrive, obstacle: low.obstacle, h: path.h, t0: path.t[0], time,
          ratio: dist ? dist / (low.h - arrive) : opts.ratio, speed: dist ? dist / time : opts.speed });
        base += dist;
      }
      const flight = fly(out, start, opts.climb, glideOver);
      if (flight.stuck) return flight;
      const next = flight.parts.filter((p) => p.kind === "glide").map((p) => p.t);
      const change = Math.max(...next.map((ts, n) => Math.max(Math.abs(ts[0] - clock[n][0]), Math.abs(ts.at(-1) - clock[n].at(-1)))));
      if (change < 20 || round === 7) return { legs: out, nonstop, wing, arrival, flight };
      clock = next;
    }
  }

  // Zeitlicher Ablauf des Flugs: gleiten, und an einem Punkt nur steigen, wenn die Höhe für den
  // nächsten Abschnitt nicht reicht. Gleitstücke haben Höhe und Zeit je Punkt in h und t.
  function fly(legs, start, climb, glideOver) {
    const parts = [];
    let h = start, t = 0;
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i];
      if (l.depart - h > 5) {
        const time = (l.depart - h) / climb;
        parts.push({ kind: "climb", leg: i, d0: l.base, d1: l.base, h0: h, h1: l.depart, t0: t, t1: t + time });
        h = l.depart;
        t += time;
      }
      const path = glideOver(i, h, t);
      if (path.stuck) return path;
      parts.push({ kind: "glide", leg: i, d0: l.base, d1: l.base + l.dist, h0: h, h1: path.h.at(-1), t0: t, t1: path.t.at(-1), ...path });
      h = path.h.at(-1);
      t = path.t.at(-1);
    }
    return { parts, time: t };
  }

  // Zustand zur Zeit t: Abschnitt, Strecke ab Start (d) und Höhe (h). legs: wie bei route(), für die Strecke je Punkt.
  function flightAt({ parts, time }, legs, t) {
    const at = Math.max(0, Math.min(time, t));
    const p = parts.find((q) => at < q.t1) ?? parts[parts.length - 1];
    const part = (a, b) => (b > a ? (at - a) / (b - a) : 1);
    if (p.kind === "climb") return { kind: p.kind, leg: p.leg, d: p.d0, h: p.h0 + (p.h1 - p.h0) * part(p.t0, p.t1) };
    let lo = 0, hi = p.t.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p.t[mid] <= at) lo = mid; else hi = mid;
    }
    const f = part(p.t[lo], p.t[hi]), { track } = legs[p.leg];
    return { kind: p.kind, leg: p.leg, d: p.d0 + track[lo].d + (track[hi].d - track[lo].d) * f, h: p.h[lo] + (p.h[hi] - p.h[lo]) * f };
  }

  // Lage eines Punkts im Höhenkachel-Raster: globale Pixelkoordinaten (Web Mercator, 256 px).
  function pixel(lat, lng, z) {
    const size = 256 * 2 ** z;
    const s = Math.sin(rad(lat));
    return {
      x: ((lng + 180) / 360) * size,
      y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size,
    };
  }

  // Terrarium-Kodierung: Höhe in Metern aus RGB.
  const decode = (r, g, b) => r * 256 + g + b / 256 - 32768;

  const api = { distance, glide, samples, route, flightAt, pixel, decode };
  if (typeof module !== "undefined") module.exports = api;
  else root.Geo = api;
})(this);
