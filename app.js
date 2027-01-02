const $ = (id) => document.getElementById(id);
const num = (v, digits = 0) =>
  v.toLocaleString("de-AT", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const km = (m) => (m < 1000 ? `${num(m)} m` : `${num(m / 1000, 2)} km`);

const map = L.map("map", { zoomControl: false }).setView([47.6, 13.4], 8);
L.control.zoom({ position: "topright", zoomInTitle: "Hineinzoomen", zoomOutTitle: "Herauszoomen" }).addTo(map);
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
// Lufträume liegen unter der Strecke und lassen Klicks auf die Karte durch.
map.createPane("air").style.zIndex = 350;
const airLayer = L.layerGroup();
if (store.get("luftraum") !== "aus") airLayer.addTo(map);
const siteLayer = L.layerGroup();
if (store.get("plaetze") !== "aus") siteLayer.addTo(map);
// Die Windkarte braucht einen Worker und damit die Webseite. Sie lädt einige MB, also nie von selbst.
const windMap = windLayer({ store, below: $("wind-slot"), phone: Panel.phone, when: departure });
const overlays = { gipfel: peaks, plaetze: siteLayer, luftraum: airLayer, orte: labels,
  ...(hosted ? { wind: windMap, thermik: thermals, flugwege: skyways } : {}) };
for (const el of document.querySelectorAll("[data-online]")) el.hidden = !hosted;
$("only-online").hidden = hosted;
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
// Schalter für die Ebenen
const switches = [...document.querySelectorAll("[data-layer]")].filter((box) => overlays[box.dataset.layer]);
function showSwitches() {
  for (const box of switches) {
    const { layer } = box.dataset;
    box.checked = map.hasLayer(overlays[layer]);
    const more = document.querySelector(`[data-for="${layer}"]`);
    if (more) more.hidden = !box.checked;
  }
  showKk7Options();
}
for (const box of switches) box.onchange = () => {
  const layer = overlays[box.dataset.layer];
  if (box.checked) layer.addTo(map);
  else layer.remove();
};
map.on("layeradd layerremove", ({ layer }) => {
  const key = Object.keys(overlays).find((k) => overlays[k] === layer);
  if (!key) return;
  store.set(key, map.hasLayer(layer) ? "an" : "aus");
  showSwitches();
});
showSwitches();

// Auswahl des Kartenbilds mit kleinen Vorschaubildern, die auf dieser Seite liegen
const BASES = { "Topografisch": ["topo"], "Farbrelief": ["relief"], "Outdoor (Wege und Radrouten)": ["outdoor", "Outdoor", "Wege, Radrouten"],
  "Straßenkarte": ["strassen", "Straßen"], "Luftbild (nur Österreich)": ["luftbild", "Luftbild", "nur Österreich"],
  "Geländerelief (nur Österreich)": ["gelaende", "Gelände", "nur Österreich"] };
$("bases").append(...Object.entries(BASES).map(([key, [image, title = key, hint]]) => {
  const label = document.createElement("label"), input = document.createElement("input"), img = document.createElement("img");
  const text = document.createElement("span");
  Object.assign(input, { type: "radio", name: "base", checked: map.hasLayer(layers[key]) });
  Object.assign(img, { src: `bilder/karten/${image}.webp`, alt: "", width: 112, height: 72, loading: "lazy" });
  text.textContent = title;
  if (hint) {
    const small = document.createElement("small");
    small.textContent = hint;
    text.append(small);
  }
  input.onchange = () => {
    for (const layer of Object.values(layers)) if (layer !== layers[key]) layer.remove();
    layers[key].addTo(map);
    store.set("kartendarstellung", key);
  };
  label.append(input, img, text);
  return label;
}));
map.attributionControl.addAttribution(
  'Gipfel: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://overturemaps.org">Overture Maps</a>');
{
  // Werkzeuge unter den Zoomknöpfen
  const tools = new L.Control({ position: "topright" });
  tools.onAdd = () => $("map-tools");
  tools.addTo(map);
  L.DomEvent.disableClickPropagation($("map-tools"));
  // Am Handy klappen die Quellenangaben nach der ersten Berührung der Karte zu einem „i“ zusammen.
  const credit = map.attributionControl.getContainer();
  const fold = (on) => credit.classList.toggle("folded", on);
  map.on("click dragstart", () => fold(true));
  credit.addEventListener("click", (e) => { if (!e.target.closest("a")) fold(!credit.classList.contains("folded")); });
  L.DomEvent.disableClickPropagation(credit);
}

const line = L.polyline([], { color: "#c2185b", weight: 4, interactive: false }).addTo(map);
// Unsichtbare, breitere Linie darüber: ein Klick darauf fügt einen Zwischenpunkt ein.
const hitLine = L.polyline([], { weight: 22, opacity: 0, bubblingMouseEvents: false }).addTo(map);
const KINDS = { frei: "Freie Strecke", flach: "Flaches Dreieck", fai: "FAI-Dreieck" };
const RADIUS = 400; // üblicher Zylinder, wenn kein eigener Radius gesetzt ist
const routeButtons = [$("close-route"), $("reverse"), $("share"), $("qr"), $("save").querySelector("button"),
  ...document.querySelectorAll("[data-export]")];
let spaces = []; // geladene Lufträume
const handles = []; // Plus-Griffe in der Mitte der Abschnitte; handles[i] gehört zu Abschnitt i
const faiLayer = L.layerGroup().addTo(map), cylinderLayer = L.layerGroup().addTo(map);
// { marker, ground: Geländehöhe, custom: eigene Höhe, peak: Name des Gipfels an dieser Stelle,
//   label: Name aus einer Datei, r: Zylinderradius, loose: custom kommt aus einer Datei }
// ground ist null, solange geladen wird.
const points = [];
let profileRun = 0;
let flightData = null; // geplante Strecke für den 3D-Flug
let planning = null; // läuft gerade: Versprechen, das mit der Planung fertig wird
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
    // Höhen aus Dateien sind meist Geländehöhen aus einer anderen Quelle
    if (p.loose && Math.abs(p.custom - h) < 60) p.custom = null;
    p.loose = false;
    showError("");
  } catch {
    showError("Die Geländehöhe konnte nicht geladen werden. Du kannst die Höhe beim Punkt selbst eintragen.");
  }
  render();
}

