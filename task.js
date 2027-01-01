// Streckenplanung: Wind, Wertung, FAI-Bereiche und Zylinder. Ohne Karte und Browser (siehe test/task.test.js).
(function (root) {
  const Geo = typeof module !== "undefined" ? require("./geo.js") : root.Geo;
  const RAD = Math.PI / 180;
  const EARTH = 6371008.8;

  // Kurs von a nach b in Grad, für die auf der Karte gerade Linie.
  function bearing(a, b) {
    const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * RAD);
    return ((Math.atan2(x, b.lat - a.lat) / RAD) + 360) % 360;
  }

  // Gleitzahl und Geschwindigkeit über Grund auf einem Kurs. Der Schirm hält gegen den Seitenwind vor.
  // wind: { from: Grad, speed: m/s }, speed: Eigengeschwindigkeit in m/s. null, wenn man nicht vorankommt.
  function overGround(course, { ratio, speed, wind }) {
    const angle = (wind.from - course) * RAD;
    const cross = wind.speed * Math.sin(angle);
    if (Math.abs(cross) >= speed) return null;
    const ground = Math.sqrt(speed * speed - cross * cross) - wind.speed * Math.cos(angle);
    return ground < 1 ? null : { ratio: (ratio * ground) / speed, speed: ground };
  }

  // Windvektoren auf verschiedenen Höhen: [{ h, from, speed }], dazwischen gemittelt.
  function windAt(levels, h) {
    const list = [...levels].sort((a, b) => a.h - b.h);
    const vec = (l) => [l.speed * Math.sin(l.from * RAD), l.speed * Math.cos(l.from * RAD)];
    const i = list.findIndex((l) => l.h >= h);
    if (i <= 0) { // unter der tiefsten oder über der höchsten Fläche gilt die nächste
      const l = i === 0 ? list[0] : list[list.length - 1];
      return { from: l.from, speed: l.speed };
    }
    const a = list[i - 1], b = list[i], f = (h - a.h) / (b.h - a.h), p = vec(a), q = vec(b);
    const x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f;
    return { from: (Math.atan2(x, y) / RAD + 360) % 360, speed: Math.hypot(x, y) };
  }

  // Wertung nach den Regeln des World XContest: freie Strecke über höchstens 3 Wendepunkte, flaches oder
  // FAI-Dreieck (kürzeste Seite mindestens 28 %), Lücke unter 20 %, unter 5 % gilt es als geschlossen.
  // Start, Ende und Wendepunkte dürfen auch mitten auf einem Abschnitt liegen, in Schritten von rund 1/60.
  function score(stops) {
    let length = 0;
    for (let i = 1; i < stops.length; i++) length += Geo.distance(stops[i - 1], stops[i]);
    if (!length) return null;
    const pts = [stops[0]];
    for (let i = 1; i < stops.length; i++)
      pts.push(...Geo.samples(stops[i - 1], stops[i], length / 60, 60).slice(1));
    const n = pts.length;
    const D = pts.map((a) => pts.map((b) => Geo.distance(a, b)));

    let far = new Array(n).fill(0);
    for (let leg = 0; leg < 4; leg++) {
      const next = far.slice();
      for (let b = 1; b < n; b++) for (let a = 0; a < b; a++) next[b] = Math.max(next[b], far[a] + D[a][b]);
      far = next;
    }
    const free = Math.max(...far);
    let best = { kind: "frei", closed: false, dist: free, points: free / 1000, corners: null, gap: null };

    // gap[i][k]: kleinster Abstand zwischen einem Punkt bis i und einem Punkt ab k
    const gap = D.map((row) => row.slice());
    for (let i = 0; i < n; i++)
      for (let k = n - 1; k >= i; k--)
        gap[i][k] = Math.min(D[i][k], i > 0 ? gap[i - 1][k] : Infinity, k < n - 1 ? gap[i][k + 1] : Infinity);
    for (let i = 0; i < n - 2; i++)
      for (let k = i + 2; k < n; k++)
        for (let j = i + 1; j < k; j++) {
          const a = D[i][j], b = D[j][k], c = D[i][k], round = a + b + c, open = gap[i][k];
          if (!(open < 0.2 * round)) continue;
          const fai = Math.min(a, b, c) >= 0.28 * round, closed = open < 0.05 * round;
          const points = ((round - open) / 1000) * (fai ? (closed ? 1.6 : 1.4) : closed ? 1.4 : 1.2);
          if (points > best.points)
            best = { kind: fai ? "fai" : "flach", closed, dist: round - open, points, corners: [pts[i], pts[j], pts[k]], gap: open };
        }
    return best;
  }

  // Ebene Koordinaten in Metern rund um `mid` und zurück.
  function plane(mid) {
    const k = EARTH * RAD, c = Math.cos(mid.lat * RAD);
    return {
      to: (p) => ({ x: (p.lng - mid.lng) * k * c, y: (p.lat - mid.lat) * k }),
      from: ({ x, y }) => ({ lat: mid.lat + y / k, lng: mid.lng + x / (k * c) }),
    };
  }

  // Die zwei Bereiche, in denen ein dritter Wendepunkt zu a und b ein FAI-Dreieck ergibt.
  function faiAreas(a, b) {
    const pl = plane({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 });
    const A = pl.to(a), B = pl.to(b), c = Math.hypot(B.x - A.x, B.y - A.y);
    if (c < 100) return [];
    const ux = (B.x - A.x) / c, uy = (B.y - A.y) / c;
    const lo = c / 0.44, hi = c / 0.28, N = 40, edge = []; // möglicher Gesamtumfang, [|AC|, |BC|]
    for (let i = 0; i <= N; i++) { const s = lo + ((hi - lo) * i) / N; edge.push([0.28 * s, 0.72 * s - c]); }
    for (let i = 1; i <= N; i++) { const p = 0.28 + (0.16 * i) / N; edge.push([p * hi, (0.72 - p) * hi]); }
    for (let i = N - 1; i > 0; i--) { const s = lo + ((hi - lo) * i) / N; edge.push([0.72 * s - c, 0.28 * s]); }
    return [1, -1].map((side) => edge.map(([p, q]) => {
      const along = (p * p - q * q + c * c) / (2 * c);
      const off = side * Math.sqrt(Math.max(0, p * p - along * along));
      return pl.from({ x: A.x + ux * along - uy * off, y: A.y + uy * along + ux * off });
    }));
  }

  // Kürzester Weg vom ersten Punkt durch alle Zylinder. stops: [{ lat, lng, r }], r in Metern.
  function shortest(stops) {
    const pl = plane(stops[Math.floor(stops.length / 2)]);
    const c = stops.map((s) => ({ ...pl.to(s), r: s.r || 0 }));
    const p = c.map(({ x, y }) => ({ x, y }));
    const len = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const onCircle = (o, t) => ({ x: o.x + o.r * Math.cos(t), y: o.y + o.r * Math.sin(t) });
    for (let round = 0; round < 300; round++) {
      let moved = 0;
      for (let i = 1; i < p.length; i++) {
        const o = c[i], a = p[i - 1], b = p[i + 1];
        if (!o.r) continue;
        let q;
        if (!b) {
          const d = len(a, o);
          q = d <= o.r ? a : { x: o.x + ((a.x - o.x) * o.r) / d, y: o.y + ((a.y - o.y) * o.r) / d };
        } else {
          const l = len(a, b) ** 2;
          const f = l ? Math.max(0, Math.min(1, ((o.x - a.x) * (b.x - a.x) + (o.y - a.y) * (b.y - a.y)) / l)) : 0;
          q = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
          if (len(q, o) > o.r) { // die Gerade verfehlt den Zylinder: besten Punkt am Rand suchen
            let lo = Math.atan2(a.y - o.y, a.x - o.x), turn = Math.atan2(b.y - o.y, b.x - o.x) - lo;
            turn = Math.atan2(Math.sin(turn), Math.cos(turn));
            let hi = lo + turn;
            const cost = (t) => { const s = onCircle(o, t); return len(a, s) + len(s, b); };
            for (let k = 0; k < 60; k++) {
              const m1 = lo + (hi - lo) * 0.382, m2 = lo + (hi - lo) * 0.618;
              if (cost(m1) < cost(m2)) hi = m2; else lo = m1;
            }
            q = onCircle(o, (lo + hi) / 2);
          }
        }
        moved = Math.max(moved, len(q, p[i]));
        p[i] = { x: q.x, y: q.y };
      }
      if (moved < 0.1) break;
    }
    const path = p.map(pl.from);
    return { path, dist: path.slice(1).reduce((sum, q, i) => sum + Geo.distance(path[i], q), 0) };
  }

  const api = { bearing, overGround, windAt, score, faiAreas, shortest };
  if (typeof module !== "undefined") module.exports = api;
  else root.Task = api;
})(this);
