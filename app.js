const $ = (id) => document.getElementById(id);
const num = (v, digits = 0) =>
  v.toLocaleString("de-AT", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const km = (m) => (m < 1000 ? `${num(m)} m` : `${num(m / 1000, 2)} km`);

const map = L.map("map").setView([47.6, 13.4], 8);
L.control.scale({ imperial: false }).addTo(map);
map.attributionControl.addAttribution(
  'Höhen: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>');

const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende';
const tiles = (url, maxNativeZoom, attribution, options) =>
  L.tileLayer(url, { maxZoom: 19, maxNativeZoom, attribution, ...options });
// basemap.at deckt nur Österreich ab.
const austria = (layer, style, type, maxNativeZoom) =>
  tiles(`https://mapsneu.wien.gv.at/basemap/${layer}/${style}/google3857/{z}/{y}/{x}.${type}`, maxNativeZoom,
    'Datenquelle: <a href="https://basemap.at">basemap.at</a>',
    { bounds: [[46.35877, 8.782379], [49.037872, 17.5]] });
const labels = () => austria("bmapoverlay", "normal", "png", 19);

const layers = {
  "Topografisch": tiles("https://a.tile.opentopomap.org/{z}/{x}/{y}.png", 17,
    `Kartendaten: ${OSM}, SRTM | Darstellung: © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`),
  "Straßenkarte": tiles("https://tile.openstreetmap.org/{z}/{x}/{y}.png", 19, OSM),
  "Luftbild (nur Österreich)": L.layerGroup([austria("bmaporthofoto30cm", "normal", "jpeg", 19), labels()]),
  "Geländerelief (nur Österreich)": L.layerGroup([austria("bmapgelaende", "grau", "jpeg", 17), labels()]),
};

// Die gewählte Darstellung bleibt beim nächsten Öffnen erhalten, falls der Browser das Speichern erlaubt.
const STORE = "kartendarstellung";
let chosen = null;
try { chosen = localStorage.getItem(STORE); } catch { /* ohne Speicher weiter */ }
(Object.hasOwn(layers, chosen ?? "") ? layers[chosen] : layers["Topografisch"]).addTo(map);
L.control.layers(layers, null, { collapsed: window.innerWidth <= 700 }).addTo(map);
map.on("baselayerchange", (e) => {
  try { localStorage.setItem(STORE, e.name); } catch { /* ohne Speicher weiter */ }
});

const line = L.polyline([], { color: "#c2185b", weight: 4, interactive: false }).addTo(map);
// { marker, ground: Geländehöhe, custom: eigene Höhe } ; ground ist null, solange geladen wird.
const points = [];
let profileRun = 0;

const height = (p) => p.custom ?? p.ground;
const showError = (text) => {
  $("error").textContent = text || "";
  $("error").hidden = !text;
};

async function loadHeight(p) {
  const pos = p.marker.getLatLng();
  p.ground = null;
  render();
  try {
    const h = await elevation(pos.lat, pos.lng);
    if (!p.marker.getLatLng().equals(pos)) return; // inzwischen verschoben
    p.ground = h;
    showError("");
  } catch {
    showError("Die Geländehöhe konnte nicht geladen werden. Du kannst die Höhe unten selbst eintragen.");
  }
  render();
}

map.on("click", (e) => {
  const marker = L.marker(e.latlng, {
    draggable: true,
    icon: L.divIcon({ className: "pin", iconSize: [26, 26] }),
  }).addTo(map);
  const p = { marker, ground: null, custom: null };
  points.push(p);
  marker.on("drag", drawLine);
  marker.on("dragend", () => {
    p.custom = null;
    loadHeight(p);
  });
  loadHeight(p);
});

function remove(p) {
  p.marker.remove();
  points.splice(points.indexOf(p), 1);
  render();
}
$("undo").onclick = () => remove(points[points.length - 1]);
$("clear").onclick = () => {
  points.splice(0).forEach((p) => p.marker.remove());
  showError("");
  render();
};
$("ratio").oninput = render;

function drawLine() {
  line.setLatLngs(points.map((p) => p.marker.getLatLng()));
}

const name = (i) => (i === 0 ? "Start" : i === points.length - 1 ? "Ziel" : `Punkt ${i + 1}`);
const ratioText = (g) =>
  g.ratio ? `1 : ${num(g.ratio, 1)}` : g.drop < 0 ? "geht bergauf" : "kein Gefälle";

function render() {
  drawLine();
  // Nur die Nummer ändern: ein neues Symbol beim Loslassen würde einen Klick auf die Karte auslösen.
  points.forEach((p, i) => (p.marker.getElement().textContent = i + 1));
  $("undo").disabled = $("clear").disabled = !points.length;
  $("hint").hidden = points.length > 1;

  $("points").replaceChildren(...points.map((p, i) => row(p, i)));
  $("result").hidden = true;
  const run = ++profileRun;
  if (points.length < 2 || points.some((p) => height(p) === null)) return;

  const dist = points.slice(1).reduce(
    (sum, p, i) => sum + Geo.distance(points[i].marker.getLatLng(), p.marker.getLatLng()), 0);
  const g = Geo.glide(dist, height(points[0]), height(points[points.length - 1]));
  const rows = [
    ["Nötige Gleitzahl", ratioText(g), true],
    ["Gleitwinkel", g.angle === null ? "–" : `${num(g.angle, 1)}°`, true],
    ["Länge", km(g.dist)],
    ["Höhenunterschied", `${num(g.drop)} m`],
  ];
  $("total").replaceChildren(...rows.flatMap(([k, v, main]) => {
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = k;
    dd.textContent = v;
    if (main) dt.className = dd.className = "main";
    return [dt, dd];
  }));
  verdict("", "Gelände entlang der Linie wird geprüft …");
  $("profile").replaceChildren();
  $("result").hidden = false;
  checkTerrain(run, g);
}

function row(p, i) {
  const li = document.createElement("li");
  if (i > 0) {
    const a = points[i - 1];
    const d = Geo.distance(a.marker.getLatLng(), p.marker.getLatLng());
    const leg = document.createElement("div");
    leg.className = "leg";
    const known = height(a) !== null && height(p) !== null;
    const g = known && Geo.glide(d, height(a), height(p));
    leg.textContent = known
      ? `↓ ${km(d)}, ${num(g.drop)} m, ${ratioText(g)}${g.angle === null ? "" : `, ${num(g.angle, 1)}°`}`
      : `↓ ${km(d)}`;
    li.append(leg);
  }
  const box = document.createElement("div");
  box.className = "row";
  const label = document.createElement("span");
  label.className = "name";
  label.textContent = `${i + 1}. ${name(i)}`;
  const input = document.createElement("input");
  input.type = "number";
  input.step = "1";
  input.setAttribute("aria-label", `Höhe ${name(i)} in Metern`);
  const h = height(p);
  input.value = h === null ? "" : Math.round(h);
  input.placeholder = h === null ? "…" : "";
  input.onchange = () => {
    p.custom = input.value === "" ? null : input.valueAsNumber;
    render();
  };
  const del = document.createElement("button");
  del.type = "button";
  del.textContent = "✕";
  del.setAttribute("aria-label", `${name(i)} löschen`);
  del.onclick = () => remove(p);
  box.append(label, input, "m", del);
  li.append(box);
  if (p.custom !== null && p.ground !== null) {
    const t = document.createElement("div");
    t.className = "terrain";
    t.textContent = `Gelände hier: ${num(p.ground)} m`;
    li.append(t);
  }
  return li;
}

function verdict(cls, text) {
  $("verdict").className = cls;
  $("verdict").textContent = text;
}

// Vergleicht das Gelände mit dem Gleitweg des eigenen Schirms oder, wenn der nicht reicht,
// mit der geraden Linie vom Start zum Ziel.
async function checkTerrain(run, g) {
  const track = [];
  let base = 0;
  const step = Math.max(30, g.dist / 400);
  for (let i = 1; i < points.length; i++) {
    const s = Geo.samples(points[i - 1].marker.getLatLng(), points[i].marker.getLatLng(), step, 400);
    track.push(...s.map((q) => ({ ...q, d: q.d + base })));
    base += s[s.length - 1].d;
  }
  const h0 = height(points[0]);
  let ground = null;
  try {
    ground = await Promise.all(track.map((q) => elevation(q.lat, q.lng)));
  } catch { /* unten gemeldet */ }
  if (run !== profileRun) return; // Linie wurde inzwischen geändert

  const own = $("ratio").valueAsNumber;
  const reach = g.ratio !== null && own >= g.ratio;
  let text = g.ratio === null
    ? "Das Ziel liegt nicht tiefer als der Start und ist im Gleitflug nicht erreichbar."
    : !(own > 0) ? "Trag die Gleitzahl deines Schirms ein, um die Reichweite zu prüfen."
    : reach ? `Die Höhe reicht mit Gleitzahl ${num(own, 1)}, Ankunft rund ${num(g.drop - g.dist / own)} m über dem Zielpunkt.`
    : `Die Höhe reicht mit Gleitzahl ${num(own, 1)} nicht, es fehlen rund ${num(g.dist / own - g.drop)} m Höhe.`;
  let ok = reach;
  if (!ground) {
    ok = false;
    text += " Das Gelände dazwischen konnte nicht geprüft werden.";
  } else {
    const line = track.map((q) => h0 - (g.drop * q.d) / (g.dist || 1));
    const wing = own > 0 ? track.map((q) => h0 - q.d / own) : null;
    const path = reach ? wing : line;
    // Am Start und am Ziel berührt der Weg den Boden. Ein flacher Startplatz soll nicht warnen,
    // deshalb zählt Gelände erst, sobald der Weg frei ist, spätestens aber nach 200 m.
    const free = track.findIndex((q, i) => ground[i] < path[i] - 5 || q.d > 200);
    const hit = track.findIndex((q, i) =>
      free >= 0 && i >= free && ground[i] > path[i] + 5 && q.d < g.dist - 50);
    if (hit >= 0) {
      ok = false;
      text += ` Achtung: ${reach ? "Dein Gleitweg" : "Die Linie zum Ziel"} trifft nach ${km(track[hit].d)} auf Gelände.`;
    }
    drawProfile(track, ground, line, wing, g.dist);
  }
  verdict(ok ? "ok" : "bad", text);
}

function drawProfile(track, ground, line, wing, dist) {
  const W = 308, H = 130, left = 50, bottom = 18, top = 8;
  const all = [...ground, ...line, ...(wing || [])];
  const lo = Math.min(...all), hi = Math.max(...all);
  const x = (d) => left + (d / (dist || 1)) * (W - left - 6);
  const y = (h) => top + ((hi - h) / (hi - lo || 1)) * (H - top - bottom);
  const pts = (hs) => hs.map((h, i) => `${x(track[i].d).toFixed(1)},${y(h).toFixed(1)}`).join(" ");
  const svg = $("profile");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const add = (tag, attrs, text) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (text) el.textContent = text;
    svg.append(el);
  };
  svg.replaceChildren();
  add("polygon", { class: "ground", points: `${x(0)},${H - bottom} ${pts(ground)} ${x(dist)},${H - bottom}` });
  add("polyline", { class: "line", points: pts(line) });
  if (wing) add("polyline", { class: "wing", points: pts(wing) });
  add("text", { x: left - 4, y: top + 8, "text-anchor": "end" }, `${num(hi)} m`);
  add("text", { x: left - 4, y: H - bottom, "text-anchor": "end" }, `${num(lo)} m`);
  add("text", { x: left, y: H - 4 }, "0");
  add("text", { x: W - 6, y: H - 4, "text-anchor": "end" }, km(dist));
}