// Setzt einen Punkt an Stelle `index` der Strecke, die folgenden rücken nach.
function insert(latlng, index, { h = null, r = null, name: label = null, loose = false } = {}) {
  const marker = L.marker(latlng, {
    draggable: true,
    icon: L.divIcon({ className: "pin", iconSize: [26, 26] }),
  }).addTo(map);
  const p = { marker, ground: null, custom: h, peak: null, label, r, loose };
  points.splice(index, 0, p);
  marker.on("drag", drawLine);
  marker.on("dragend", () => {
    p.custom = p.label = null;
    loadHeight(p);
  });
  loadHeight(p);
}

map.on("click", (e) => {
  // Am Handy schließt ein Tipp auf die Karte erst das offene Bedienfeld, statt ungewollt einen Punkt zu setzen.
  const sheet = document.body.dataset.sheet;
  if (Panel.phone.matches && (sheet === "full" || (sheet === "half" && Panel.active !== "tab-route"))) return Panel.sheet("peek");
  insert(e.latlng, points.length);
});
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
  const old = points.map((p) => ({ ...p, ...p.marker.getLatLng(), name: p.label, h: p.custom }));
  points.splice(0).forEach((p) => p.marker.remove());
  showError("");
  render();
  Panel.toast("Strecke gelöscht", () => {
    points.splice(0).forEach((p) => p.marker.remove());
    old.forEach((p, i) => insert([p.lat, p.lng], i, p));
  });
};
function fitRoute() {
  const size = map.getSize(), covered = Panel.covered;
  map.fitBounds(L.latLngBounds(points.map((p) => p.marker.getLatLng())), { maxZoom: 13,
    paddingTopLeft: [40, 56], paddingBottomRight: [56, Math.min(covered + 64, size.y - 160)] });
}
$("fit").onclick = fitRoute;
$("example").onclick = () => {
  map.attributionControl.getContainer().classList.add("folded");
  setRoute([
    { lat: 47.33818, lng: 12.91115 }, { lat: 47.32936, lng: 12.73762 }, { lat: 47.23244, lng: 12.77082 }]);
};
for (const id of ["ratio", "reserve", "speed", "climb"]) {
  const saved = store.get(id);
  if (saved && Number(saved) >= 0) $(id).value = saved;
  $(id).oninput = () => {
    store.set(id, $(id).value);
    render();
  };
}
// Alles, was der 3D-Flug braucht. null, wenn die Strecke so nicht zu fliegen ist.
async function flightRoute() {
  let now;
  do await (now = planning); while (now !== planning); // inzwischen neu gerechnet
  const stops = points.map((p, i) => {
    const { lat, lng } = p.marker.getLatLng();
    return { lat, lng, name: name(i), ground: p.ground ?? height(p) };
  });
  if (stops.length > 1) return flightData && { ...flightData, stops };
  const set = settings();
  return {
    stops, legs: [], plan: null, ...set, ratio: set.ratio || 8, air: (await loadAir(stops, set)).air,
    start: points[0].custom ?? points[0].ground + 100, // ohne eigene Höhe 100 m über dem Boden
  };
}
$("fly").onclick = async () => {
  flyReady(false);
  try {
    const route = await flightRoute();
    if (!route) throw new Error($("verdict-text").textContent);
    await Flight3D.open({ ...route, store, when: Sun.local(departure()),
      restart: async (when) => { // neue Startzeit: mit dem Wind dieser Zeit neu rechnen
        $("when").value = when;
        render();
        return (await flightRoute()) ?? { problem: $("verdict-text").textContent };
      } });
    showError("");
  } catch (e) {
    showError(e.message);
  }
  flyReady(true);
};
function flyReady(on) {
  $("fly").disabled = !on;
  $("fly-quick").hidden = !on;
}
$("fly-quick").onclick = () => $("fly").click();
// Auch nötig, wenn der Bereich Strecke erst aufgeklappt wird
new ResizeObserver(() => redraw?.()).observe($("profile"));

function drawLine() {
  const route = points.map((p) => p.marker.getLatLng());
  line.setLatLngs(route);
  hitLine.setLatLngs(route);
  placeHandles();
  return drawCylinders();
}

const name = (i) => points[i].label ?? points[i].peak ?? (i === 0 ? "Start" : i === points.length - 1 ? "Ziel" : `Punkt ${i + 1}`);
const ratioText = (g) =>
  g.ratio ? `1 : ${num(g.ratio, 1)}` : g.drop < 0 ? "geht bergauf" : "kein Gefälle";

