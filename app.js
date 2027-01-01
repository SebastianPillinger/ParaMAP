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
const labels = austria("bmapoverlay", "normal", "png", 19);

const layers = {
  "Topografisch": tiles("https://a.tile.opentopomap.org/{z}/{x}/{y}.png", 17,
    `Kartendaten: ${OSM}, SRTM | Darstellung: © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`),
  "Farbrelief": reliefLayer({ maxZoom: 19, maxNativeZoom: 14 }),
  "Outdoor (Wege und Radrouten)": tiles("https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png", 19,
    `<a href="https://www.cyclosm.org">CyclOSM</a> | Kartendaten: ${OSM}`),
  "Straßenkarte": tiles("https://tile.openstreetmap.org/{z}/{x}/{y}.png", 19, OSM),
  "Luftbild (nur Österreich)": austria("bmaporthofoto30cm", "normal", "jpeg", 19),
  "Geländerelief (nur Österreich)": austria("bmapgelaende", "grau", "jpeg", 17),
};

// Einstellungen bleiben beim nächsten Öffnen erhalten, falls der Browser das Speichern erlaubt.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* ohne Speicher weiter */ } },
};
const chosen = store.get("kartendarstellung") ?? "";
(Object.hasOwn(layers, chosen) ? layers[chosen] : layers["Topografisch"]).addTo(map);
const peaks = peakLayer();
if (store.get("gipfel") !== "aus") peaks.addTo(map);
labels.setZIndex(5); // immer über der Grundkarte
if (store.get("orte") === "an") labels.addTo(map);

// Thermik und Flugwege von thermal.kk7.ch. Die Nutzungsregeln dort verlangen ?src=, erlauben nur
// den nicht kommerziellen Gebrauch und verbieten das Laden auf Vorrat. Webseiten müssen einen gültigen
// Referer senden. Das geht nur auf der veröffentlichten Seite, nicht bei lokal geöffneter Datei.
const hosted = location.protocol !== "file:";
const kk7Url = (kind) =>
  `https://thermal.kk7.ch/tiles/${kind}_${$("season").value}_${$("daytime").value}/{z}/{x}/{y}.png` +
  `?src=${location.hostname}`;
for (const id of ["season", "daytime"]) {
  const saved = store.get(id);
  if ([...$(id).options].some((o) => o.value === saved)) $(id).value = saved;
}
const kk7 = (kind, maxNativeZoom, options) => tiles(kk7Url(kind), maxNativeZoom,
  '<a href="https://thermal.kk7.ch">thermal.kk7.ch</a> ' +
  '<a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC-BY-NC-SA</a>',
  { tms: true, keepBuffer: 0, ...options });
const thermals = kk7("thermals", 12, { opacity: 0.6, zIndex: 3 });
const skyways = kk7("skyways", 13, { opacity: 0.45, zIndex: 4 });
const overlays = [
  { key: "gipfel", title: "Gipfelnamen", layer: peaks },
  ...(hosted ? [
    { key: "thermik", title: "Thermik", layer: thermals },
    { key: "flugwege", title: "Typische Flugwege", layer: skyways },
  ] : []),
  { key: "orte", title: "Orte und Straßen (nur Österreich)", layer: labels },
];
if (hosted && store.get("thermik") === "an") thermals.addTo(map);
if (hosted && store.get("flugwege") === "an") skyways.addTo(map);
const showKk7Options = () => {
  $("kk7").hidden = !map.hasLayer(thermals) && !map.hasLayer(skyways);
};
showKk7Options();
for (const id of ["season", "daytime"]) {
  $(id).onchange = () => {
    store.set(id, $(id).value);
    thermals.setUrl(kk7Url("thermals"));
    skyways.setUrl(kk7Url("skyways"));
  };
}
L.control.layers(layers, Object.fromEntries(overlays.map((o) => [o.title, o.layer])), { collapsed: window.innerWidth <= 700 }).addTo(map);
map.on("baselayerchange", (e) => store.set("kartendarstellung", e.name));
const remember = (state) => (e) => {
  store.set(overlays.find((o) => o.layer === e.layer).key, state);
  showKk7Options();
};
map.on("overlayadd", remember("an"));
map.on("overlayremove", remember("aus"));
map.attributionControl.addAttribution(
  'Gipfel: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://overturemaps.org">Overture Maps</a>');

