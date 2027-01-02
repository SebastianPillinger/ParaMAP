// Geplante Strecke in 3D abfliegen: echtes Gelände im Maßstab 1:1, Gipfelnamen, Luftbild oder Relief.
// Die Strecke kommt aus app.js, das Gelände aus denselben Höhenkacheln wie die Planung.
(function (root) {
  const R = 6371008.8; // wie in geo.js
  const RAD = Math.PI / 180;
  const MIN_Z = 8, MAX_Z = 16, DEM_Z = 14; // ab Zoom 15 wird nur noch das Luftbild feiner
  const FAR = 130000; // Sichtweite in Metern
  const ORTHO = "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857";
  const ORTHO_BOX = [46.35877, 8.782379, 49.037872, 17.5]; // Süd, West, Nord, Ost
  const small = matchMedia("(pointer: coarse)").matches;
  const SEG = small ? 64 : 96; // Gitterfelder je Kachel
  const MAX_TILES = small ? 110 : 220;
  const RASTER = 1024; // Seitenlänge der Schattenraster
  const DETAIL = small ? 1.2 : 1.5; // größer = feinere Kacheln in der Ferne

  const num = (v, digits = 0) =>
    v.toLocaleString("de-AT", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const tileLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / RAD;
  const tileLng = (x, z) => (x / 2 ** z) * 360 - 180;
  const code = (z, x, y) => (z * 65536 + x) * 65536 + y;

  let library = null;
  function loadThree() {
    library ??= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "vendor/three/three.js?2"; // Zahl erhöhen, wenn sich der Inhalt ändert
      s.onload = resolve;
      s.onerror = () => {
        library = null;
        reject(new Error("Die 3D-Ansicht konnte nicht geladen werden. Prüf die Internetverbindung."));
      };
      document.head.append(s);
    });
    return library;
  }

  function image(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Kachel nicht erreichbar"));
      img.src = url;
    });
  }
  function canvas(size) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    return c;
  }

  // ---- Höhen ----
  const dem = new Map(); // code -> { z, x, y, h: Float32Array | null, promise, relief }

  function demTile(z, x, y) {
    const key = code(z, x, y);
    let t = dem.get(key);
    if (t) {
      dem.delete(key); // ans Ende: zuletzt benutzt
      dem.set(key, t);
      return t.promise;
    }
    t = { z, x, y, h: null, relief: null };
    t.promise = (async () => {
      const img = await image(`${ELEVATION_TILES}/${z}/${x}/${y}.png`);
      const ctx = canvas(256).getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, 256, 256).data;
      const h = new Float32Array(65536);
      let gaps = false;
      for (let i = 0; i < 65536; i++) {
        h[i] = Geo.decode(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
        if (h[i] < -500) gaps = true;
      }
      if (gaps && z > MIN_Z) {
        // Datenlücken (an der Grenze Österreichs) aus der nächstgröberen Kachel füllen
        const up = await demTile(z - 1, x >> 1, y >> 1);
        for (let i = 0; i < 65536; i++)
          if (h[i] < -500) h[i] = sample(up.h, (x % 2) * 128 + (i % 256) / 2 - 0.25, (y % 2) * 128 + (i >> 8) / 2 - 0.25);
      } else if (gaps) for (let i = 0; i < 65536; i++) h[i] = Math.max(0, h[i]);
      t.h = h;
      return t;
    })();
    t.promise.catch(() => dem.delete(key));
    dem.set(key, t);
    if (dem.size > 320) {
      const [oldKey, old] = dem.entries().next().value;
      if (old.h) dem.delete(oldKey);
    }
    return t.promise;
  }

  // Zwischen vier Rasterpunkten gemittelt; px, py zählen ab der Mitte des ersten Pixels.
  function sample(h, px, py) {
    const x = clamp(px, 0, 255), y = clamp(py, 0, 255);
    const x0 = Math.min(254, Math.floor(x)), y0 = Math.min(254, Math.floor(y));
    const fx = x - x0, fy = y - y0, i = y0 * 256 + x0;
    return (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + 256] * (1 - fx) + h[i + 257] * fx) * fy;
  }

  // Geländehöhe aus der feinsten schon geladenen Kachel, oder null.
  function heightAt(lat, lng) {
    const p = Geo.pixel(lat, lng, DEM_Z);
    for (let z = DEM_Z; z >= MIN_Z; z--) {
      const s = 2 ** (DEM_Z - z), x = p.x / s, y = p.y / s;
      const t = dem.get(code(z, Math.floor(x / 256), Math.floor(y / 256)));
      if (t?.h) return { h: sample(t.h, (x % 256) - 0.5, (y % 256) - 0.5), z };
    }
    return null;
  }

  // Ist der Ort auf dem österreichischen Luftbild? Dort stammen die Höhen aus dem genauen 10-m-Modell.
  const austriaMasks = new Map();
  async function inAustria(lat, lng) {
    if (lat < ORTHO_BOX[0] || lng < ORTHO_BOX[1] || lat > ORTHO_BOX[2] || lng > ORTHO_BOX[3]) return false;
    const p = Geo.pixel(lat, lng, 9), x = Math.floor(p.x / 256), y = Math.floor(p.y / 256);
    const key = `${x}/${y}`;
    if (!austriaMasks.has(key)) {
      austriaMasks.set(key, image(`${ORTHO}/9/${y}/${x}.jpeg`).then((img) => {
        const ctx = canvas(256).getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, 256, 256).data;
      }, () => null));
    }
    const d = await austriaMasks.get(key);
    if (!d) return false;
    const i = 4 * (Math.floor(p.y % 256) * 256 + Math.floor(p.x % 256));
    return Math.min(d[i], d[i + 1], d[i + 2]) < 250;
  }

  // ---- Sonne ----
  const mix = (a, b, f) => a + (b - a) * f;
  const ease = (lo, hi, v) => {
    const f = clamp((v - lo) / (hi - lo), 0, 1);
    return f * f * (3 - 2 * f);
  };
  // Lichtfarben zur Sonnenhöhe in Grad: tief stehende Sonne ist schwächer und wärmer. Die Helligkeit
  // passt sich an wie das Auge, damit auch ein Wintermorgen erkennbar bleibt.
  function daylight(altitude) {
    const a = Math.max(altitude, -1), mass = 1 / (Math.sin(Math.max(a, 0) * RAD) + 0.50572 * (Math.max(a, 0) + 6.07995) ** -1.6364);
    const up = ease(-0.8, 1.2, altitude), day = ease(-8, 8, altitude);
    const sun = [0.09, 0.14, 0.25].map((k) => up * Math.exp(-k * (mass - 1.15)));
    const sky = [0.31, 0.36, 0.43].map((v) => v * mix(0.3, 1, day));
    const scale = Math.min(1.7, 1.5 / (sun[1] * Math.max(0.6, Math.sin(Math.max(a, 0) * RAD)) + 0.36));
    return { sun: sun.map((v) => v * scale), sky: sky.map((v) => v * scale), day, warm: day * (1 - ease(2, 14, altitude)) };
  }

  const TERRAIN_VERTEX = `
    attribute float ground;
    varying vec2 at; varying float height; varying float far;
    void main() {
      at = uv; height = ground;
      vec4 p = modelViewMatrix * vec4(position, 1.0);
      far = -p.z;
      gl_Position = projectionMatrix * p;
    }`;
  // near und wide: Schattengrenzen (Höhe, unter der ein Punkt im Schatten liegt) fein ums Auge und grob bis 50 km.
  const TERRAIN_FRAGMENT = `
    precision highp float; precision highp sampler2D;
    uniform sampler2D map; uniform sampler2D slope; uniform sampler2D near; uniform sampler2D wide;
    uniform vec3 nearAt; uniform vec3 wideAt; uniform vec2 ready;
    uniform vec3 toSun; uniform vec3 sunColor; uniform vec3 skyColor; uniform float lit;
    uniform vec3 haze; uniform float density;
    varying vec2 at; varying float height; varying float far;
    float corner(sampler2D m, ivec2 p, float soft) {
      return smoothstep(-soft, 0.0, height - texelFetch(m, p, 0).r);
    }
    float light(sampler2D m, vec2 p, float soft) {
      vec2 q = clamp(p * ${RASTER}.0 - 0.5, vec2(0.0), vec2(${RASTER}.0 - 1.01)), f = fract(q);
      ivec2 i = ivec2(q);
      return mix(mix(corner(m, i, soft), corner(m, i + ivec2(1, 0), soft), f.x),
        mix(corner(m, i + ivec2(0, 1), soft), corner(m, i + ivec2(1, 1), soft), f.x), f.y);
    }
    float inside(vec2 p) {
      vec2 d = min(p, 1.0 - p);
      return smoothstep(0.0, 0.03, min(d.x, d.y));
    }
    void main() {
      vec2 south = vec2(at.x, 1.0 - at.y);
      vec3 color = texture2D(map, at).rgb;
      vec4 s = texture2D(slope, south);
      vec3 n = vec3(s.rg * 2.0 - 1.0, 0.0);
      n.z = sqrt(max(0.01, 1.0 - dot(n.xy, n.xy)));
      if (lit > 0.5) {
        vec2 a = nearAt.xy + south * nearAt.z, b = wideAt.xy + south * wideAt.z;
        float w = inside(b) * ready.y, k = inside(a) * ready.x, shine = 1.0;
        if (w > 0.0 && k < 1.0) shine = mix(1.0, light(wide, b, 35.0), w);
        if (k > 0.0) shine = mix(shine, light(near, a, 10.0), k);
        color *= sunColor * max(0.0, dot(n, toSun)) * shine + skyColor * (0.55 + 0.45 * n.z);
      } else {
        // Ohne Sonnenstand: Luftbild unverändert, Relief mit Licht aus Nordwest
        vec3 m = normalize(vec3(n.xy * 1.2, n.z));
        color *= mix(1.0, pow(0.35 + 0.92 * max(0.0, dot(m, vec3(-0.5, 0.5, 0.7071))), 2.2), s.b);
      }
      float fog = 1.0 - exp(-density * density * far * far);
      gl_FragColor = vec4(mix(color, haze, fog), 1.0);
      #include <colorspace_fragment>
    }`;

  // ---- Ansicht ----
  const PAGE = `
    <canvas class="gl" tabindex="0" aria-label="3D-Ansicht. Ziehen zum Umschauen, Mausrad zum Zoomen."></canvas>
    <canvas class="names"></canvas>
    <div class="hud short"><dl></dl><button class="more" type="button" aria-expanded="false">Mehr Werte</button><p class="note" role="status"></p></div>
    <button class="close" type="button">Zurück zur Karte</button>
    <div class="about" hidden>
      <p><b>Was stimmt:</b> Gelände, Gipfel, Flughöhe und Erdkrümmung sind im Maßstab 1:1, nichts ist überhöht. In Österreich weichen Gipfel im Gelände meist nur rund 2 m von der Karte ab, in 9 von 10 Fällen unter 9 m.</p>
      <p><b>Gröber im Ausland und direkt an der Grenze:</b> Dort sind Gipfel im Gelände typisch 35 m zu niedrig, manche über 85 m. Plan dort mehr Reserve ein. Die Zahl am Gipfelnamen ist die Höhe aus OpenStreetMap.</p>
      <p><b>Sonne:</b> Der Stand stimmt auf wenige Hundertstel Grad. Bergschatten sind bis rund 13 km um dich mit 26 m Raster gerechnet, bis rund 50 km gröber, weiter weg gar nicht. Die Farben des Lichts sind nachempfunden. Die Schatten, die schon im Luftbild sind, bleiben sichtbar.</p>
      <p><b>Was fehlt:</b> Thermik, Auf- und Abwinde, Wolken, Schnee, Lufträume, Seilbahnen, Leitungen, Bäume und Häuser. Der Wind kommt aus der Vorhersage für Ort, Höhe und Uhrzeit, wenn du in der Planung nichts anderes wählst. Talwind, Lee und Turbulenzen trifft sie oft nicht, und beim Steigen wirst du hier nicht versetzt. Reicht die Höhe nicht, steigst du am Punkt mit dem dort eingestellten Steigwert. Ob es dort wirklich trägt, weiß die Ansicht nicht.</p>
      <p><b>Bedienung:</b> Ziehen zum Umschauen, Mausrad oder zwei Finger zum Zoomen, Doppelklick schaut wieder nach vorn. Leertaste hält an, L wechselt zwischen Luftbild und Farbrelief. Beim Selbstfliegen lenkst du mit den Pfeiltasten, ↑ steigt, ↓ sinkt schneller.</p>
      <p>Nur zum Anschauen und Planen, nicht zum Navigieren.</p>
    </div>
    <div class="sunbox" hidden>
      <label><input class="sun-on" type="checkbox"> Licht und Schatten zur Flugzeit</label>
      <label>Start am <input class="sun-day" type="date"></label>
      <label>um <output class="sun-time"></output></label>
      <input class="sun-slide" type="range" min="0" max="1435" step="5" aria-label="Startzeit">
      <p class="sun-text"></p>
      <p>Mit der Startzeit ändert sich auch der Wind. Die Uhr läuft beim Fliegen mit. Das Luftbild ist ein Foto mit eigenen Schatten, am klarsten siehst du die Sonne im Farbrelief.</p>
    </div>
    <div class="styles" role="group" aria-label="Darstellung des Geländes">
      <button type="button" data-style="foto" title="Taste L wechselt">Luftbild</button>
      <button type="button" data-style="relief" title="Taste L wechselt">Farbrelief</button>
    </div>
    <div class="steer" hidden>
      <button type="button" data-key="up" aria-label="Steigen">▲</button>
      <button type="button" data-key="left" aria-label="Links">◀</button>
      <button type="button" data-key="down" aria-label="Schneller sinken">▼</button>
      <button type="button" data-key="right" aria-label="Rechts">▶</button>
    </div>
    <div class="bar">
      <button class="play" type="button"></button>
      <input class="time" type="range" min="0" max="1000" step="1" value="0" aria-label="Stelle im Flug">
      <select class="rate" aria-label="Zeitraffer">
        ${[1, 5, 10, 20, 50, 100].map((v) => `<option value="${v}">${v}×</option>`).join("")}
      </select>
      <button class="mode" type="button"></button>
      <button class="view" type="button"></button>
      <button class="sun" type="button" aria-expanded="false">Sonne</button>
      <button class="info" type="button" aria-expanded="false">Info</button>
    </div>
    <p class="loading">Gelände wird geladen …</p>
    <div class="credit">Gelände: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles</a> ·
      Luftbild: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> ·
      Gipfel: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps</a></div>`;

  // stops: [{lat, lng, name, ground}], legs und plan wie in app.js (plan ist null bei nur einem Punkt).
  // when: Startzeit als Ortszeit "2027-07-01T13:00". speed und climb in m/s.
  // air: Wind nach Ort, Höhe und Zeit wie in loadAir() in app.js.
  // restart(when) rechnet die Strecke für eine andere Startzeit neu und liefert dieselben Angaben, oder { problem }.
  async function open({ stops, legs, plan, start, ratio, reserve, speed, climb, air, store, when, restart }) {
    await loadThree();
    const T = root.THREE;
    const box = document.createElement("div");
    box.id = "flight";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Flug in 3D");
    box.innerHTML = PAGE;
    const $ = (sel) => box.querySelector(sel);
    const gl = $(".gl"), names = $(".names");
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: gl, antialias: true });
    } catch {
      throw new Error("Dein Browser kann keine 3D-Ansicht anzeigen (WebGL fehlt oder ist abgeschaltet).");
    }
    document.body.append(box);
    const behind = [...document.body.children].filter((el) => el !== box && !el.inert);
    behind.forEach((el) => (el.inert = true));

    // Örtliches Koordinatensystem am Start: x Ost, y oben, z Süd, auf der Erdkugel gerechnet.
    // So stimmt auch, was hinter der Erdkrümmung verschwindet.
    const la0 = stops[0].lat * RAD, ln0 = stops[0].lng * RAD;
    const s0 = Math.sin(la0), c0 = Math.cos(la0);
    function turn(x, y, z, out) { // vom Erdmittelpunkt-System in die örtlichen Richtungen
      return out.set(y, c0 * x + s0 * z, s0 * x - c0 * z);
    }
    function place(lat, lng, h, out = new T.Vector3()) {
      const la = lat * RAD, ln = lng * RAD - ln0, r = R + h;
      turn(r * Math.cos(la) * Math.cos(ln), r * Math.cos(la) * Math.sin(ln), r * Math.sin(la), out);
      out.y -= R;
      return out;
    }
    function axes(lat, lng) {
      const la = lat * RAD, ln = lng * RAD - ln0;
      return {
        up: turn(Math.cos(la) * Math.cos(ln), Math.cos(la) * Math.sin(ln), Math.sin(la), new T.Vector3()),
        east: turn(-Math.sin(ln), Math.cos(ln), 0, new T.Vector3()),
        north: turn(-Math.sin(la) * Math.cos(ln), -Math.sin(la) * Math.sin(ln), Math.cos(la), new T.Vector3()),
      };
    }

    const scene = new T.Scene();
    const haze = new T.Color(0xbfd3e3);
    scene.fog = new T.FogExp2(haze, 1.15e-5);
    const camera = new T.PerspectiveCamera(60, 1, 5, 400000);
    const sky = new T.Mesh(new T.SphereGeometry(200000, 24, 16), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { low: { value: haze }, high: { value: new T.Color(0x3f7fbf) }, up: { value: new T.Vector3(0, 1, 0) },
        toSun: { value: new T.Vector3(0, -1, 0) }, glow: { value: new T.Color(0, 0, 0) } },
      vertexShader: "varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 low; uniform vec3 high; uniform vec3 up; uniform vec3 toSun; uniform vec3 glow; varying vec3 dir;
        void main() {
          vec3 d = normalize(dir);
          vec3 color = mix(low, high, pow(clamp(dot(d, up) * 1.3, 0.0, 1.0), 0.6));
          float c = dot(d, toSun); // Sonnenscheibe in echter Größe (0,53 Grad) mit Schein
          color += glow * (0.35 * pow(max(c, 0.0), 60.0) + 0.6 * pow(max(c, 0.0), 1500.0) + 3.0 * smoothstep(0.999985, 0.999992, c));
          gl_FragColor = vec4(min(color, 1.0), 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    scene.add(sky);

    // ---- Licht und Schatten ----
    const empty = () => {
      const t = new T.DataTexture(new Float32Array(RASTER * RASTER).fill(-1e5), RASTER, RASTER, T.RedFormat, T.FloatType);
      t.minFilter = t.magFilter = T.NearestFilter;
      t.needsUpdate = true;
      return t;
    };
    const light = { // gemeinsame Werte aller Geländekacheln
      near: { value: empty() }, wide: { value: empty() }, ready: { value: new T.Vector2() }, lit: { value: 0 },
      sunColor: { value: new T.Vector3() }, skyColor: { value: new T.Vector3() },
      haze: { value: haze }, density: { value: scene.fog.density },
    };
    const sun = {
      on: store.get("flug-sonne") !== "aus",
      start: Sun.moment(when || ""),
      altitude: 0, azimuth: 0, dir: new T.Vector3(0, 1, 0), dirty: true, shaded: false, drawn: 0,
    };
    if (Number.isNaN(sun.start)) sun.start = Sun.moment(`${Sun.local(Date.now()).slice(0, 10)}T13:00`);
    // Ausschnitte für die Schatten: near 27 km breit mit 26 m Raster, wide 106 km mit 104 m (bei 47° Nord)
    const views = {
      near: { z: 12, key: "", x: 0, y: 0, h: null, shadow: null, done: null },
      wide: { z: 10, key: "", x: 0, y: 0, h: null, shadow: null, done: null },
    };
    async function loadView(v, eye) {
      const p = Geo.pixel(eye.lat, eye.lng, v.z), side = RASTER / 256;
      const x = Math.round(p.x / 256 - side / 2), y = Math.round(p.y / 256 - side / 2), key = `${x}/${y}`;
      if (v.key === key || v.loading) return;
      v.loading = true;
      const h = new Float32Array(RASTER * RASTER);
      let gaps = false;
      await Promise.all(Array.from({ length: side * side }, async (_, k) => {
        const i = k % side, j = (k - i) / side;
        const t = await demTile(v.z, x + i, y + j).catch(() => null);
        if (!t) gaps = true;
        for (let r = 0; r < 256; r++) {
          const to = (j * 256 + r) * RASTER + i * 256;
          if (t) h.set(t.h.subarray(r * 256, r * 256 + 256), to);
          else h.fill(-1e4, to, to + 256);
        }
      }));
      v.loading = false;
      if (closed) return;
      const lat = tileLat(y + side / 2, v.z);
      Object.assign(v, { key, x, y, lat, h, done: null, cell: (2 * Math.PI * R * Math.cos(lat * RAD)) / 2 ** v.z / 256 });
      if (gaps) setTimeout(() => (v.key = ""), 10000); // später noch einmal versuchen
    }
    // Schattengrenze an einem Punkt des Ausschnitts, in Pixeln der Zoomstufe von v gezählt
    function edgeAt(v, px, py) {
      if (!v.shown) return -1e5;
      const i = Math.floor(px - v.shown.x * 256), j = Math.floor(py - v.shown.y * 256);
      return i >= 0 && j >= 0 && i < RASTER && j < RASTER ? v.shadow[j * RASTER + i] : -1e5;
    }
    function castShadows(name) {
      const v = views[name], big = views.wide, f = 2 ** (big.z - v.z);
      const outside = v === big || !big.shadow ? null
        : (i, j) => edgeAt(big, (v.x * 256 + i + 0.5) * f, (v.y * 256 + j + 0.5) * f);
      const cast = Sun.shadow(v.h, RASTER, v.cell, sun, outside);
      v.done = { altitude: sun.altitude, azimuth: sun.azimuth, view: v.key, big: big.done };
      // Raster und Lage gehören zusammen, deshalb hier gemeinsam wechseln
      v.shown = { x: v.x, y: v.y };
      v.shadow = cast;
      const t = light[name].value;
      t.image.data.set(v.shadow);
      t.needsUpdate = true;
      light.ready.value[name === "near" ? "x" : "y"] = 1;
      tiles.forEach(lightTile);
    }
    function lightTile(e) {
      if (!e.mesh) return;
      const u = e.mesh.material.uniforms, [z, x, y] = e.at;
      u.toSun.value.set(sun.dir.dot(e.axes.east), sun.dir.dot(e.axes.north), sun.dir.dot(e.axes.up));
      for (const [name, v] of Object.entries(views)) {
        if (!v.shown) continue;
        const side = RASTER / 256, f = 2 ** (v.z - z);
        u[`${name}At`].value.set((x * f - v.shown.x) / side, (y * f - v.shown.y) / side, f / side);
      }
    }
    const colors = {
      haze: [new T.Color(0x141c29), new T.Color(0xbfd3e3), new T.Color(0xe3c3a4)],
      high: [new T.Color(0x070d18), new T.Color(0x3f7fbf), new T.Color(0x3a679c)],
    };
    function updateSun(eye, now) {
      light.lit.value = sun.on ? 1 : 0;
      const was = { altitude: sun.altitude, azimuth: sun.azimuth };
      Object.assign(sun, Sun.position(sun.start + state.clock * 1000, state.lat, state.lng));
      const ax = axes(state.lat, state.lng), a = sun.altitude * RAD, b = sun.azimuth * RAD;
      sun.dir.set(0, 0, 0).addScaledVector(ax.east, Math.sin(b) * Math.cos(a))
        .addScaledVector(ax.north, Math.cos(b) * Math.cos(a)).addScaledVector(ax.up, Math.sin(a));
      const d = sun.on ? daylight(sun.altitude) : daylight(60);
      if (!sun.on) d.warm = 0;
      light.sunColor.value.fromArray(d.sun);
      light.skyColor.value.fromArray(d.sky);
      const sky3 = sky.material.uniforms;
      haze.copy(colors.haze[0]).lerp(colors.haze[1], d.day).lerp(colors.haze[2], d.warm * 0.7);
      scene.fog.color.copy(haze);
      sky3.high.value.copy(colors.high[0]).lerp(colors.high[1], d.day).lerp(colors.high[2], d.warm * 0.6);
      sky3.toSun.value.copy(sun.dir);
      const shine = sun.on ? ease(-0.8, 0.5, sun.altitude) : 0;
      sky3.glow.value.setRGB(shine, shine * mix(0.95, 0.72, d.warm), shine * mix(0.82, 0.42, d.warm));
      if (Math.hypot(was.altitude - sun.altitude, was.azimuth - sun.azimuth) > 1e-4) tiles.forEach(lightTile);
      if (!sun.on) return;
      loadView(views.wide, eye);
      loadView(views.near, eye);
      // Schatten erneuern, wenn die Sonne weitergewandert ist, höchstens ein Raster je Durchgang
      const old = (v) => !v.done || v.done.view !== v.key ||
        Math.hypot(v.done.altitude - sun.altitude, (v.done.azimuth - sun.azimuth) * Math.cos(a)) > 0.25;
      const due = (v, name) => {
        if (!v.h || !(old(v) || (v === views.near && v.done.big !== views.wide.done))) return false;
        if (!sun.dirty && v.done && v.done.view === v.key && now - v.done.time < 900) return false;
        castShadows(name);
        v.done.time = now;
        return true;
      };
      if (!due(views.wide, "wide")) { if (!due(views.near, "near")) sun.dirty = false; }
      const p = Geo.pixel(state.lat, state.lng, views.near.z), v = views.near;
      sun.shaded = !!v.shadow && v.done?.view === v.key && state.h < edgeAt(v, p.x, p.y);
    }

    // ---- Geländekacheln ----
    const ground = new T.Group();
    scene.add(ground);
    const tiles = new Map(); // code -> { mesh | null, used, failed }
    let style = store.get("flug-bild") === "relief" ? "relief" : "foto";
    let generation = 0, running = 0, frame = 0;
    const indices = (() => {
      const n = SEG + 1, list = [];
      const quad = (a, b, c, d) => list.push(a, c, b, b, c, d);
      for (let j = 0; j < SEG; j++)
        for (let i = 0; i < SEG; i++) quad(j * n + i, j * n + i + 1, (j + 1) * n + i, (j + 1) * n + i + 1);
      // Schürze am Rand gegen Spalten zwischen verschieden feinen Kacheln
      const edges = [(k) => k, (k) => SEG * n + k, (k) => k * n, (k) => k * n + SEG];
      edges.forEach((at, e) => {
        for (let k = 0; k < SEG; k++) quad(at(k), at(k + 1), n * n + e * n + k, n * n + e * n + k + 1);
      });
      return { edges, attr: new T.BufferAttribute(new Uint32Array(list), 1) };
    })();

    function tileBounds(z, x, y) {
      const lat = tileLat(y + 0.5, z), lng = tileLng(x + 0.5, z);
      const width = (2 * Math.PI * R * Math.cos(lat * RAD)) / 2 ** z;
      const mid = z > MIN_Z ? heightAt(lat, lng) : null; // kleine Kacheln eng einfassen, sonst werden zu viele gezeichnet
      const room = mid ? Math.min(2500, width * 0.9 + 150) : 2500;
      return { lat, lng, width, sphere: new T.Sphere(place(lat, lng, mid?.h ?? 1800), width * 0.75 + room) };
    }

    async function texture(z, x, y, t, s) {
      const c = canvas(512), ctx = c.getContext("2d", { willReadFrequently: true });
      const relief = () => {
        if (!t.relief) {
          t.relief = canvas(256);
          reliefShade(t.relief.getContext("2d"), t.h, t.z, tileLat(t.y + 0.5, t.z), true);
        }
        const w = 256 / s;
        ctx.drawImage(t.relief, (x % s) * w, (y % s) * w, w, w, 0, 0, 512, 512);
      };
      const n = tileLat(y, z), so = tileLat(y + 1, z), w = tileLng(x, z), e = tileLng(x + 1, z);
      const covered = so < ORTHO_BOX[2] && n > ORTHO_BOX[0] && w < ORTHO_BOX[3] && e > ORTHO_BOX[1];
      if (style !== "foto" || !covered) {
        relief();
        return { c, photo: null };
      }
      const parts = await Promise.all([0, 1, 2, 3].map((k) =>
        image(`${ORTHO}/${z + 1}/${y * 2 + (k >> 1)}/${x * 2 + (k & 1)}.jpeg`).catch(() => null)));
      parts.forEach((img, k) => img && ctx.drawImage(img, (k & 1) * 256, (k >> 1) * 256, 256, 256));
      // Außerhalb Österreichs ist das Luftbild weiß oder fehlt: dort das Relief zeigen.
      const px = ctx.getImageData(0, 0, 512, 512), d = px.data;
      let holes = false;
      for (let i = 0; i < d.length; i += 4)
        if (d[i + 3] === 0 || (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250)) { d[i + 3] = 0; holes = true; }
      if (holes) {
        const photo = canvas(512);
        photo.getContext("2d").putImageData(px, 0, 0);
        ctx.clearRect(0, 0, 512, 512);
        relief();
        ctx.drawImage(photo, 0, 0);
      }
      return { c, photo: holes ? d : true };
    }

    // Neigung des Geländes je Bildpunkt (Ost und Nord in Rot und Grün). Blau: 255, wo das Relief zu sehen ist.
    function slopes(x, y, t, s, width, photo) {
      const n = s === 1 ? 256 : Math.max(64, 256 / s), px = 256 / s / n, metres = (width / n) * 2;
      const h = new Float32Array(n * n), d = new Uint8Array(n * n * 4);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++)
          h[j * n + i] = sample(t.h, (x % s) * (256 / s) + (i + 0.5) * px - 0.5, (y % s) * (256 / s) + (j + 0.5) * px - 0.5);
      const k = 512 / n;
      for (let j = 0; j < n; j++) {
        const a = Math.max(0, j - 1), b = Math.min(n - 1, j + 1);
        for (let i = 0; i < n; i++) {
          const l = Math.max(0, i - 1), r = Math.min(n - 1, i + 1);
          const east = (h[j * n + l] - h[j * n + r]) / (metres * (r - l) / 2);
          const north = (h[b * n + i] - h[a * n + i]) / (metres * (b - a) / 2);
          const f = 127.5 / Math.sqrt(1 + east * east + north * north), q = (j * n + i) * 4;
          d[q] = 127.5 + east * f;
          d[q + 1] = 127.5 + north * f;
          d[q + 2] = photo === null || (photo !== true && photo[(j * k * 512 + i * k) * 4 + 3] === 0) ? 255 : 0;
          d[q + 3] = 255;
        }
      }
      const map = new T.DataTexture(d, n, n);
      map.magFilter = T.LinearFilter;
      map.minFilter = T.LinearMipmapLinearFilter;
      map.generateMipmaps = true;
      map.needsUpdate = true;
      return map;
    }

    function geometry(z, x, y, t, s, b) {
      const n = SEG + 1, pos = new Float32Array((n * n + 4 * n) * 3), ground = new Float32Array(n * n + 4 * n), uv = new Float32Array((n * n + 4 * n) * 2);
      const v = new T.Vector3(), mid = b.sphere.center;
      const drop = Math.max(40, (b.width / SEG) * 1.5);
      const set = (i, lat, lng, h, down, u, w) => {
        ground[i] = h;
        place(lat, lng, h - down, v);
        pos[i * 3] = v.x - mid.x; pos[i * 3 + 1] = v.y - mid.y; pos[i * 3 + 2] = v.z - mid.z;
        uv[i * 2] = u; uv[i * 2 + 1] = 1 - w;
      };
      const at = (i, j) => sample(t.h, ((x % s + i / SEG) * 256) / s - 0.5, ((y % s + j / SEG) * 256) / s - 0.5);
      const spot = (i, j, k, down) =>
        set(k, tileLat(y + j / SEG, z), tileLng(x + i / SEG, z), at(i, j), down, i / SEG, j / SEG);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) spot(i, j, j * n + i, 0);
      indices.edges.forEach((edge, e) => {
        for (let k = 0; k < n; k++) spot(edge(k) % n, Math.floor(edge(k) / n), n * n + e * n + k, drop);
      });
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.BufferAttribute(pos, 3));
      g.setAttribute("ground", new T.BufferAttribute(ground, 1));
      g.setAttribute("uv", new T.BufferAttribute(uv, 2));
      g.setIndex(indices.attr);
      return g;
    }

    async function build(z, x, y, entry, gen) {
      const s = 2 ** Math.max(0, z - DEM_Z);
      const t = await demTile(Math.min(z, DEM_Z), Math.floor(x / s), Math.floor(y / s));
      const { c, photo } = await texture(z, x, y, t, s);
      if (closed || gen !== generation) return;
      const b = tileBounds(z, x, y);
      const map = new T.CanvasTexture(c);
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      const mesh = new T.Mesh(geometry(z, x, y, t, s, b), new T.ShaderMaterial({
        side: T.DoubleSide, vertexShader: TERRAIN_VERTEX, fragmentShader: TERRAIN_FRAGMENT,
        uniforms: {
          ...light, map: { value: map }, slope: { value: slopes(x, y, t, s, b.width, photo) },
          toSun: { value: new T.Vector3() }, nearAt: { value: new T.Vector3() }, wideAt: { value: new T.Vector3() },
        },
      }));
      entry.axes = axes(b.lat, b.lng);
      entry.at = [z, x, y];
      mesh.position.copy(b.sphere.center);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.visible = entry.mesh?.visible ?? false;
      dispose(entry); // die Kachel in der vorigen Darstellung
      ground.add(mesh);
      entry.mesh = mesh;
      lightTile(entry);
    }

    function dispose(entry) {
      if (!entry.mesh) return;
      ground.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      entry.mesh.material.uniforms.map.value.dispose();
      entry.mesh.material.uniforms.slope.value.dispose();
      entry.mesh.material.dispose();
    }

    const frustum = new T.Frustum(), matrix = new T.Matrix4();
    let pending = 0;
    function updateTiles(eye) {
      frame++;
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const wanted = [], show = [];
      const above = Math.max(0, eye.h - (heightAt(eye.lat, eye.lng)?.h ?? eye.h));
      const here = Geo.pixel(eye.lat, eye.lng, 0);
      const bounds = (z, x, y) => {
        const key = code(z, x, y);
        let e = tiles.get(key);
        if (!e) tiles.set(key, (e = { key, mesh: null, state: "new", used: 0, b: tileBounds(z, x, y) }));
        return e;
      };
      const far = (z, x, y, width) => {
        const k = 2 ** z / 256;
        const dx = Math.max(0, Math.abs(here.x * k - x - 0.5) - 0.5), dy = Math.max(0, Math.abs(here.y * k - y - 0.5) - 0.5);
        return Math.hypot(dx * width, dy * width, above);
      };
      const want = (e, z, x, y, d) => {
        e.used = frame;
        if (e.state === "new") wanted.push({ e, z, x, y, rank: z * 3 + d / e.b.width });
      };
      const visit = (z, x, y) => {
        const e = bounds(z, x, y), d = far(z, x, y, e.b.width);
        if (d > FAR || !frustum.intersectsSphere(e.b.sphere)) return;
        want(e, z, x, y, d);
        if (!e.mesh) return;
        if (z < MAX_Z && d < DETAIL * e.b.width) {
          const kids = [0, 1, 2, 3].map((k) => [z + 1, x * 2 + (k & 1), y * 2 + (k >> 1)]);
          let ready = true;
          for (const k of kids) {
            const c = bounds(...k);
            if (!frustum.intersectsSphere(c.b.sphere)) continue;
            want(c, ...k, far(...k, c.b.width));
            if (!c.mesh) ready = false;
          }
          if (ready) return kids.forEach((k) => visit(...k));
        }
        show.push(e);
      };
      const n = 2 ** MIN_Z / 256, cx = Math.floor(here.x * n), cy = Math.floor(here.y * n);
      for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) visit(MIN_Z, x, y);

      for (const m of ground.children) m.visible = false;
      for (const e of show) e.mesh.visible = true;
      wanted.sort((a, b) => a.rank - b.rank);
      pending = wanted.length + running;
      for (const { e, z, x, y } of wanted) {
        if (running >= 8) break;
        running++;
        e.state = "loading";
        const gen = generation;
        build(z, x, y, e, gen).then(() => gen === generation && (e.state = "done"), () => {
          if (gen !== generation) return;
          e.state = "failed";
          setTimeout(() => (e.state = "new"), 5000); // später noch einmal versuchen
        }).finally(() => running--);
      }
      if (ground.children.length > MAX_TILES) {
        const old = [...tiles.values()].filter((e) => e.mesh && e.used < frame).sort((a, b) => a.used - b.used);
        for (const e of old.slice(0, ground.children.length - MAX_TILES)) {
          dispose(e);
          tiles.delete(e.key);
        }
      }
      return show.length;
    }

    // ---- Strecke ----
    let flight = plan && plan.flight;
    const total = plan ? plan.legs[plan.legs.length - 1].base + plan.legs[plan.legs.length - 1].dist : 0;
    function onRoute(leg, d) {
      const l = plan.legs[leg], f = l.dist > 0 ? (d - l.base) / l.dist : 0, a = stops[leg], b = stops[leg + 1];
      return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
    }
    function bearing(a, b) {
      const y = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * RAD);
      return Math.atan2(y, b.lat - a.lat);
    }
    const pins = []; // Wegpunkte mit Namen
    const extras = [], lines = []; // was beim Schließen freizugeben ist, und was davon in der Szene liegt
    function addLine(points, color, Kind = T.Line) {
      const g = new T.BufferGeometry().setFromPoints(points);
      const m = new T.LineBasicMaterial({ color });
      const l = new Kind(g, m);
      l.frustumCulled = false;
      scene.add(l);
      lines.push(l);
      extras.push(g, m);
    }
    function drawRoute() {
      lines.splice(0).forEach((l) => scene.remove(l));
      extras.splice(0).forEach((o) => o.dispose());
      pins.length = 0;
      const path = [], wall = [], band = [];
      for (const p of flight.parts) {
        if (p.kind === "climb") {
          const q = onRoute(p.leg, p.d0);
          path.push(place(q.lat, q.lng, p.h0), place(q.lat, q.lng, p.h1));
          continue;
        }
        const track = legs[p.leg].track;
        const every = Math.max(1, Math.floor(80 / (track[1]?.d || 80)));
        const dir = bearing(stops[p.leg], stops[p.leg + 1]);
        let last = null;
        track.forEach((q, k) => {
          if (k % every && k !== track.length - 1) return;
          const pos = onRoute(p.leg, p.d0 + q.d), h = p.h[k];
          const ax = axes(pos.lat, pos.lng);
          const side = ax.east.multiplyScalar(Math.cos(dir) * 0.8).addScaledVector(ax.north, -Math.sin(dir) * 0.8);
          const top = place(pos.lat, pos.lng, h);
          const mid = place(pos.lat, pos.lng, h - 12);
          const now = { top, low: place(pos.lat, pos.lng, Math.min(h, q.ground)), l: mid.clone().sub(side), r: mid.clone().add(side) };
          path.push(top);
          if (last) {
            wall.push(last.top, last.low, now.top, now.top, last.low, now.low);
            band.push(last.l, last.r, now.l, now.l, last.r, now.r);
          }
          last = now;
        });
      }
      addLine(path, 0x17e07a);
      for (const [list, opacity] of [[wall, 0.16], [band, 0.6]]) {
        const g = new T.BufferGeometry().setFromPoints(list);
        const m = new T.MeshBasicMaterial({ color: 0x17e07a, transparent: true, opacity, side: T.DoubleSide, depthWrite: false });
        const mesh = new T.Mesh(g, m);
        mesh.frustumCulled = false;
        scene.add(mesh);
        lines.push(mesh);
        extras.push(g, m);
      }
      const posts = [];
      stops.forEach((s, i) => {
        const arrive = i === 0 ? start : flight.parts.filter((p) => p.leg === i - 1).pop().h1;
        const top = Math.max(arrive, s.ground + 60);
        posts.push(place(s.lat, s.lng, s.ground), place(s.lat, s.lng, top));
        pins.push({ text: `${i + 1} ${s.name}`, stop: s, at: place(s.lat, s.lng, top) });
      });
      addLine(posts, 0xff4f9a, T.LineSegments);
    }
    if (flight) drawRoute();

    // ---- Schirm für die Ansicht von hinten ----
    const glider = new T.Group();
    {
      const mat = (color) => {
        const m = new T.MeshBasicMaterial({ color, side: T.DoubleSide, fog: false });
        extras.push(m);
        return m;
      };
      const colors = [mat(0xe8453c), mat(0xf7f3ea)], strings = [], cells = 16;
      const rim = (k) => { // Bogen der Kappe: Spannweite 11 m, 7,5 m über dem Piloten
        const a = ((k / cells) * 2 - 1) * 0.95, chord = 2.6 * Math.sqrt(1 - ((k / cells) * 2 - 1) ** 2 * 0.75);
        return { x: Math.sin(a) * 6.4, y: 2 + Math.cos(a) * 5.5, chord };
      };
      for (let k = 0; k < cells; k++) {
        const a = rim(k), b = rim(k + 1);
        const V = (r, f, dy = 0) => new T.Vector3(r.x, r.y + dy, -f * r.chord);
        const pts = [];
        // Vorderkante, dicke Stelle, Hinterkante: oben und unten
        for (const [f0, d0, f1, d1] of [[0.45, 0, 0.2, 0.35], [0.2, 0.35, -0.55, 0], [0.45, 0, -0.55, 0]])
          pts.push(V(a, f0, d0), V(b, f0, d0), V(a, f1, d1), V(a, f1, d1), V(b, f0, d0), V(b, f1, d1));
        const g = new T.BufferGeometry().setFromPoints(pts);
        extras.push(g);
        glider.add(new T.Mesh(g, colors[k > 2 && k < 13 ? 0 : 1]));
        if (k % 2 === 0) strings.push(V(a, 0.2), new T.Vector3(Math.sign(a.x) * 0.25, 0.4, 0));
      }
      const sg = new T.BufferGeometry().setFromPoints(strings);
      extras.push(sg);
      glider.add(new T.LineSegments(sg, mat(0x333333)));
      const body = new T.SphereGeometry(0.45, 12, 8);
      extras.push(body);
      const pod = new T.Mesh(body, mat(0x24313d));
      pod.scale.set(0.8, 0.8, 2.2);
      const head = new T.Mesh(body, mat(0xffffff));
      head.scale.setScalar(0.4);
      head.position.set(0, 0.5, 0.35);
      glider.add(pod, head);
      scene.add(glider);
    }

    // ---- Gipfel ----
    const summits = new Map(); // Schlüssel -> { lat, lng, name, ele, at, seen, checked, shown }
    let summitsFrom = null, summitRun = 0;
    async function loadSummits(eye) {
      if (summitsFrom && Geo.distance(summitsFrom, eye) < 8000) return;
      summitsFrom = { lat: eye.lat, lng: eye.lng };
      const run = ++summitRun, span = 0.3, wide = span / Math.cos(eye.lat * RAD);
      const [near, all] = await Promise.all([
        peaksInside(eye.lat - span, eye.lng - wide, eye.lat + span, eye.lng + wide), peaksOverview()]);
      if (run !== summitRun || closed) return;
      const keep = new Set();
      for (const [lat, lng, full, ele] of [...near, ...all]) {
        if (Geo.distance(eye, { lat, lng }) > FAR - 10000) continue;
        const key = `${lat}/${lng}`;
        keep.add(key);
        if (!summits.has(key)) summits.set(key, {
          lat, lng, ele, name: full.length > 26 ? full.split(" - ")[0] : full,
          at: new T.Vector3(), d: 0, score: 0, seen: false, checked: -1, level: -1,
        });
      }
      for (const key of summits.keys()) if (!keep.has(key)) summits.delete(key);
    }

    // Freie Sicht? Geht den Sehstrahl ab und vergleicht ihn mit Gelände und Erdkrümmung.
    function visible(eye, s, top) {
      for (let d = 150; d < s.d * 0.99 - 150; d += Math.max(60, d * 0.015)) {
        const f = d / s.d;
        const ray = eye.h + (top - eye.h) * f - (d * (s.d - d)) / (2 * R);
        const g = heightAt(eye.lat + (s.lat - eye.lat) * f, eye.lng + (s.lng - eye.lng) * f);
        if (g && g.h > ray) return false;
      }
      return true;
    }

    const screen = new T.Vector3();
    function project(at, w, h) {
      screen.copy(at).applyMatrix4(camera.matrixWorldInverse);
      if (screen.z > -5) return null;
      screen.applyMatrix4(camera.projectionMatrix);
      return { x: ((screen.x + 1) / 2) * w, y: ((1 - screen.y) / 2) * h };
    }

    let order = [], cursor = 0;
    const SIZE = small ? 12 : 13, LINE = SIZE + 2;
    function chooseNames(eye, w, h, ctx) {
      order = [];
      for (const s of summits.values()) {
        s.d = Geo.distance(eye, s);
        // Hohe und nahe Gipfel zuerst; schon gezeigte behalten ihren Platz eher.
        s.score = (s.ele ?? 1000) - s.d * 0.025 + (s.level >= 0 ? 120 : 0);
        if (s.d > 40 && project(s.at.lengthSq() ? s.at : place(s.lat, s.lng, s.ele ?? 1500, s.at), w, h)) order.push(s);
      }
      order.sort((a, b) => b.score - a.score);
      const until = performance.now() + 5;
      const list = order.slice(0, 500);
      for (let k = 0; k < list.length && performance.now() < until; k++) {
        const s = list[cursor++ % list.length];
        const g = heightAt(s.lat, s.lng);
        if (!g) { s.seen = false; continue; }
        place(s.lat, s.lng, g.h, s.at);
        const ele = s.ele !== null && Math.abs(s.ele - g.h) < 200 ? Math.max(s.ele, g.h) : g.h;
        s.seen = visible(eye, s, ele + 10);
      }
      // Platz suchen: bis zu vier Höhenstufen über dem Gipfel, ohne Überschneidung
      const boxes = pins.map((p) => p.box).filter(Boolean);
      for (const sel of [".hud", ".bar", ".close", ".styles"]) { // nichts hinter den Anzeigen
        const q = $(sel);
        boxes.push([q.offsetLeft, q.offsetTop, q.offsetLeft + q.offsetWidth, q.offsetTop + q.offsetHeight]);
      }
      let count = 0;
      for (const s of summits.values()) s.next = -1;
      ctx.font = `600 ${SIZE}px system-ui, sans-serif`;
      for (const s of list) {
        if (count >= (small ? 16 : 40)) break;
        if (!s.seen) continue;
        const at = project(s.at, w, h);
        if (!at || at.x < 0 || at.x > w || at.y < 0 || at.y > h) continue;
        s.width ??= Math.max(ctx.measureText(s.name).width, ctx.measureText("3000 m · 100 km").width * 0.95);
        const levels = [0, 1, 2, 3];
        if (s.level > 0) levels.unshift(s.level);
        for (const level of levels) {
          const y = at.y - 16 - level * (2 * LINE + 6);
          const b = [at.x - s.width / 2 - 5, y - 2 * LINE, at.x + s.width / 2 + 5, y + 4];
          if (b[1] < 0 || boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
          boxes.push(b);
          s.next = level;
          count++;
          break;
        }
      }
      for (const s of summits.values()) s.level = s.next;
    }

    function drawNames(eye, w, h, ctx) {
      ctx.clearRect(0, 0, w, h);
      ctx.textAlign = "center";
      ctx.lineJoin = "round";
      const text = (t, x, y, fill, weight) => {
        ctx.font = `${weight} ${SIZE}px system-ui, sans-serif`;
        ctx.strokeStyle = "#0e1a24e0";
        ctx.lineWidth = 3.5;
        ctx.strokeText(t, x, y);
        ctx.fillStyle = fill;
        ctx.fillText(t, x, y);
      };
      for (const s of summits.values()) {
        if (s.level < 0) continue;
        const at = project(s.at, w, h);
        if (!at) continue;
        const y = at.y - 16 - s.level * (2 * LINE + 6);
        ctx.strokeStyle = "#ffffffc0";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(at.x, y + 3);
        ctx.lineTo(at.x, at.y);
        ctx.stroke();
        text(s.name, at.x, y - LINE, "#fff", 600);
        text(`${s.ele === null ? "" : `${Math.round(s.ele)} m · `}${num(s.d / 1000, s.d < 10000 ? 1 : 0)} km`, at.x, y, "#dbe6ee", 400);
      }
      for (const p of pins) {
        p.box = null;
        const d = Geo.distance(eye, p.stop), at = d > 60 && project(p.at, w, h);
        if (!at || at.x < -100 || at.x > w + 100) continue;
        ctx.font = `700 ${SIZE}px system-ui, sans-serif`;
        const label = `${p.text} · ${num(d / 1000, 1)} km`, half = ctx.measureText(label).width / 2 + 7;
        // Liegen zwei Schilder aufeinander, rückt das spätere nach oben.
        const hit = (o) => o.box && Math.abs(o.box[0] + o.box[2] - 2 * at.x) < o.box[2] - o.box[0] + 2 * half && Math.abs(o.box[3] - at.y) < LINE + 11;
        for (let k = 0; k < pins.length; k++) {
          const other = pins.find((o) => o !== p && pins.indexOf(o) < pins.indexOf(p) && hit(o));
          if (!other) break;
          at.y = other.box[1] - 3;
        }
        ctx.fillStyle = "#c2185b";
        ctx.beginPath();
        ctx.roundRect(at.x - half, at.y - LINE - 9, half * 2, LINE + 8, 5);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.fillText(label, at.x, at.y - 9);
        p.box = [at.x - half, at.y - LINE - 9, at.x + half, at.y];
      }
    }

    // ---- Zustand und Bedienung ----
    let closed = false;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const state = {
      t: 0, clock: 0, playing: false, free: !flight, chase: false, rate: 10,
      lat: stops[0].lat, lng: stops[0].lng, h: start,
      heading: flight ? bearing(stops[0], stops[Math.min(1, stops.length - 1)]) : 0, yaw: 0, pitch: 0, bank: 0, flown: 0, landed: false,
    };
    const savedRate = Number(store.get("flug-tempo"));
    if ([1, 5, 10, 20, 50, 100].includes(savedRate)) state.rate = savedRate;
    $(".rate").value = state.rate;
    const keys = { left: false, right: false, up: false, down: false };

    function label() {
      $(".play").textContent = state.playing ? "Pause" : flight && !state.free && state.t >= flight.time ? "Nochmal" : "Weiter";
      $(".time").hidden = state.free;
      $(".mode").hidden = !flight;
      $(".mode").textContent = state.free ? "Zurück zur Strecke" : "Selbst fliegen";
      $(".view").textContent = state.chase ? "Pilotensicht" : "Von hinten";
      for (const b of box.querySelectorAll("[data-style]")) b.setAttribute("aria-pressed", String(b.dataset.style === style));
      $(".steer").hidden = !state.free;
    }
    function play(on) {
      if (on && !state.free && state.t >= flight.time) state.t = 0;
      if (on && state.landed) { state.h += 100; state.landed = false; } // nach der Landung wieder hoch
      state.playing = on;
      label();
    }
    $(".play").onclick = () => play(!state.playing);
    $(".time").oninput = (e) => {
      state.t = (e.target.value / 1000) * flight.time;
      label();
    };
    $(".rate").onchange = (e) => {
      state.rate = Number(e.target.value);
      store.set("flug-tempo", state.rate);
    };
    $(".mode").onclick = () => {
      state.free = !state.free;
      state.bank = 0;
      state.landed = false;
      if (state.free) play(true);
      label();
    };
    $(".view").onclick = () => { state.chase = !state.chase; label(); };
    function setStyle(next) {
      if (next === style) return;
      style = next;
      store.set("flug-bild", style);
      generation++;
      // Die alten Kacheln bleiben stehen, bis die neuen fertig sind. So gibt es beim Umschalten keine Lücken.
      tiles.forEach((e) => (e.state = "new"));
      label();
    }
    for (const b of box.querySelectorAll("[data-style]")) b.onclick = () => setStyle(b.dataset.style);
    const panels = { ".info": ".about", ".sun": ".sunbox" };
    for (const button in panels) {
      $(button).onclick = () => { // immer nur ein Feld offen
        const show = $(panels[button]).hidden;
        for (const b in panels) {
          $(panels[b]).hidden = !(b === button && show);
          $(b).setAttribute("aria-expanded", String(b === button && show));
        }
        placePanels();
      };
    }
    function placePanels() { // über der Leiste, die je nach Breite ein- oder mehrzeilig ist
      $(".sunbox").style.bottom = `${box.clientHeight - $(".bar").offsetTop + 8}px`;
    }
    function showSun() {
      const at = Sun.local(sun.start), day = Sun.times(sun.start, stops[0].lat, stops[0].lng);
      $(".sun-on").checked = sun.on;
      $(".sun-day").value = at.slice(0, 10);
      $(".sun-time").textContent = `${at.slice(11)} Uhr`;
      $(".sun-slide").value = Number(at.slice(11, 13)) * 60 + Number(at.slice(14));
      $(".sun-text").textContent = `An diesem Tag geht die Sonne am Start um ${Sun.local(day.rise).slice(11)} Uhr auf ` +
        `und um ${Sun.local(day.set).slice(11)} Uhr unter, ohne Berge am Horizont gerechnet.`;
    }
    function setStart(text) {
      const ms = Sun.moment(text);
      if (Number.isNaN(ms)) return;
      sun.start = ms;
      sun.dirty = true;
      showSun();
      clearTimeout(waiting);
      waiting = setTimeout(replan, 400);
    }
    // Andere Startzeit, anderer Wind: die Strecke neu rechnen und neu zeichnen.
    let waiting = 0, asked = 0, problem = "";
    async function replan() {
      const mine = ++asked, next = await restart(Sun.local(sun.start)).catch((e) => ({ problem: e.message }));
      if (closed || mine !== asked) return;
      problem = next.problem ?? "";
      if (problem) return;
      air = next.air;
      if (!flight) return;
      const done = state.t / flight.time; // an derselben Stelle weiterfliegen
      ({ legs, plan } = next);
      flight = plan.flight;
      state.t = done * flight.time;
      drawRoute();
    }
    $(".sun-on").onchange = (e) => {
      sun.on = e.target.checked;
      sun.dirty = true;
      store.set("flug-sonne", sun.on ? "an" : "aus");
    };
    $(".sun-day").onchange = (e) => e.target.value && setStart(`${e.target.value}T${Sun.local(sun.start).slice(11)}`);
    $(".sun-slide").oninput = (e) => {
      const m = Number(e.target.value), two = (v) => String(v).padStart(2, "0");
      setStart(`${Sun.local(sun.start).slice(0, 10)}T${two(Math.floor(m / 60))}:${two(m % 60)}`);
    };
    showSun();
    $(".close").onclick = close;
    for (const b of box.querySelectorAll("[data-key]")) {
      b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); keys[b.dataset.key] = true; };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => (keys[b.dataset.key] = false);
    }

    const arrows = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
    function onKey(e) {
      const down = e.type === "keydown";
      if (down && e.key === "Escape") return close();
      const inField = e.target.matches?.("input, select");
      if (arrows[e.key] && state.free && !inField) {
        keys[arrows[e.key]] = down;
        e.preventDefault();
      } else if (down && !e.repeat && !inField && e.key.toLowerCase() === "l" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setStyle(style === "foto" ? "relief" : "foto");
      } else if (down && e.key === " " && !e.target.matches?.("button, select")) {
        if (!e.repeat) play(!state.playing);
        e.preventDefault();
      }
    }
    const release = () => Object.keys(keys).forEach((k) => (keys[k] = false));
    addEventListener("keydown", onKey);
    addEventListener("keyup", onKey);
    addEventListener("blur", release);

    const touches = new Map();
    const zoom = (f) => {
      camera.fov = clamp(camera.fov * f, 12, 80);
      camera.updateProjectionMatrix();
    };
    const spread = () => {
      const [a, b] = [...touches.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    gl.onpointerdown = (e) => {
      gl.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    gl.onpointermove = (e) => {
      const p = touches.get(e.pointerId);
      if (!p) return;
      const before = touches.size === 2 ? spread() : 0;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (touches.size === 2) return zoom(before / Math.max(1, spread()));
      const scale = (camera.fov * RAD) / gl.clientHeight;
      state.yaw = Math.atan2(Math.sin(state.yaw - dx * scale), Math.cos(state.yaw - dx * scale));
      state.pitch = clamp(state.pitch + dy * scale, -1.3, 1.3);
    };
    gl.onpointerup = gl.onpointercancel = (e) => touches.delete(e.pointerId);
    gl.ondblclick = () => {
      state.yaw = state.pitch = 0;
      camera.fov = 60;
      camera.updateProjectionMatrix();
    };
    gl.addEventListener("wheel", (e) => {
      e.preventDefault();
      zoom(Math.exp(clamp(e.deltaY, -100, 100) * 0.0015));
    }, { passive: false });
    gl.addEventListener("webglcontextlost", () => {
      if (closed) return;
      close();
      const err = document.getElementById("error");
      err.textContent = "Die 3D-Ansicht wurde vom Browser beendet, meist weil der Speicher der Grafikkarte voll ist. Öffne sie noch einmal.";
      err.hidden = false;
    });

    function resize() {
      const w = box.clientWidth, h = box.clientHeight, ratio = Math.min(devicePixelRatio || 1, 2);
      renderer.setPixelRatio(small ? Math.min(ratio, 1.5) : ratio);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      names.width = w * ratio;
      names.height = h * ratio;
      names.getContext("2d").setTransform(ratio, 0, 0, ratio, 0, 0);
      placePanels();
    }
    addEventListener("resize", resize);

    function close() {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(loop);
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKey);
      removeEventListener("blur", release);
      removeEventListener("resize", resize);
      tiles.forEach(dispose);
      light.near.value.dispose();
      light.wide.value.dispose();
      extras.forEach((o) => o.dispose());
      sky.geometry.dispose();
      sky.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      behind.forEach((el) => (el.inert = false));
      box.remove();
      root.Flight3D.current = null;
      document.getElementById("fly").focus();
    }

    // ---- Ablauf ----
    const windHere = () => air.wind((air.near ?? air.spot)(state), state.h, state.clock);
    function move(dt) {
      const run = state.playing ? dt * state.rate : 0;
      if (!state.free) {
        state.clock = state.t = Math.min(flight.time, state.t + run);
        const f = Geo.flightAt(flight, legs, state.t), pos = onRoute(f.leg, f.d);
        Object.assign(state, { lat: pos.lat, lng: pos.lng, h: f.h, flown: f.d, leg: f.leg, kind: f.kind, bank: 0 });
        // Gegen den Seitenwind hält der Schirm vor: Er schaut nicht genau dorthin, wohin er fliegt.
        const course = bearing(stops[f.leg], stops[f.leg + 1]), w = windHere();
        const cross = w.speed * Math.sin(w.from * RAD - course);
        const turnTo = course + Math.asin(clamp(cross / speed, -1, 1)) - state.heading;
        state.ground = f.kind === "climb" ? null : plan && Task.overGround(course / RAD, { ratio, speed, wind: w });
        state.heading += Math.atan2(Math.sin(turnTo), Math.cos(turnTo)) * (1 - Math.exp(-dt * 2.5));
        if (state.playing && state.t >= flight.time) play(false);
        return;
      }
      const steer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      state.bank += (steer * 0.5 - state.bank) * (1 - Math.exp(-dt * 4));
      if (!run) return;
      state.clock += run;
      state.heading += state.bank * 0.9 * dt; // bewusst nicht mit dem Zeitraffer, sonst ist es nicht lenkbar
      // Der Schirm fliegt geradeaus durch die Luft, der Wind versetzt ihn.
      air.follow(state);
      const wind = windHere(), from = wind.from * RAD;
      const north = (speed * Math.cos(state.heading) - wind.speed * Math.cos(from)) * run;
      const east = (speed * Math.sin(state.heading) - wind.speed * Math.sin(from)) * run;
      const over = Math.hypot(north, east) / run;
      state.ground = { speed: over, ratio: (ratio * over) / speed };
      state.lat += north / R / RAD;
      state.lng += east / (R * Math.cos(state.lat * RAD)) / RAD;
      state.h += ((keys.up ? 3 : 0) - (keys.down ? 4 : 0) - speed / ratio) * run;
      state.h = Math.min(state.h, 6000);
      const g = heightAt(state.lat, state.lng);
      if (g && state.h < g.h + 2) {
        state.h = g.h + 2;
        state.landed = true;
        play(false);
      }
    }

    const look = new T.Vector3();
    function aim() {
      const ax = axes(state.lat, state.lng);
      const dir = (h, p) => look.set(0, 0, 0).addScaledVector(ax.east, Math.sin(h) * Math.cos(p))
        .addScaledVector(ax.north, Math.cos(h) * Math.cos(p)).addScaledVector(ax.up, Math.sin(p)).clone();
      const at = place(state.lat, state.lng, state.h);
      const yaw = state.heading + state.yaw;
      const pitch = clamp(state.pitch - (state.chase ? 0.2 : 0.1), -1.5, 1.5);
      const view = dir(yaw, pitch);
      const eye = { lat: state.lat, lng: state.lng, h: state.h };
      if (state.chase) {
        const back = 34 * Math.cos(pitch), up = -34 * Math.sin(pitch) + 10;
        eye.lat -= (back * Math.cos(yaw)) / R / RAD;
        eye.lng -= (back * Math.sin(yaw)) / (R * Math.cos(eye.lat * RAD)) / RAD;
        eye.h += up;
      }
      const g = heightAt(eye.lat, eye.lng);
      if (g) eye.h = Math.max(eye.h, g.h + 8); // nie im Boden stecken, auch am Startplatz nicht
      place(eye.lat, eye.lng, eye.h, camera.position);
      camera.up.copy(ax.up);
      camera.lookAt(view.add(camera.position));
      camera.updateMatrixWorld();
      sky.position.copy(camera.position);
      sky.material.uniforms.up.value.copy(ax.up);
      glider.visible = state.chase;
      if (state.chase) {
        glider.position.copy(at);
        glider.up.copy(ax.up);
        glider.lookAt(at.clone().sub(dir(state.heading, 0))); // Flugrichtung ist -z
        glider.rotateZ(-state.bank);
      }
      return eye;
    }

    const hud = $(".hud dl"), rows = new Map();
    $(".hud .more").onclick = () => { // nur am Handy zu sehen
      const short = $(".hud").classList.toggle("short");
      $(".hud .more").textContent = short ? "Mehr Werte" : "Weniger";
      $(".hud .more").setAttribute("aria-expanded", String(!short));
    };
    const MAIN = ["Höhe", "Über Grund", "Wind", "Nächster", "Entfernung"]; // am Handy immer sichtbar
    function row(key, value, cls = "") {
      if (!rows.has(key)) {
        const dt = document.createElement("dt"), dd = document.createElement("dd");
        dt.textContent = key;
        dt.dataset.main = dd.dataset.main = MAIN.includes(key);
        hud.append(dt, dd);
        rows.set(key, { dt, dd });
      }
      const { dt, dd } = rows.get(key);
      dt.hidden = dd.hidden = value === null;
      if (dd.textContent !== value) dd.textContent = value ?? "";
      dd.className = cls;
    }
    let austrian = true;
    function showHud() {
      const g = heightAt(state.lat, state.lng);
      const over = g && g.z === DEM_Z ? state.h - g.h : null; // nur aus der feinsten Kachel
      row("Höhe", `${num(state.h)} m`, "big");
      row("Über Grund", over === null ? "…" : `${num(Math.max(0, over))} m`, over !== null && over < reserve ? "big low" : "big");
      const points = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
      const compass = (a) => points[mod(Math.round(a / (Math.PI / 4)), 8)];
      row("Blick", compass(state.heading + state.yaw));
      const w = windHere();
      row("Wind", air.calm ? null : `${num(w.speed * 3.6)} km/h aus ${compass(w.from * RAD)}`);
      row("Tempo", state.ground ? `${num(state.ground.speed * 3.6)} km/h über Grund` : null);
      row("Gleitzahl", state.ground && !air.calm ? `${num(state.ground.ratio, 1)} über Grund` : null);
      row("Uhrzeit", Sun.local(sun.start + state.clock * 1000).slice(11));
      row("Sonne", !sun.on ? null : sun.altitude < -0.3 ? "untergegangen"
        : `${compass(sun.azimuth * RAD)}, ${num(Math.max(0, sun.altitude))}° hoch${sun.shaded ? ", verdeckt" : ""}`);
      if (flight) {
        const next = state.free ? null : stops[state.leg + 1];
        const min = Math.floor(state.t / 60);
        row("Strecke", next && `${num(state.flown / 1000, 1)} von ${num(total / 1000, 1)} km`);
        row("Flugzeit", next && `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`);
        row("Nächster", next && next.name);
        row("Entfernung", next && `${num(Geo.distance(state, next) / 1000, 1)} km`);
      }
      const notes = [];
      if (state.landed) notes.push("Gelandet. Mit „Weiter“ geht es 100 m höher weiter.");
      else if (!state.free && state.kind === "climb") notes.push("Hier fehlt Höhe: Du steigst mit angenommenen " + num(climb, 1) + " m/s.");
      if (problem) notes.push(`Für die neue Startzeit geht es nicht: ${problem} Du siehst weiter den Flug von vorher.`);
      if (!austrian && style === "foto") notes.push("Das Luftbild gibt es nur für Österreich, hier siehst du das Farbrelief.");
      if (!austrian) notes.push("Gelände im Ausland gröber: Gipfel sind hier oft 35 m zu niedrig, manche über 85 m.");
      const text = notes.join(" ");
      if ($(".note").textContent !== text) $(".note").textContent = text;
      if (flight && document.activeElement !== $(".time") || state.playing) $(".time").value = flight ? (state.t / flight.time) * 1000 : 0;
    }

    let loop = 0, before = performance.now(), slow = 0, started = false;
    const opened = before;
    function tick(now) {
      loop = requestAnimationFrame(tick);
      const dt = Math.min(0.1, Math.max(0, (now - before) / 1000));
      before = now;
      move(dt);
      const eye = aim(), w = box.clientWidth, h = box.clientHeight, ctx = names.getContext("2d");
      if (now - slow > 120) {
        slow = now;
        state.drawn = updateTiles(eye);
        state.pending = pending;
        updateSun(eye, now);
        loadSummits(eye);
        chooseNames(eye, w, h, ctx);
        showHud();
        inAustria(state.lat, state.lng).then((yes) => (austrian = yes));
        const ready = heightAt(state.lat, state.lng)?.z === DEM_Z && state.drawn > 0;
        // Erst losfliegen, wenn das Gelände da ist, aber höchstens 12 Sekunden warten
        if (!started && ((ready && pending < 6) || now - opened > 12000)) {
          started = true;
          $(".loading").hidden = true;
          if (!calm) play(true);
        }
        if (started && !state.drawn) {
          $(".loading").hidden = false;
          $(".loading").textContent = "Gelände lädt noch. Wenn nichts kommt, prüf die Internetverbindung.";
        } else if (started) $(".loading").hidden = true;
      }
      renderer.render(scene, camera);
      drawNames(eye, w, h, ctx);
    }

    resize();
    label();
    gl.focus();
    root.Flight3D.current = { state, sun, views, light, summits, tiles, heightAt, renderer, camera, close };
    loop = requestAnimationFrame(tick);
  }

  root.Flight3D = { open, current: null };
})(this);