function render() {
  const tour = drawLine();
  remembered();
  // Nur die Nummer ändern: ein neues Symbol beim Loslassen würde einen Klick auf die Karte auslösen.
  points.forEach((p, i) => (p.marker.getElement().textContent = i + 1));
  $("undo").disabled = $("clear").disabled = $("fit").disabled = !points.length;
  $("empty").hidden = points.length > 0;
  $("route-tools").hidden = !points.length;
  $("hint").hidden = points.length !== 1;
  $("insert-hint").hidden = $("basis").hidden = points.length < 2;
  $("save-empty").hidden = points.length > 1;
  $("fly").hidden = !points.length;
  assumptions();

  $("points").replaceChildren(...points.map((p, i) => row(p, i)));
  const run = ++profileRun;
  flightData = null;
  planning = null;
  const result = points.length > 1 ? Task.score(points.map((p) => p.marker.getLatLng())) : null;
  drawFai(result);
  for (const b of routeButtons) b.disabled = points.length < 2;
  const single = points.length === 1 && height(points[0]) !== null;
  $("fly-text").textContent = points.length === 1 ? "Von hier in 3D losfliegen" : "Strecke in 3D abfliegen";
  flyReady(single);
  if (points.length < 2 || points.some((p) => height(p) === null)) {
    $("result").hidden = true;
    $("hits").replaceChildren();
    if (!points.length) summary("Strecke planen", "Tipp auf die Karte, um den Start zu setzen");
    else if (points.length === 1) summary(name(0), "Tipp jetzt den nächsten Punkt an");
    else summary("Strecke", "Geländehöhe wird geladen …");
    if (points.length < 2) showProfile(false);
    return;
  }

  const dist = points.slice(1).reduce(
    (sum, p, i) => sum + Geo.distance(points[i].marker.getLatLng(), p.marker.getLatLng()), 0);
  const g = Geo.glide(dist, height(points[0]), height(points[points.length - 1]));
  const rows = [
    ["Länge", km(g.dist)],
    ["Flugzeit mit Steigen", "…"],
    ["Nötige Gleitzahl", ratioText(g)],
    ["Gleitwinkel", g.angle === null ? "–" : `${num(g.angle, 1)}°`],
    ["Ziel gegenüber Start", Math.abs(g.drop) < 1 ? "gleich hoch" : `${num(Math.abs(g.drop))} m ${g.drop > 0 ? "tiefer" : "höher"}`],
    ...(tour ? [["Weg durch die Zylinder", km(tour.dist)]] : []),
    ...(result ? [[`${KINDS[result.kind]}${result.closed ? ", geschlossen" : ""}`,
      `${num(result.points, 1)} Punkte`]] : []),
  ];
  $("total").replaceChildren(...rows.map(([k, v]) => {
    const box = document.createElement("div"), dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = k;
    dd.textContent = v;
    box.append(dt, dd);
    return box;
  }));
  verdict("", "Wird gerechnet …", "Gelände entlang der Linie wird geprüft.");
  $("result").hidden = false;
  showProfile(true);
  planning = planRoute(run, g);
}

// Die nötigen Höhen eines Abschnitts trägt planLeg() ein, sobald sie gerechnet sind.
const openLegs = new Set(); // Abschnitte mit aufgeklappten Einzelheiten
function row(p, i) {
  const li = document.createElement("li");
  if (i > 0) {
    const d = Geo.distance(points[i - 1].marker.getLatLng(), p.marker.getLatLng());
    const leg = document.createElement("div");
    leg.className = "leg";
    leg.textContent = km(d);
    li.append(leg);
  }
  const box = document.createElement("div");
  box.className = "row";
  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = i + 1;
  const label = document.createElement("span");
  label.className = "name";
  label.textContent = name(i);
  if (p.custom !== null && p.ground !== null) {
    const t = document.createElement("small");
    t.textContent = `Gelände hier: ${num(p.ground)} m`;
    label.append(t);
  }
  const input = document.createElement("input");
  input.type = "number";
  input.inputMode = "numeric";
  input.step = "1";
  input.title = "Höhe in Metern, zum Beispiel deine Flughöhe";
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
  del.className = "x";
  del.textContent = "✕";
  del.setAttribute("aria-label", `${name(i)} löschen`);
  del.onclick = () => remove(p);
  const high = document.createElement("label");
  high.className = "high";
  high.append(input, "m");
  box.append(badge, label, high, del);
  li.append(box);
  if ($("cylinders").checked && i > 0) {
    const field = document.createElement("label");
    field.className = "radius";
    const radius = document.createElement("input");
    Object.assign(radius, { type: "number", inputMode: "numeric", min: 10, max: 100000, step: 10, value: p.r ?? RADIUS });
    radius.onchange = () => {
      p.r = radius.valueAsNumber > 0 ? radius.valueAsNumber : null;
      render();
    };
    field.append("Zylinder, Radius (m)", radius);
    li.append(field);
  }
  return li;
}

function verdict(cls, title, text = "") {
  $("verdict").className = cls;
  $("verdict-title").textContent = title;
  $("verdict-text").textContent = text;
  const dist = points.slice(1).reduce((sum, p, i) => sum + Geo.distance(points[i].marker.getLatLng(), p.marker.getLatLng()), 0);
  summary(km(dist), title, cls);
}
// Kurzfassung in der Leiste am Handy
function summary(main, sub, cls = "") {
  $("sum-main").textContent = main;
  $("sum-sub").textContent = sub;
  $("sum-sub").className = cls;
}
// Womit gerechnet wird, damit es neben dem Ergebnis steht
function assumptions() {
  const set = settings(), mode = $("wind-mode").value, when = new Date(departure());
  $("assume").firstElementChild.textContent = [`Gleitzahl ${num(set.ratio || 0, 1)}`, `Reserve ${num(set.reserve)} m`,
    `${when.toLocaleDateString("de-AT", { weekday: "short", day: "numeric", month: "numeric", timeZone: "Europe/Vienna" })} ${clock(departure())} Uhr`,
    mode === "forecast" ? "Wind laut Vorhersage" : mode === "own" ? `Wind ${windText(set.wind)}` : "ohne Wind"].join(" · ");
  $("wind-compass").textContent = compass(set.wind.from);
}
$("assume").onclick = () => Panel.open("tab-flight");

function showProfile(on) {
  if (!on) redraw = null;
  if ($("profile-box").hidden === !on) return;
  $("profile-box").hidden = !on;
  map.invalidateSize({ pan: false }); // die Karte wird kleiner oder größer
}

