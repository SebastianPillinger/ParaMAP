// Lufträume aus OpenAir-Dateien: lesen, Höhen rechnen, mit dem geplanten Flug vergleichen.
// Ohne Karte und Browser (siehe test/airspace.test.js).
(function (root) {
  const RAD = Math.PI / 180, NM = 1852, FT = 0.3048, R = 6371008.8;
  // Darin darf man ohne Freigabe oder Funk fliegen, oder sie sind nur zur Information da.
  const FREE = new Set(["E", "F", "G"]);
  const INFO = new Set(["FIR", "UIR", "FIS", "ACCSEC", "VFRSEC", "ASRA", "GSEC", "GLIDING", "W", "TRZ"]);
  const CLOSED = new Set(["CTR", "P", "R", "GP", "RMZ", "TMZ", "TRA", "TSA", "TFR", "MATZ", "ATZ", "OFR"]);

  function coord(text) {
    const m = text.match(/([\d:.\s]+?)\s*([NS])[\s,]*([\d:.\s]+?)\s*([EWO])/i);
    if (!m) return null;
    const deg = (s) => s.trim().split(/[:\s]+/).reduce((sum, v, i) => sum + Number(v) / 60 ** i, 0);
    const lat = deg(m[1]) * (/s/i.test(m[2]) ? -1 : 1), lng = deg(m[3]) * (/w/i.test(m[4]) ? -1 : 1);
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  }

  // Grenze in Metern: ref ist "msl", "agl" oder "fl". Flugflächen gelten hier bei Normaldruck.
  function limit(text) {
    const t = text.trim().toUpperCase();
    if (/^(GND|SFC|GROUND|SURFACE)/.test(t)) return { ref: "agl", m: 0, text: "GND" };
    if (/^UNL/.test(t)) return { ref: "msl", m: Infinity, text: "unbegrenzt" };
    const fl = t.match(/^F\s*L?\s*(\d+)/);
    if (fl) return { ref: "fl", m: Number(fl[1]) * 100 * FT, text: `FL ${Number(fl[1])}` };
    const v = t.match(/(\d+(?:\.\d+)?)\s*(FT|F|M(?!SL))?/);
    if (!v) return null;
    const m = Number(v[1]) * (v[2] === "M" ? 1 : FT);
    const ref = /AGL|GND|SFC|ASFC/.test(t) ? "agl" : /STD/.test(t) ? "fl" : "msl";
    return { ref, m, text: `${Math.round(m)} m${ref === "agl" ? " über Grund" : ""}` };
  }
  const height = (l, ground) => (l.ref === "agl" ? ground + l.m : l.m);

  function offset(c, bearing, dist) {
    const la = c.lat * RAD, d = dist / R, b = bearing * RAD;
    const lat = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lng = Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat));
    return { lat: lat / RAD, lng: c.lng + lng / RAD };
  }
  function polar(c, p) {
    const dLng = (p.lng - c.lng) * RAD, a = c.lat * RAD, b = p.lat * RAD;
    const y = Math.sin(dLng) * Math.cos(b), x = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dLng);
    const h = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(dLng / 2) ** 2;
    return { bearing: Math.atan2(y, x) / RAD, dist: 2 * R * Math.asin(Math.min(1, Math.sqrt(h))) };
  }
  function arc(c, dist, from, to, cw) {
    const turn = cw ? (((to - from) % 360) + 360) % 360 : -((((from - to) % 360) + 360) % 360);
    const n = Math.max(1, Math.ceil(Math.abs(turn) / 5));
    return Array.from({ length: n + 1 }, (_, i) => offset(c, from + (turn * i) / n, dist));
  }

  // Liefert { list, broken }: broken zählt Lufträume, die sich nicht lesen ließen.
  function parse(text) {
    const list = [];
    let broken = 0, a = null, center = null, cw = true;
    const finish = () => {
      if (!a) return;
      const shown = !a.never;
      if (a.points.length >= 3 && a.floor && a.ceiling && !a.bad) { if (shown) list.push(complete(a)); } else broken++;
      a = null;
    };
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/\*.*$/, "").trim();
      const m = line.match(/^([A-Z]{1,2})\s+(.*)$/i);
      if (!m) continue;
      const key = m[1].toUpperCase(), value = m[2].trim();
      if (key === "AC") {
        finish();
        a = { cls: value.toUpperCase(), type: "", name: "", points: [], floor: null, ceiling: null, timed: false };
        center = null;
        cw = true;
      }
      if (!a) continue;
      if (key === "AN") a.name = value;
      else if (key === "AY") a.type = value.toUpperCase();
      else if (key === "AL") a.floor = limit(value);
      else if (key === "AH") a.ceiling = limit(value);
      else if (key === "AA") { if (/^NONE$/i.test(value)) a.never = true; else a.timed = true; }
      else if (key === "V") {
        const v = value.match(/^([XDW])\s*=\s*(.*)$/i);
        if (v && /x/i.test(v[1])) { center = coord(v[2]); if (!center) a.bad = true; }
        if (v && /d/i.test(v[1])) cw = !v[2].trim().startsWith("-");
      } else if (key === "DP") {
        const p = coord(value);
        if (p) a.points.push(p); else a.bad = true;
      } else if (key === "DC") {
        if (center && Number(value) > 0) a.points.push(...arc(center, Number(value) * NM, 0, 359.99, true)); else a.bad = true;
      } else if (key === "DA") {
        const [r, from, to] = value.split(",").map(Number);
        if (center && r > 0 && Number.isFinite(from) && Number.isFinite(to)) a.points.push(...arc(center, r * NM, from, to, cw));
        else a.bad = true;
      } else if (key === "DB") {
        const [p, q] = value.split(",").map(coord);
        if (center && p && q) {
          const s = polar(center, p), e = polar(center, q);
          a.points.push(p, ...arc(center, s.dist, s.bearing, e.bearing, cw).slice(1, -1), q);
        } else a.bad = true;
      }
    }
    finish();
    return { list, broken };
  }

  function complete({ cls, type, name, points, floor, ceiling, timed }) {
    const has = (set) => set.has(type) || set.has(cls);
    // warn: Freigabe, Funk oder Verbot. Gefahrengebiete und Unbekanntes werden ebenfalls gemeldet.
    const level = has(CLOSED) ? "warn" : has(INFO) || FREE.has(cls) ? "free" : /^[ABCD]$/.test(cls) ? "warn" : "hint";
    const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
    return {
      name: name || "ohne Namen", kind: type && type !== cls && type !== "NONE" ? `${cls} ${type}` : cls, level, timed, points, floor, ceiling,
      box: [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)],
    };
  }

  function inside(space, p) {
    const [s, w, n, e] = space.box;
    if (p.lat < s || p.lat > n || p.lng < w || p.lng > e) return false;
    let odd = false;
    const q = space.points;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++)
      if (q[i].lat > p.lat !== q[j].lat > p.lat &&
        p.lng < ((q[j].lng - q[i].lng) * (p.lat - q[i].lat)) / (q[j].lat - q[i].lat) + q[i].lng) odd = !odd;
    return odd;
  }

  // Wo die Strecke unter, in oder über Lufträumen liegt. track: [{ lat, lng, d, ground, h: [Flughöhen] }].
  // Ergebnis je Luftraum: spans (Stücke der Strecke mit Unter- und Obergrenze) und hits (Stücke, in denen man drin ist).
  function along(spaces, track) {
    return spaces.filter((s) => s.level !== "free").map((space) => {
      const spans = [], hits = [];
      let span = null, hit = null;
      for (const q of track) {
        if (!inside(space, q)) { span = hit = null; continue; }
        const lo = height(space.floor, q.ground), hi = height(space.ceiling, q.ground);
        if (!span) spans.push((span = []));
        span.push({ d: q.d, lo, hi });
        if (Math.max(...q.h) >= lo && Math.min(...q.h) <= hi) {
          if (!hit) hits.push((hit = { from: q.d, to: q.d, lo, hi }));
          hit.to = q.d;
        } else hit = null;
      }
      return { space, spans, hits };
    }).filter((r) => r.spans.length);
  }

  const api = { parse, limit, coord, inside, along };
  if (typeof module !== "undefined") module.exports = api;
  else root.Airspace = api;
})(this);
