// Strecken lesen und schreiben: Link, CUP, GPX, XCTrack. Ohne Karte und Browser (siehe test/files.test.js).
// Eine Strecke ist [{ lat, lng, h, r, name }]: Höhe und Zylinderradius in Metern, h und name dürfen null sein.
(function (root) {
  const MAX = 60; // mehr Punkte sind keine Planung mehr, sondern eine Aufzeichnung
  const clean = (list) => {
    const ok = list.filter((p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180).map((p) => ({
      lat: p.lat, lng: p.lng,
      h: p.h !== null && Number.isFinite(p.h) && p.h > -500 && p.h < 9000 ? Math.round(p.h) : null,
      r: p.r > 0 && p.r <= 400000 ? Math.round(p.r) : null,
      name: p.name ? String(p.name).slice(0, 60) : null,
    }));
    if (ok.length > MAX) throw new Error(`Die Strecke hat ${ok.length} Punkte, möglich sind höchstens ${MAX}.`);
    return ok;
  };

  // ---- Link ----
  function toHash(points, settings) {
    const p = points.map((q) =>
      [q.lat.toFixed(5), q.lng.toFixed(5), q.h ?? "", q.r ?? "", q.name ? encodeURIComponent(q.name) : ""].join(",").replace(/,+$/, ""));
    return `p=${p.join(";")}` + Object.entries(settings).map(([k, v]) => `&${k}=${v}`).join("");
  }
  function fromHash(hash) {
    const parts = Object.fromEntries(hash.replace(/^#/, "").split("&").map((s) => {
      const i = s.indexOf("=");
      return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i + 1)];
    }));
    if (!parts.p) return null;
    const points = parts.p.split(";").map((s) => {
      const [lat, lng, h, r, name] = s.split(",");
      let text = null;
      try { text = name ? decodeURIComponent(name) : null; } catch { /* unlesbarer Name */ }
      return { lat: parseFloat(lat), lng: parseFloat(lng), h: h ? Number(h) : null, r: Number(r) || null, name: text };
    });
    const settings = {};
    for (const k in parts) if (k !== "p" && parts[k] !== "" && Number.isFinite(Number(parts[k]))) settings[k] = Number(parts[k]);
    return { points: clean(points), settings };
  }

  // Namen müssen in CUP eindeutig sein.
  function unique(points) {
    const seen = new Set();
    return points.map((p, i) => {
      const base = (p.name || `Punkt ${i + 1}`).replace(/["\r\n]/g, " ").trim();
      let name = base;
      for (let k = 2; seen.has(name); k++) name = `${base} ${k}`;
      seen.add(name);
      return { ...p, name };
    });
  }

  // ---- CUP, nach der veröffentlichten Beschreibung: github.com/naviter/seeyou_file_formats ----
  function angle(v, width, plus, minus) {
    const total = Math.round(Math.abs(v) * 60000), deg = Math.floor(total / 60000);
    return String(deg).padStart(width, "0") + ((total - deg * 60000) / 1000).toFixed(3).padStart(6, "0") + (v < 0 ? minus : plus);
  }
  function toCup(points, title) {
    const list = unique(points), q = (s) => `"${s}"`;
    const rows = list.map((p, i) =>
      [q(p.name), q(`P${i + 1}`), "", angle(p.lat, 2, "N", "S"), angle(p.lng, 3, "E", "W"), `${(p.h ?? 0).toFixed(1)}m`, 1].join(","));
    const names = [list[0], ...list, list[list.length - 1]].map((p) => q(p.name)); // Start- und Landeplatz zuerst und zuletzt
    const zones = list.map((p, i) =>
      `ObsZone=${i},Style=${i === 0 ? 2 : i === list.length - 1 ? 3 : 1},R1=${p.r || 400}m,A1=180`);
    return ["name,code,country,lat,lon,elev,style", ...rows, "-----Related Tasks-----",
      [q((title || "Strecke").replace(/["\r\n]/g, " ")), ...names].join(","), ...zones, ""].join("\r\n");
  }
  function csv(line) {
    const out = [];
    const re = /\s*(?:"((?:[^"]|"")*)"|([^,]*))\s*(,|$)/y;
    for (let m; (m = re.exec(line)); ) {
      out.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2].trim());
      if (!m[3]) break;
    }
    return out;
  }
  const metres = (s) => {
    const m = /^(-?[\d.]+)\s*(m|ft|km|nm|ml)?$/i.exec((s || "").trim());
    return m ? Number(m[1]) * { m: 1, ft: 0.3048, km: 1000, nm: 1852, ml: 1609.344 }[(m[2] || "m").toLowerCase()] : null;
  };
  const minutes = (s) => {
    const m = /^(\d+)(\d\d\.\d+)([NSEW])$/i.exec((s || "").trim());
    return m ? (Number(m[1]) + Number(m[2]) / 60) * (/[sw]/i.test(m[3]) ? -1 : 1) : NaN;
  };
  function fromCup(text) {
    const lines = text.split(/\r?\n/);
    const split = lines.findIndex((l) => /^-+\s*Related Tasks/i.test(l));
    const none = new Error("In der CUP-Datei ist keine Strecke gespeichert, nur Wegpunkte.");
    if (split < 0) throw none;
    const head = csv(lines[0]).map((s) => s.toLowerCase());
    const at = Object.fromEntries(["name", "lat", "lon", "elev"].map((k) => [k, head.indexOf(k)]));
    if (at.name < 0) Object.assign(at, { name: 0, lat: 3, lon: 4, elev: 5 });
    const read = (c) => ({ name: c[at.name], lat: minutes(c[at.lat]), lng: minutes(c[at.lon]), h: metres(c[at.elev]), r: null });
    const known = new Map(lines.slice(1, split).filter(Boolean).map((l) => { const p = read(csv(l)); return [p.name, p]; }));
    const rest = lines.slice(split + 1).filter((l) => l.trim());
    if (!rest.length) throw none;
    const names = csv(rest[0]).slice(1);
    const task = names.map((n) => (known.has(n) ? { ...known.get(n) } : null));
    for (const l of rest.slice(1)) {
      if (!/^(Options|ObsZone|Point|STARTS)/i.test(l)) break; // nächste Strecke der Datei
      const point = /^Point=(\d+),(.*)$/i.exec(l), zone = /^ObsZone=(\d+),.*?R1=([^,]+)/i.exec(l);
      if (point) task[Number(point[1]) + 1] = read(csv(point[2]));
      if (zone) { const p = task[Number(zone[1]) + 1]; if (p) p.r = metres(zone[2]); }
    }
    const list = clean(task.filter(Boolean));
    // Start- und Landeplatz stehen oft doppelt
    return list.filter((p, i) => !(i > 0 && p.lat === list[i - 1].lat && p.lng === list[i - 1].lng) )
      .map((p, i, all) => (i === 0 && !p.r && list[1] && list[1].lat === p.lat && list[1].lng === p.lng ? { ...p, r: list[1].r } : p));
  }

  // ---- GPX ----
  const xml = (s) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
  function toGpx(points, title) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ParaMAP" xmlns="http://www.topografix.com/GPX/1/1">\n` +
      `<rte><name>${xml(title || "Strecke")}</name>\n` +
      points.map((p, i) => `<rtept lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">` +
        `${p.h === null ? "" : `<ele>${p.h}</ele>`}<name>${xml(p.name || `Punkt ${i + 1}`)}</name></rtept>\n`).join("") + "</rte>\n</gpx>\n";
  }
  function fromGpx(text) { // nur im Browser
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const all = (tag) => [...doc.getElementsByTagNameNS("*", tag)];
    const rte = all("rte")[0];
    const list = rte ? [...rte.getElementsByTagNameNS("*", "rtept")] : all("wpt");
    if (!list.length) throw new Error("In der GPX-Datei ist keine Route gespeichert. Aufgezeichnete Flüge gehen hier nicht.");
    const get = (el, tag) => el.getElementsByTagNameNS("*", tag)[0]?.textContent.trim() || null;
    return clean(list.map((el) => ({
      lat: parseFloat(el.getAttribute("lat")), lng: parseFloat(el.getAttribute("lon")),
      h: get(el, "ele") === null ? null : Number(get(el, "ele")), r: null, name: get(el, "name"),
    })));
  }

  // ---- XCTrack, Beschreibung: xctrack.org/Competition_Interfaces.html ----
  function toXctsk(points) {
    return JSON.stringify({
      taskType: "CLASSIC", version: 1, earthModel: "WGS84",
      turnpoints: unique(points).map((p) => ({
        radius: p.r || 400,
        waypoint: { name: p.name, lat: Number(p.lat.toFixed(6)), lon: Number(p.lng.toFixed(6)), altSmoothed: p.h ?? 0 },
      })),
    });
  }
  function polyline(v) {
    let n = v < 0 ? ~(v << 1) : v << 1, out = "";
    for (; n >= 0x20; n >>= 5) out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
    return out + String.fromCharCode(n + 63);
  }
  function unpolyline(text) {
    const out = [];
    let n = 0, shift = 0;
    for (const c of text) {
      const b = c.charCodeAt(0) - 63;
      n |= (b & 0x1f) << shift;
      shift += 5;
      if (b < 0x20) { out.push(n & 1 ? ~(n >> 1) : n >> 1); n = shift = 0; }
    }
    return out;
  }
  // Inhalt des QR-Codes: mit Zylindern als Aufgabe, sonst als einfache Wegpunkt-Route.
  function toQr(points, cylinders) {
    const t = unique(points).map((p) => ({
      z: [Math.round(p.lng * 1e5), Math.round(p.lat * 1e5), p.h ?? 0, ...(cylinders ? [p.r || 400] : [])].map(polyline).join(""),
      n: p.name,
    }));
    return "XCTSK:" + JSON.stringify(cylinders ? { taskType: "CLASSIC", version: 2, t } : { T: "W", V: 2, t });
  }
  function fromXctsk(text) {
    const task = JSON.parse(text.replace(/^\s*XCTSK:/, ""));
    const short = Array.isArray(task.t);
    const list = short ? task.t : task.turnpoints;
    if (!Array.isArray(list) || !list.length) throw new Error("In der Datei ist keine Strecke gespeichert.");
    return clean(list.map((p) => {
      if (!short) return { lat: p.waypoint.lat, lng: p.waypoint.lon, h: p.waypoint.altSmoothed ?? null, r: p.radius, name: p.waypoint.name };
      const [lng, lat, h, r] = unpolyline(p.z);
      return { lat: lat / 1e5, lng: lng / 1e5, h, r: r ?? null, name: p.n };
    }));
  }

  // Erkennt das Format am Inhalt. { route } oder { airspace: Text }.
  function read(text) {
    const t = text.replace(/^\uFEFF/, "");
    if (/^\s*(XCTSK:)?\s*\{/.test(t)) return { route: fromXctsk(t) };
    if (/<gpx[\s>]/i.test(t.slice(0, 2000))) return { route: fromGpx(t) };
    if (/^\s*AC\s+\S/im.test(t) && /^\s*(DP|DC|DA|DB)\s/im.test(t)) return { airspace: t };
    if (/^-+\s*Related Tasks/im.test(t) || /^"?(name|title)"?,/i.test(t)) return { route: fromCup(t) };
    throw new Error("Dieses Dateiformat kenne ich nicht. Möglich sind CUP, GPX, XCTSK und OpenAir.");
  }
  // Ältere Dateien sind oft Windows-1252 statt UTF-8.
  function decode(buffer) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
    catch { return new TextDecoder("windows-1252").decode(buffer); }
  }

  const api = { toHash, fromHash, toCup, fromCup, toGpx, fromGpx, toXctsk, fromXctsk, toQr, read, decode, clean };
  if (typeof module !== "undefined") module.exports = api;
  else root.Files = api;
})(this);