// Lädt das Gelände entlang der Strecke und rechnet die nötigen Abflughöhen aus.
async function planRoute(run, g) {
  const set = settings();
  const { ratio, reserve } = set;
  const fail = (title, text) => {
    $("hits").replaceChildren();
    redraw = null;
    $("profile").replaceChildren();
    [...$("total").querySelectorAll("dd")].find((el) => el.textContent === "…")?.replaceChildren("–");
    verdict("bad", title, text);
  };
  if (!(ratio > 0)) return fail("Gleitzahl fehlt", "Trag die Gleitzahl deines Schirms ein, um die Strecke zu planen.");
  const step = Math.max(30, g.dist / 1500);
  const stops = points.map((p) => p.marker.getLatLng());
  const weather = loadAir(stops, set); // meldet Fehler selbst
  let legs;
  try {
    legs = await Promise.all(points.slice(1).map(async (p, i) => {
      const s = Geo.samples(stops[i], stops[i + 1], step, 3000);
      const heights = await Promise.all(s.map((q) => elevation(q.lat, q.lng)));
      return { track: s.map((q, k) => ({ ...q, ground: heights[k] })), target: height(p) };
    }));
  } catch {
    if (run === profileRun) fail("Nicht berechnet", "Das Gelände entlang der Strecke konnte nicht geladen werden.");
    return;
  }
  const { air, samples, trouble } = await weather;
  if (run !== profileRun) return; // Linie wurde inzwischen geändert

  legs.forEach((leg, i) => {
    const course = Task.bearing(stops[i], stops[i + 1]), spots = leg.track.map(air.spot);
    leg.wind = (k, h, t) => air.wind(spots[k], h, t);
    leg.air = (k, h, t) => Task.overGround(course, { ...set, wind: leg.wind(k, h, t) });
  });
  const start = height(points[0]);
  const plan = Geo.route(legs, start, { ...set, launch: points[0].custom === null });
  if (plan.stuck) {
    const { leg, k, h, t } = plan.stuck, wind = legs[leg].wind(k, h, t);
    return fail("Zu viel Gegenwind", `Auf dem Abschnitt ${leg + 1} → ${leg + 2} kommst du bei ${km(legs[leg].track[k].d)} nicht voran: ` +
      `In ${num(h)} m weht es mit ${windText(wind)}.` +
      (h > legs[leg].target + 1500 ? " So hoch müsstest du dort sein, um ohne Steigen anzukommen: Setz Zwischenpunkte, wo du Thermik erwartest." : "") +
      " Oder nimm eine andere Abflugzeit oder „Ohne Wind“.");
  }
  const missing = plan.nonstop - start;
  const arrival = plan.arrival - height(points[points.length - 1]);
  if (missing <= 5) {
    verdict("ok", "Die Höhe reicht", `Vom Start mit ${num(start)} m geht es ohne Nachsteigen bis ans Ziel, ` +
      `Ankunft rund ${num(arrival)} m über dem Zielpunkt.`);
  } else if (plan.nonstop === Infinity) {
    verdict("climb", "Nur mit Nachsteigen", "Ohne Nachsteigen geht es bei diesem Wind nicht bis ans Ziel.");
  } else {
    verdict("climb", `Am Start fehlen ${num(missing)} m`, `Ohne Nachsteigen müsstest du am Start auf ${num(plan.nonstop)} m sein, ` +
      `das sind ${num(missing)} m mehr als eingetragen.`);
  }
  if (plan.legs.some((l) => l.depart > 4000))
    $("verdict-text").textContent += " Mindestens ein Abschnitt ist für einen einzigen Gleitflug zu lang: Setz dort Zwischenpunkte, wo du Thermik erwartest.";
  if (trouble) $("verdict-text").textContent += " Achtung: ohne Wind gerechnet, weil die Vorhersage fehlt.";
  plan.legs.forEach((leg, i) => planLeg(leg, i, legs[i], start, plan));
  flightData = { legs, plan, start, ...set, air };
  const { flight } = plan;
  if (samples) {
    const from = departure(), gust = Forecast.gust(samples, from, from + flight.time * 1000);
    if (gust !== null) sayForecast(` Böen am Boden entlang der Strecke bis ${num(gust * 3.6)} km/h.`, true);
    if (!Forecast.wind(air.spot(stops.at(-1)), 1000, from + flight.time * 1000))
      sayForecast(" Gegen Ende des Flugs reicht die Vorhersage nicht mehr, dort ist ohne Wind gerechnet.", true);
  }
  const min = Math.round(flight.time / 60);
  [...$("total").querySelectorAll("dd")].find((el) => el.textContent === "…")
    ?.replaceChildren(`${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`);
  const zones = airAlong(legs, plan, flight);
  showHits(zones);
  flyReady(true);
  redraw = () => drawProfile(legs, plan, start, zones);
  redraw();
}

// Mittlerer Wind auf einem Abschnitt, auf dem Weg, den man wirklich fliegt
function meanWind({ wind }, { h, t }) {
  let u = 0, v = 0;
  for (let k = 0; k < h.length; k++) {
    const w = wind(k, h[k], t[k]), from = (w.from * Math.PI) / 180;
    u -= (w.speed * Math.sin(from)) / h.length;
    v -= (w.speed * Math.cos(from)) / h.length;
  }
  return Wind.toWind(u, v);
}