const line = L.polyline([], { color: "#c2185b", weight: 4, interactive: false }).addTo(map);
// Unsichtbare, breitere Linie darüber: ein Klick darauf fügt einen Zwischenpunkt ein.
const hitLine = L.polyline([], { weight: 22, opacity: 0, bubblingMouseEvents: false }).addTo(map);
const handles = []; // Plus-Griffe in der Mitte der Abschnitte; handles[i] gehört zu Abschnitt i
// { marker, ground: Geländehöhe, custom: eigene Höhe, peak: Name des Gipfels an dieser Stelle }
// ground ist null, solange geladen wird.
const points = [];
let profileRun = 0;
let flightData = null; // geplante Strecke für den 3D-Flug
let redraw = null; // zeichnet das Profil nach einer Größenänderung neu

const height = (p) => p.custom ?? p.ground;
const showError = (text) => {
  $("error").textContent = text || "";
  $("error").hidden = !text;
};

async function loadHeight(p) {
  const pos = p.marker.getLatLng();
  p.ground = null;
  p.peak = null;
  render();
  peakNear(pos, 150).then((found) => {
    if (!found || !points.includes(p) || !p.marker.getLatLng().equals(pos)) return;
    p.peak = found;
    render();
  });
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

// Setzt einen Punkt an Stelle `index` der Strecke, die folgenden rücken nach.
function insert(latlng, index) {
  const marker = L.marker(latlng, {
    draggable: true,
    icon: L.divIcon({ className: "pin", iconSize: [26, 26] }),
  }).addTo(map);
  const p = { marker, ground: null, custom: null, peak: null };
  points.splice(index, 0, p);
  marker.on("drag", drawLine);
  marker.on("dragend", () => {
    p.custom = null;
    loadHeight(p);
  });
  loadHeight(p);
}

map.on("click", (e) => insert(e.latlng, points.length));
hitLine.on("click", (e) => {
  const at = points.map((p) => map.latLngToLayerPoint(p.marker.getLatLng()));
  let best = 1, min = Infinity;
  for (let i = 1; i < at.length; i++) {
    const d = L.LineUtil.pointToSegmentDistance(e.layerPoint, at[i - 1], at[i]);
    if (d < min) { min = d; best = i; }
  }
  insert(e.latlng, best);
});

function addHandle() {
  const handle = L.marker([0, 0], {
    draggable: true, keyboard: false, zIndexOffset: -500, title: "Zwischenpunkt einfügen",
    icon: L.divIcon({ className: "plus", html: "+", iconSize: [22, 22] }),
  }).addTo(map);
  const index = () => handles.indexOf(handle) + 1;
  handle.on("click", () => insert(handle.getLatLng(), index()));
  handle.on("drag", () => {
    const route = points.map((p) => p.marker.getLatLng());
    route.splice(index(), 0, handle.getLatLng());
    line.setLatLngs(route);
  });
  handle.on("dragend", () => insert(handle.getLatLng(), index()));
  handles.push(handle);
}

// Die Griffe werden weiterverwendet statt neu angelegt, sonst ginge der Klick beim Loslassen an die Karte.
function placeHandles() {
  const at = points.map((p) => map.latLngToLayerPoint(p.marker.getLatLng()));
  while (handles.length < at.length - 1) addHandle();
  while (handles.length > Math.max(0, at.length - 1)) handles.pop().remove();
  handles.forEach((handle, i) => {
    handle.setLatLng(map.layerPointToLatLng(at[i].add(at[i + 1]).divideBy(2)));
    handle.getElement().hidden = at[i].distanceTo(at[i + 1]) < 70; // sonst verdeckt er die Punkte
  });
}
map.on("zoomend", placeHandles);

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
for (const id of ["ratio", "reserve"]) {
  const saved = store.get(id);
  if (saved && Number(saved) >= 0) $(id).value = saved;
  $(id).oninput = () => {
    store.set(id, $(id).value);
    render();
  };
}
$("fly").onclick = async () => {
  const stops = points.map((p, i) => {
    const { lat, lng } = p.marker.getLatLng();
    return { lat, lng, name: name(i), ground: p.ground ?? height(p) };
  });
  const ratio = $("ratio").valueAsNumber > 0 ? $("ratio").valueAsNumber : 8;
  const route = flightData ?? {
    legs: [], plan: null, ratio, reserve: Math.max(0, $("reserve").valueAsNumber || 0),
    start: points[0].custom ?? points[0].ground + 100, // ohne eigene Höhe 100 m über dem Boden
  };
  $("fly").disabled = true;
  try {
    await Flight3D.open({ ...route, stops, store });
    showError("");
  } catch (e) {
    showError(e.message);
  }
  $("fly").disabled = false;
};
window.addEventListener("resize", () => redraw?.());

function drawLine() {
  const route = points.map((p) => p.marker.getLatLng());
  line.setLatLngs(route);
  hitLine.setLatLngs(route);
  placeHandles();
}

const name = (i) => points[i].peak ?? (i === 0 ? "Start" : i === points.length - 1 ? "Ziel" : `Punkt ${i + 1}`);
const ratioText = (g) =>
  g.ratio ? `1 : ${num(g.ratio, 1)}` : g.drop < 0 ? "geht bergauf" : "kein Gefälle";

function render() {
  drawLine();
  // Nur die Nummer ändern: ein neues Symbol beim Loslassen würde einen Klick auf die Karte auslösen.
  points.forEach((p, i) => (p.marker.getElement().textContent = i + 1));
  $("undo").disabled = $("clear").disabled = !points.length;
  $("hint").hidden = points.length > 1;
  $("insert-hint").hidden = points.length < 2;

  $("points").replaceChildren(...points.map((p, i) => row(p, i)));
  const run = ++profileRun;
  flightData = null;
  const single = points.length === 1 && height(points[0]) !== null;
  $("fly").textContent = points.length === 1 ? "Von hier in 3D losfliegen" : "Strecke in 3D abfliegen";
  $("fly").disabled = !single;
  if (points.length < 2 || points.some((p) => height(p) === null)) {
    $("result").hidden = true;
    if (points.length < 2) showProfile(false);
    return;
  }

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
  $("result").hidden = false;
  showProfile(true);
  planRoute(run, g);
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

function showProfile(on) {
  if (!on) redraw = null;
  if ($("profile-box").hidden === !on) return;
  $("profile-box").hidden = !on;
  map.invalidateSize({ pan: false }); // die Karte wird kleiner oder größer
}

// Lädt das Gelände entlang der Strecke und rechnet die nötigen Abflughöhen aus.
async function planRoute(run, g) {
  const ratio = $("ratio").valueAsNumber;
  const reserve = Math.max(0, $("reserve").valueAsNumber || 0);
  if (!(ratio > 0)) {
    $("plan").hidden = true;
    redraw = null;
    $("profile").replaceChildren();
    return verdict("bad", "Trag die Gleitzahl deines Schirms ein, um die Strecke zu planen.");
  }
  const step = Math.max(30, g.dist / 1500);
  let legs;
  try {
    legs = await Promise.all(points.slice(1).map(async (p, i) => {
      const s = Geo.samples(points[i].marker.getLatLng(), p.marker.getLatLng(), step, 3000);
      const ground = await Promise.all(s.map((q) => elevation(q.lat, q.lng)));
      return { track: s.map((q, k) => ({ d: q.d, ground: ground[k] })), target: height(p) };
    }));
  } catch {
    if (run !== profileRun) return;
    $("plan").hidden = true;
    redraw = null;
    $("profile").replaceChildren();
    return verdict("bad", "Das Gelände entlang der Strecke konnte nicht geladen werden.");
  }
  if (run !== profileRun) return; // Linie wurde inzwischen geändert

  const start = height(points[0]);
  const plan = Geo.plan(legs, { ratio, reserve, launch: points[0].custom === null });
  const missing = plan.nonstop - start;
  const arrival = start - g.dist / ratio - height(points[points.length - 1]);
  if (missing <= 5) {
    verdict("ok", `Vom Start mit ${num(start)} m geht es ohne Nachsteigen bis ans Ziel, ` +
      `Ankunft rund ${num(arrival)} m über dem Zielpunkt.`);
  } else {
    verdict("bad", `Ohne Nachsteigen müsstest du am Start auf ${num(plan.nonstop)} m sein, ` +
      `das sind ${num(missing)} m mehr als eingetragen.`);
  }
  $("plan").hidden = false;
  $("plan").tBodies[0].replaceChildren(...plan.legs.map((leg, i) => planRow(leg, i, legs[i], start, plan)));
  flightData = { legs, plan, start, ratio, reserve };
  $("fly").disabled = false;
  redraw = () => drawProfile(legs, plan, start, ratio);
  redraw();
}

function planRow(leg, i, { track }, start, plan) {
  const tr = document.createElement("tr");
  const cell = (main, ...notes) => {
    const td = document.createElement("td");
    td.append(main, ...notes.filter(Boolean).map((t) => {
      const small = document.createElement("small");
      small.textContent = t;
      return small;
    }));
    return td;
  };
  // Was am Ausgangspunkt fehlt: am Start gegenüber der eigenen Höhe, sonst gegenüber der Ankunft davor.
  const climb = leg.depart - (i === 0 ? start : plan.legs[i - 1].arrive);
  tr.append(
    cell(`${i + 1} → ${i + 2}`, km(leg.dist),
      leg.obstacle > 0 && leg.obstacle < leg.dist && `Gelände bei ${km(leg.obstacle)} zählt`),
    cell(`${num(leg.depart)} m`, `${num(leg.depart - track[0].ground)} m ü. Grund`,
      climb > 5 && `${num(climb)} m steigen`),
    cell(`${num(leg.arrive)} m`, `${num(leg.arrive - track[track.length - 1].ground)} m ü. Grund`));
  return tr;
}

function drawProfile(legs, plan, start, ratio) {
  const svg = $("profile");
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !H) return;
  const left = 52, right = 12, top = 30, bottom = 18;
  const last = plan.legs[plan.legs.length - 1];
  const dist = last.base + last.dist;
  const ground = legs.flatMap(({ track }, i) => track.map((q) => [plan.legs[i].base + q.d, q.ground]));
  const need = plan.legs.flatMap((l) => [[l.base, l.depart], [l.base + l.dist, l.arrive]]);
  const lo = Math.min(...ground.map((q) => q[1]));
  const hi = Math.max(start, ...ground.map((q) => q[1]), ...need.map((q) => q[1]));
  const x = (d) => left + (d / (dist || 1)) * (W - left - right);
  const y = (h) => top + ((hi - h) / (hi - lo || 1)) * (H - top - bottom);
  const pts = (list) => list.map(([d, h]) => `${x(d).toFixed(1)},${y(h).toFixed(1)}`).join(" ");
  const add = (tag, attrs, text) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (text) el.textContent = text;
    svg.append(el);
  };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.replaceChildren();

  add("polygon", { class: "ground", points: `${x(0)},${H - bottom} ${pts(ground)} ${x(dist)},${H - bottom}` });
  // Eigener Gleitweg ab Start, bis er auf den Boden trifft
  const hit = ground.find(([d, h]) => d >= 200 && start - d / ratio < h);
  const end = hit ? hit[0] : dist;
  add("polyline", { class: "wing", points: pts([[0, start], [end, start - end / ratio]]) });

  const stops = [0, ...plan.legs.map((l) => l.base + l.dist)];
  let free = -Infinity; // ab hier ist in der Namenszeile wieder Platz
  stops.forEach((d, i) => {
    add("line", { class: "post", x1: x(d), x2: x(d), y1: 14, y2: H - bottom });
    const end = i === stops.length - 1;
    const room = end ? x(d) - free : x(stops[i + 1]) - x(d);
    const full = `${i + 1} ${name(i)}`;
    const label = full.length * 6.2 < room - 30 ? full : String(i + 1);
    add("text", { x: x(d), y: 10, "text-anchor": i === 0 ? "start" : end ? "end" : "middle" }, label);
    free = x(d) + (i === 0 ? 1 : 0.5) * label.length * 6.2;
  });
  plan.legs.forEach((l, i) => {
    add("polyline", { class: "need", points: pts([[l.base, l.depart], [l.base + l.dist, l.arrive]]) });
    const before = plan.legs[i - 1];
    if (before && l.depart > before.arrive)
      add("line", { class: "climb", x1: x(l.base), x2: x(l.base), y1: y(before.arrive), y2: y(l.depart) });
  });
  let labelEnd = -Infinity;
  plan.legs.forEach((l) => {
    add("circle", { class: "dot", cx: x(l.base), cy: y(l.depart), r: 4 });
    if (x(l.base) < labelEnd) return;
    add("text", { class: "height", x: x(l.base) + 7, y: y(l.depart) - 4 }, `${num(l.depart)} m`);
    labelEnd = x(l.base) + 60;
  });
  add("text", { x: left - 6, y: top + 8, "text-anchor": "end" }, `${num(hi)} m`);
  add("text", { x: left - 6, y: H - bottom, "text-anchor": "end" }, `${num(lo)} m`);
  add("text", { x: left, y: H - 4 }, "0");
  add("text", { x: W - right, y: H - 4, "text-anchor": "end" }, km(dist));
}