function planLeg(leg, i, way, start, plan) {
  const { track } = way, glide = plan.flight.parts.find((p) => p.kind === "glide" && p.leg === i);
  const wind = meanWind(way, glide), g = Geo.glide(leg.dist, height(points[i]), height(points[i + 1]));
  const el = (tag, cls, ...text) => {
    const node = document.createElement(tag);
    node.className = cls;
    node.append(...text);
    return node;
  };
  // Was am Ausgangspunkt fehlt: am Start gegenüber der eigenen Höhe, sonst gegenüber der Ankunft davor.
  const climb = leg.depart - (i === 0 ? start : plan.legs[i - 1].arrive);
  const more = el("details", "", el("summary", "", `${km(leg.dist)} · ab ${clock(departure() + glide.t0 * 1000)} Uhr`));
  more.open = openLegs.has(i);
  more.ontoggle = () => (more.open ? openLegs.add(i) : openLegs.delete(i));
  more.append(...[
    `Abflug ${num(leg.depart - track[0].ground)} m über Grund`,
    `Ankunft in ${num(leg.arrive)} m, das sind ${num(leg.arrive - track[track.length - 1].ground)} m über Grund`,
    leg.obstacle > 0 && leg.obstacle < leg.dist && `Entscheidend ist das Gelände bei ${km(leg.obstacle)}`,
    wind.speed > 0 && `Wind im Mittel ${windText(wind)}`,
    wind.speed > 0 && `${num(leg.speed * 3.6)} km/h und Gleitzahl ${num(leg.ratio, 1)} über Grund`,
    `Von Punkt zu Punkt: ${num(g.drop)} m Höhenunterschied, ${ratioText(g)}${g.angle === null ? "" : `, ${num(g.angle, 1)}°`}`,
  ].filter(Boolean).map((text) => el("div", "", text)));
  $("points").children[i + 1].querySelector(".leg").replaceChildren(
    el("div", "need", "Abflug mind. ", el("b", "", `${num(leg.depart)} m`), ...(climb > 5 ? [el("span", "rise", `${num(climb)} m steigen`)] : [])), more);
}

function drawProfile(legs, plan, start, air) {
  const svg = $("profile");
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !H) return;
  const left = 52, right = 12, top = 30, bottom = 18;
  const last = plan.legs[plan.legs.length - 1];
  const dist = last.base + last.dist;
  const ground = legs.flatMap(({ track }, i) => track.map((q) => [plan.legs[i].base + q.d, q.ground]));
  const need = plan.legs.map((l, i) => legs[i].track.map((q, k) => [l.base + q.d, l.h[k]]));
  const lo = Math.min(...ground.map((q) => q[1]));
  let hi = Math.max(start, ...ground.map((q) => q[1]), ...need.flat().map((q) => q[1]));
  if (air.length) hi += (hi - lo) * 0.15; // Platz, um Lufträume knapp darüber zu sehen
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
  for (const { space, spans } of air) for (const span of spans) {
    const list = span.map((q) => ({ d: q.d, lo: Math.max(lo, Math.min(hi, q.lo)), hi: Math.max(lo, Math.min(hi, q.hi)) }));
    if (!list.some((q) => q.hi > q.lo)) continue;
    add("polygon", { class: `air ${space.level}`, points: pts([...list.map((q) => [q.d, q.hi]), ...list.reverse().map((q) => [q.d, q.lo])]) });
  }
  const floor = legs.flatMap(({ track }, i) => track.slice(i ? 1 : 0).map((q) => q.ground));
  // Eigener Gleitweg ab Start, bis er auf den Boden trifft
  const wing = [];
  for (const [i, [d, h]] of plan.wing.entries()) {
    wing.push([d, h]);
    if (d >= 200 && h < floor[i]) break;
  }
  add("polyline", { class: "wing", points: pts(wing) });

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
    add("polyline", { class: "need", points: pts(need[i]) });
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

// ---- Wind, Tempo, Wertung, Zylinder ----
function settings() {
  const value = (id, fallback) => ($(id).valueAsNumber >= 0 ? $(id).valueAsNumber : fallback);
  return {
    ratio: $("ratio").valueAsNumber, reserve: value("reserve", 0),
    speed: (value("speed", 0) || 38) / 3.6, climb: value("climb", 0) || 2,
    wind: { from: value("wind-from", 0), speed: value("wind-speed", 0) / 3.6 },
  };
}
const compass = (deg) => ["N", "NO", "O", "SO", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
const windText = ({ from, speed }) => `${num(speed * 3.6)} km/h aus ${compass(from)}`;
const clock = (ms) => Sun.local(ms).slice(11);

// ---- Abflugzeit und Vorhersage ----
{
  const at = Sun.local(Date.now() + 9 * 3600000); // ab 15 Uhr der nächste Tag
  $("when").value = `${at.slice(0, 10)}T13:00`;
}
function departure() {
  const ms = Sun.moment($("when").value);
  return Number.isNaN(ms) ? Date.now() : ms;
}
// Der Wind für die Rechnung: air.wind(air.spot(Ort), Höhe, Sekunden nach dem Abflug).
// air.follow(Ort) lädt beim Selbstfliegen die Vorhersage nach, wenn man weit von der Strecke weg ist.
async function loadAir(stops, set) {
  const mode = $("wind-mode").value, from = departure();
  const fixed = { spot: () => null, wind: () => (mode === "own" ? set.wind : { from: 0, speed: 0 }), follow() {}, calm: mode !== "own" };
  const say = (text) => { if (mode === $("wind-mode").value && from === departure()) sayForecast(text); };
  if (mode !== "forecast") {
    say("");
    return { air: fixed };
  }
  say("Windvorhersage wird geladen …");
  const midnight = Sun.moment(`${Sun.local(from).slice(0, 10)}T00:00`);
  const spot = (q) => Forecast.weights(samples, q);
  let samples;
  try {
    samples = await Forecast.load(Forecast.along(stops, Geo), midnight);
    if (!Forecast.wind(spot(stops[0]), 1000, from)) throw new Error("so weit reicht sie nicht, möglich ist rund eine Woche");
  } catch (e) {
    const why = e instanceof TypeError ? "keine Verbindung" : e.message;
    say(`Keine Windvorhersage: ${why}. Gerechnet ist ohne Wind.`);
    return { air: { ...fixed, calm: true }, trouble: true };
  }
  say(`Wind nach Ort, Höhe und Uhrzeit aus dem Modell ICON, Abflug ${clock(from)} Uhr.`);
  let busy = false;
  const extra = [...samples]; // für das Selbstfliegen kommen Orte dazu, die Planung bleibt bei ihren
  const air = {
    spot, calm: false,
    wind: (near, h, t) => Forecast.wind(near, h, from + t * 1000) ?? { from: 0, speed: 0 },
    near: (q) => Forecast.weights(extra, q),
    follow(q) {
      if (busy || extra.some((s) => Forecast.metres(s, q) < 5000)) return;
      busy = true;
      Forecast.load([q], midnight).then((list) => extra.push(...list), () => {}).finally(() => setTimeout(() => (busy = false), 2000));
    },
  };
  return { air, samples };
}
function sayForecast(text, more = false) {
  for (const el of document.querySelectorAll(".forecast-text")) el.textContent = (more ? el.textContent : "") + text;
}
function showWindMode() {
  for (const b of $("wind-buttons").children) b.setAttribute("aria-pressed", String(b.dataset.wind === $("wind-mode").value));
  $("own-wind").hidden = $("wind-mode").value !== "own";
}
if (["own", "none"].includes(store.get("wind-modus"))) $("wind-mode").value = store.get("wind-modus");
showWindMode();
for (const b of $("wind-buttons").children) b.onclick = () => {
  $("wind-mode").value = b.dataset.wind;
  store.set("wind-modus", b.dataset.wind);
  showWindMode();
  render();
};
for (const [id, hours] of [["earlier", -1], ["later", 1]]) $(id).onclick = () => {
  $("when").value = Sun.local(departure() + hours * 3600000);
  render();
};
for (const id of ["when", "wind-from", "wind-speed"]) $(id).onchange = render;

// Grüne Bereiche für den dritten Wendepunkt: zum besten Dreieck, sonst zum letzten Abschnitt.
function drawFai(result) {
  faiLayer.clearLayers();
  if (!$("fai").checked || points.length < 2) return;
  const [a, b] = result?.corners ?? points.slice(-2).map((p) => p.marker.getLatLng());
  for (const area of Task.faiAreas(a, b))
    L.polygon(area, { interactive: false, color: "#1d7a46", weight: 1.5, fillOpacity: 0.13 }).addTo(faiLayer);
}

// Zeichnet die Zylinder und den kürzesten Weg. Liefert ihn, oder null ohne Zylinder.
function drawCylinders() {
  cylinderLayer.clearLayers();
  if (!$("cylinders").checked || points.length < 2) return null;
  const stops = points.map((p, i) => ({ ...p.marker.getLatLng(), r: i ? p.r ?? RADIUS : 0 }));
  for (const s of stops) if (s.r)
    L.circle(s, { radius: s.r, interactive: false, color: "#5b2a86", weight: 2, fillOpacity: 0.08 }).addTo(cylinderLayer);
  const tour = Task.shortest(stops);
  L.polyline(tour.path, { interactive: false, color: "#5b2a86", weight: 2.5, dashArray: "6 5" }).addTo(cylinderLayer);
  return tour;
}
for (const id of ["fai", "cylinders"]) {
  $(id).checked = store.get(id) === "an";
  $(id).onchange = () => {
    store.set(id, $(id).checked ? "an" : "aus");
    render();
  };
}
const route = () => points.map((p) => {
  const { lat, lng } = p.marker.getLatLng();
  return { lat, lng, h: p.custom, r: p.r, name: p.label, ground: p.ground, title: p.label ?? p.peak };
});
$("close-route").onclick = () => insert(points[0].marker.getLatLng(), points.length, { name: points[0].label });
$("reverse").onclick = () => {
  points.reverse();
  render();
};

// ---- Start- und Landeplätze ----
// Auf Knopfdruck statt laufend: der Abfragedienst von OpenStreetMap ist gratis und soll es bleiben.
let sites = new Map();
function showSites() {
  siteLayer.clearLayers();
  for (const s of sites.values()) {
    const kind = s.takeoff && s.landing ? "Start- und Landeplatz" : s.takeoff ? "Startplatz" : "Landeplatz";
    const box = document.createElement("div"), title = document.createElement("b"), add = document.createElement("button");
    title.textContent = s.name || kind;
    box.append(title);
    for (const text of [s.name && kind, s.direction && `Windrichtung: ${s.direction}`, s.note].filter(Boolean)) {
      const p = document.createElement("div");
      p.textContent = text;
      box.append(p);
    }
    add.type = "button";
    add.textContent = "Zur Strecke hinzufügen";
    add.onclick = () => {
      map.closePopup();
      insert(L.latLng(s.lat, s.lng), points.length, { name: s.name });
    };
    box.append(add);
    L.marker([s.lat, s.lng], {
      title: s.name || kind, zIndexOffset: -1000,
      icon: L.divIcon({ className: `site ${s.takeoff ? "start" : "land"}`, html: s.takeoff ? "S" : "L", iconSize: [20, 20] }),
    }).bindPopup(box).addTo(siteLayer);
  }
  $("sites-short").textContent = sites.size ? `${num(sites.size)} geladen` : "noch keine geladen";
}
$("sites-load").onclick = async () => {
  const say = (text) => ($("sites-text").textContent = text);
  const b = map.getBounds();
  if (b.getNorth() - b.getSouth() > 2.5 || b.getEast() - b.getWest() > 4) return say("Der Ausschnitt ist zu groß. Zoom weiter hinein.");
  $("sites-load").disabled = true;
  say("Plätze werden geladen …");
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 40000);
  try {
    const answer = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST", signal: stop.signal,
      body: new URLSearchParams({ data: Sites.query([b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]) }),
    });
    if (!answer.ok) throw new Error("abgelehnt");
    const found = Sites.parse(await answer.json());
    for (const s of found) sites.set(s.id, s);
    store.set("plaetze-daten", JSON.stringify([...sites.values()]));
    showSites();
    if (!map.hasLayer(siteLayer)) siteLayer.addTo(map);
    say(found.length ? `${num(found.length)} Plätze in diesem Ausschnitt.` : "In diesem Ausschnitt ist in OpenStreetMap kein Platz eingetragen.");
  } catch {
    say("Der Dienst ist gerade überlastet oder nicht erreichbar. Versuch es in ein paar Minuten wieder.");
  } finally {
    clearTimeout(timer);
    $("sites-load").disabled = false;
  }
};
try { sites = new Map(JSON.parse(store.get("plaetze-daten") || "[]").map((s) => [s.id, s])); } catch { /* ohne weiter */ }
showSites();

// ---- Lufträume ----
const AIR_COLORS = { warn: "#b3261e", hint: "#a65f00" };
function setAirspace(text, loaded) {
  const { list, broken } = Airspace.parse(text);
  if (!list.length) throw new Error("In der Datei sind keine lesbaren Lufträume.");
  spaces = list;
  airLayer.clearLayers();
  const renderer = L.canvas({ pane: "air" });
  for (const s of list) {
    if (s.level === "free") continue;
    const tip = document.createElement("div");
    tip.textContent = `${s.name} (${s.kind}), ${s.floor.text} bis ${s.ceiling.text}`;
    L.polygon(s.points, { renderer, pane: "air", color: AIR_COLORS[s.level], weight: 1.5, fillOpacity: 0.07 })
      .bindTooltip(tip, { sticky: true }).addTo(airLayer);
  }
  const days = Math.floor((Date.now() - loaded) / 86400000);
  $("air-short").textContent = `${num(list.length)} geladen`;
  $("air-text").textContent = `Geladen am ${new Date(loaded).toLocaleDateString("de-AT")}. ` +
    (days >= 28 ? "Die Daten ändern sich alle 28 Tage: Lade die aktuelle Datei. " : "") +
    (broken ? `${broken} ${broken === 1 ? "Eintrag war" : "Einträge waren"} nicht lesbar und ${broken === 1 ? "fehlt" : "fehlen"}. ` : "") +
    "Rot: Freigabe, Funk oder Verbot. Orange: andere, zum Beispiel Gefahrengebiete. Die Klassen E, F und G sind nicht eingezeichnet.";
  $("air-clear").hidden = false;
}
function noAirspace() {
  spaces = [];
  airLayer.clearLayers();
  $("air-short").textContent = "aus deiner Datei, noch keine geladen";
  $("air-text").textContent = "Noch keine Lufträume geladen. Mit Datei siehst du sie auf der Karte und im Höhenprofil und wirst gewarnt, wenn deine Strecke hineinführt.";
  $("air-clear").hidden = true;
}
$("air-clear").onclick = () => {
  store.set("luftraumdatei", "");
  noAirspace();
  render();
};

// Vergleicht den geplanten Flug mit den Lufträumen.
function airAlong(legs, plan, flight) {
  if (!spaces.length) return [];
  const track = flight.parts.filter((p) => p.kind === "glide").flatMap((p) => legs[p.leg].track.map((q, k, all) => {
    const h = p.h[k];
    const climb = k === 0 && flight.parts.find((c) => c.kind === "climb" && c.leg === p.leg);
    return { lat: q.lat, lng: q.lng, d: p.d0 + q.d, ground: q.ground, h: climb ? [climb.h0, h] : [h] };
  }));
  return Airspace.along(spaces, track);
}
function showHits(air) {
  $("key-air").hidden = !air.length;
  const item = (cls, text) => {
    const li = document.createElement("li");
    li.className = cls;
    li.textContent = text;
    return li;
  };
  const hit = air.filter((a) => a.hits.length).sort((a, b) => (a.space.level === "hint") - (b.space.level === "hint") || a.hits[0].from - b.hits[0].from);
  $("hits").replaceChildren(...(!spaces.length ? [item("none", "Lufträume sind nicht geprüft, weil keine Datei geladen ist.")]
    : !hit.length ? [item("none", "Die geplante Strecke berührt keinen der geladenen Lufträume.")]
    : hit.map(({ space, hits }) => item(space.level,
      `${space.name} (${space.kind}), ${space.floor.text} bis ${space.ceiling.text}: ` +
      hits.map((h) => (h.to > h.from ? `km ${num(h.from / 1000, 1)} bis ${num(h.to / 1000, 1)}` : `bei km ${num(h.from / 1000, 1)}`)).join(", ") +
      (space.timed ? ", nur zeitweise aktiv" : "")))));
}

// ---- Speichern, Teilen, Dateien ----
function setRoute(list, set = {}, loose = false) {
  points.splice(0).forEach((p) => p.marker.remove());
  const fields = { g: "ratio", m: "reserve", v: "speed", c: "climb", w: "wind-from", k: "wind-speed" };
  for (const k in fields) if (set[k] >= 0) $(fields[k]).value = set[k];
  if (set.z !== undefined) $("cylinders").checked = set.z === 1;
  if (set.k > 0) $("wind-mode").value = "own"; // Link mit eigenem Wind
  showWindMode();
  list.forEach((p, i) => insert([p.lat, p.lng], i, { h: p.h || null, r: p.r, name: /^Punkt \d+$/.test(p.name) ? null : p.name, loose: loose && !!p.h }));
  if (list.length) fitRoute();
  else render();
}
function hash(wind = true) {
  const set = settings(), value = (id) => $(id).value;
  return Files.toHash(route(), {
    g: value("ratio"), m: value("reserve"), v: value("speed"), c: value("climb"), z: $("cylinders").checked ? 1 : 0,
    ...(wind && $("wind-mode").value === "own" && set.wind.speed ? { w: value("wind-from"), k: value("wind-speed") } : {}),
  });
}
let ready = false; // erst merken, wenn die letzte Strecke geladen ist
function remembered() {
  $("qr-box").hidden = $("share-link").hidden = true; // gehören zur alten Strecke
  if (ready) store.set("strecke", points.length ? hash(false) : ""); // der Wind von heute gilt morgen nicht mehr
}
function savedRoutes() {
  try { const list = JSON.parse(store.get("strecken") || "[]"); return Array.isArray(list) ? list : []; } catch { return []; }
}
function showSaved() {
  $("saved").replaceChildren(...savedRoutes().map((s, i) => {
    const li = document.createElement("li"), open = document.createElement("button"), del = document.createElement("button");
    open.type = del.type = "button";
    open.textContent = s.name;
    open.onclick = () => openHash(s.hash);
    del.textContent = "✕";
    del.className = "x";
    del.setAttribute("aria-label", `${s.name} löschen`);
    del.onclick = () => {
      const before = store.get("strecken");
      store.set("strecken", JSON.stringify(savedRoutes().filter((_, k) => k !== i)));
      showSaved();
      Panel.toast(`„${s.name}“ gelöscht`, () => {
        store.set("strecken", before);
        showSaved();
      });
    };
    li.append(open, del);
    return li;
  }));
}
$("save").onsubmit = (e) => {
  e.preventDefault();
  if (points.length < 2) return;
  const title = $("save-name").value.trim() || `${name(0)} – ${name(points.length - 1)}`;
  const list = [...savedRoutes().filter((s) => s.name !== title), { name: title, hash: hash(false) }];
  store.set("strecken", JSON.stringify(list));
  showError(savedRoutes().some((s) => s.name === title) ? "" : "Dein Browser erlaubt das Speichern nicht. Nimm stattdessen den Link.");
  $("save-name").value = "";
  showSaved();
};
function openHash(text) {
  try {
    const found = Files.fromHash(text);
    if (found?.points.length) setRoute(found.points, found.settings);
    return !!found?.points.length;
  } catch (e) {
    showError(e.message);
    return false;
  }
}
$("share").onclick = async () => {
  const link = `${location.href.split("#")[0]}#${hash()}`;
  $("share-link").value = link;
  $("share-link").hidden = false;
  $("share-link").select();
  try {
    await navigator.clipboard.writeText(link);
    $("share").textContent = "Link kopiert";
    setTimeout(() => ($("share").textContent = "Link kopieren"), 2000);
  } catch { /* der Link steht markiert im Feld */ }
};
const exportList = () => route().map((p) => ({ ...p, name: p.title, h: p.h ?? (p.ground === null ? null : Math.round(p.ground)) }));
for (const button of document.querySelectorAll("[data-export]")) {
  button.onclick = () => {
    const kind = button.dataset.export, title = `${name(0)} – ${name(points.length - 1)}`;
    const text = { cup: Files.toCup, gpx: Files.toGpx, xctsk: Files.toXctsk }[kind](exportList(), title);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
    a.download = `strecke.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
}
$("qr").onclick = () => {
  const box = $("qr-box");
  try {
    const qr = qrcode(0, "L");
    qr.addData(Files.toQr(exportList(), $("cylinders").checked));
    qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
  } catch {
    box.textContent = "Die Strecke ist zu lang für einen QR-Code. Nimm die XCTSK-Datei.";
  }
  box.hidden = false;
};

async function openFile(file) {
  if (!file) return;
  try {
    if (file.size > 20e6) throw new Error("Die Datei ist zu groß.");
    const found = Files.read(Files.decode(await file.arrayBuffer()));
    showError("");
    if (found.route) {
      if (found.route.length < 1) throw new Error("In der Datei ist keine Strecke gespeichert.");
      setRoute(found.route, found.route.some((p) => p.r && p.r !== RADIUS) ? { z: 1 } : {}, true);
      return;
    }
    const now = Date.now();
    setAirspace(found.airspace, now);
    store.set("luftraumdatei", `${now}\n${found.airspace}`);
    if (store.get("luftraumdatei")?.startsWith(`${now}\n`) !== true)
      $("air-text").textContent += " Der Browser konnte die Datei nicht speichern, lade sie beim nächsten Mal wieder.";
    if (!map.hasLayer(airLayer)) airLayer.addTo(map);
    Panel.open("tab-map");
    render();
  } catch (e) {
    showError(e instanceof SyntaxError || e instanceof TypeError ? "Die Datei ist beschädigt oder unvollständig." : e.message);
  }
}
$("load").onclick = $("air-load").onclick = () => $("file").click();
$("file").onchange = async () => {
  await openFile($("file").files[0]);
  $("file").value = "";
};
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  openFile(e.dataTransfer.files[0]);
});

// ---- Start ----
noAirspace();
{
  const saved = store.get("luftraumdatei") || "", cut = saved.indexOf("\n");
  if (cut > 0) try { setAirspace(saved.slice(cut + 1), Number(saved.slice(0, cut))); } catch { noAirspace(); }
}
showSaved();
function fromAddress() {
  if (!location.hash.startsWith("#p=")) return false;
  const ok = openHash(location.hash);
  history.replaceState(null, "", location.pathname + location.search); // sonst käme sie bei jedem Neuladen wieder
  return ok;
}
if (!fromAddress()) openHash(store.get("strecke") || "");
window.addEventListener("hashchange", fromAddress);
ready = true;
render();
