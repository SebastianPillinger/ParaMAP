// Windkarte: Farbfläche und Pfeile aus der Vorhersage, mit Reglern für Höhe und Zeit. Gerechnet wird in wind.js.
// windLayer({ store, when, below }) liefert eine Leaflet-Ebene. when() nennt die gewünschte Startzeit in ms,
// im Element below stehen die Regler am Handy (phone: MediaQueryList).
(function (root) {
  const ALPHA = 150, MAX_FIELDS = 26; // Felder im Speicher, je rund 2,5 MB
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const kmh = (speed) => `${Math.round(speed * 3.6)} km/h`;
  const compass = (deg) => ["N", "NO", "O", "SO", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];

  // ---- Daten ----
  let worker = null, jobs = 0;
  const waiting = new Map(), cache = new Map(), runs = {}, grids = {};
  function ask(job, signal) {
    if (!worker) {
      worker = new Worker("vendor/openmeteo/worker.js", { type: "module" });
      worker.onmessage = ({ data }) => {
        const job = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.error) job?.no(Object.assign(new Error(data.error), { status: data.status }));
        else job?.yes(data.data);
      };
      worker.onerror = () => {
        for (const job of waiting.values()) job.no(new Error("Der Browser kann die Wetterdateien nicht lesen"));
        waiting.clear();
        worker.terminate();
        worker = null;
      };
    }
    return new Promise((yes, no) => {
      const id = ++jobs, target = worker;
      waiting.set(id, { yes, no });
      signal?.addEventListener("abort", () => target.postMessage({ abort: id }));
      worker.postMessage({ ...job, id });
    });
  }
  // Der neueste fertige Modelllauf. Nach 20 Minuten wird nachgesehen, ob es einen neueren gibt.
  async function latest(key) {
    if (runs[key] && Date.now() - runs[key].seen < 12e5) return runs[key];
    const read = async (dir) => {
      const answer = await fetch(`${Wind.DATA}data_spatial/${dir}/latest.json`, { cache: "no-cache" });
      if (!answer.ok) throw new Error("Kein Modelllauf gefunden");
      return answer.json();
    };
    const dirs = [...new Set(Wind.MODELS[key].ground.map((g) => g.dir))];
    const found = await Promise.all(dirs.map(read));
    // Die Dateien eines Laufs kommen nacheinander: den älteren nehmen, bis beide da sind.
    const run = found.map((f) => f.reference_time).sort()[0];
    const times = found.find((f) => f.reference_time === run).valid_times;
    return (runs[key] = { run, times, seen: Date.now() });
  }
  function grid(key) {
    const m = Wind.MODELS[key];
    return (grids[key] ??= (async () => {
      const fields = [{ ranges: m.ranges }];
      const [[terrain], cells] = await Promise.all([
        ask({ file: Wind.DATA + m.terrain, fields, keep: true }),
        m.cells && ask({ file: Wind.DATA + m.cells, fields: [{ name: "lat" }, { name: "lon" }], keep: true }),
      ]);
      for (let i = 0; i < terrain.length; i++) if (terrain[i] === -999) terrain[i] = 0; // Meer
      const weights = cells && Wind.cellWeights(...cells, m.raster);
      return { terrain: weights ? Wind.toRaster(weights, terrain) : terrain, weights };
    })().catch((e) => { delete grids[key]; throw e; }));
  }
  // Mehrere Felder einer Datei als Raster, schon geladene aus dem Speicher
  async function fields(key, run, dir, time, names, signal) {
    const m = Wind.MODELS[key], id = (name) => `${dir} ${run} ${time} ${name}`;
    const missing = names.filter((name) => !cache.has(id(name)));
    if (missing.length) {
      const [{ weights }, data] = await Promise.all([grid(key),
        ask({ file: Wind.fileUrl(dir, run, time), fields: missing.map((name) => ({ name, ranges: m.ranges })) }, signal)]);
      missing.forEach((name, i) => cache.set(id(name), weights ? Wind.toRaster(weights, data[i]) : data[i]));
    }
    return names.map((name) => {
      const field = cache.get(id(name));
      cache.delete(id(name)); // zuletzt gebraucht nach hinten
      cache.set(id(name), field);
      return field;
    });
  }
  // Wind auf dem Raster. height 0: 10 m über Grund.
  async function load(key, { run }, time, height, signal) {
    const m = Wind.MODELS[key];
    const ground = async ({ h, dir }) => {
      const at = h === 10 ? "10m" : `${h}m`;
      const [u, v] = await fields(key, run, dir, time, [`wind_u_component_${at}`, `wind_v_component_${at}`], signal);
      return { h, u, v };
    };
    const level = async (p) => {
      const [h, u, v] = await fields(key, run, m.dir, time,
        ["geopotential_height", "wind_u_component", "wind_v_component"].map((name) => `${name}_${p}hPa`), signal);
      return { p, h, u, v };
    };
    const { terrain } = await grid(key);
    if (!height) return { ...(await ground(m.ground[0])), terrain: null };
    const want = Wind.around(m.levels, height);
    const [low, levels] = await Promise.all([Promise.all(m.ground.map(ground)), Promise.all(want.map(level))]);
    for (;;) {
      const wind = Wind.slice(height, terrain, low, levels);
      const under = wind.below && m.levels[m.levels.indexOf(levels[0].p) - 1];
      const over = wind.above && m.levels[m.levels.indexOf(levels[levels.length - 1].p) + 1];
      if (!under && !over) return { ...wind, terrain };
      // Bei hohem oder tiefem Druck liegen die Druckflächen anders als üblich: die nächste dazunehmen.
      if (under) levels.unshift(await level(under));
      if (over) levels.push(await level(over));
    }
  }

  // ---- Zeichnen ----
  const rad = Math.PI / 180;
  function arrow(ctx, x, y, { from, speed }) {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = ctx.lineJoin = "round";
    const line = new Path2D();
    if (speed * 3.6 < 3) line.arc(0, 0, 2, 0, 7); // fast windstill
    else {
      ctx.rotate((from + 180) * rad); // zeigt dorthin, wohin der Wind weht
      line.moveTo(0, 11); line.lineTo(0, -11); line.moveTo(-5, -5); line.lineTo(0, -11); line.lineTo(5, -5);
    }
    ctx.strokeStyle = "#ffffffcc"; ctx.lineWidth = 4.5; ctx.stroke(line);
    ctx.strokeStyle = "#1c2733"; ctx.lineWidth = 1.8; ctx.stroke(line);
    ctx.restore();
  }
  const N = 128; // Farbpunkte je Kachelseite, der Rest wird geglättet
  const small = document.createElement("canvas");
  small.width = small.height = N;
  function paint(tile, coords, shown) {
    const ctx = tile.getContext("2d"), scale = tile.width / 256;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, tile.width, tile.height);
    if (!shown) return;
    const { raster: r, u, v, terrain, height } = shown, world = 2 ** coords.z;
    const lat = (py) => Math.atan(Math.sinh(Math.PI * (1 - (2 * (coords.y + py)) / world))) / rad;
    const lng = (px) => ((coords.x + px) / world) * 360 - 180;
    const sctx = small.getContext("2d", { willReadFrequently: true }), image = sctx.createImageData(N, N), d = image.data;
    for (let y = 0, i = 0; y < N; y++) {
      const la = lat((y + 0.5) / N);
      for (let x = 0; x < N; x++, i += 4) {
        const ln = lng((x + 0.5) / N), su = Wind.sample(r, u, la, ln);
        if (su !== su) continue;
        if (terrain && Wind.sample(r, terrain, la, ln) > height) { // hier ist Berg: schraffiert
          const stripe = (x + y) % 8 < 2;
          d[i] = d[i + 1] = d[i + 2] = stripe ? 60 : 225;
          d[i + 3] = stripe ? 190 : 150;
          continue;
        }
        const c = Math.min(100, Math.round(Math.hypot(su, Wind.sample(r, v, la, ln)) * 3.6)) * 3;
        d[i] = Wind.ramp[c]; d[i + 1] = Wind.ramp[c + 1]; d[i + 2] = Wind.ramp[c + 2]; d[i + 3] = ALPHA;
      }
    }
    sctx.putImageData(image, 0, 0);
    ctx.drawImage(small, 0, 0, tile.width, tile.height);
    ctx.scale(scale, scale);
    for (let y = 32; y < 256; y += 64)
      for (let x = 32; x < 256; x += 64) {
        const wind = at(shown, lat(y / 256), lng(x / 256));
        if (wind && !wind.inside) arrow(ctx, x, y, wind);
      }
  }
  function at({ raster, u, v, terrain, height }, lat, lng) {
    const su = Wind.sample(raster, u, lat, lng);
    if (su !== su) return null;
    return { ...Wind.toWind(su, Wind.sample(raster, v, lat, lng)),
      inside: Boolean(terrain) && Wind.sample(raster, terrain, lat, lng) > height };
  }

  const WindLayer = L.GridLayer.extend({
    options: { zIndex: 2, maxZoom: 19, attribution: 'Wind: <a href="https://open-meteo.com/">Open-Meteo.com</a>, ' +
      'Deutscher Wetterdienst, © ECMWF, bearbeitet (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)' },
    createTile(coords) {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 256 * Math.min(2, Math.ceil(window.devicePixelRatio || 1));
      paint(tile, coords, this.shown);
      return tile;
    },
    show(shown) {
      this.shown = shown;
      for (const { el: tile, coords } of Object.values(this._tiles ?? {})) paint(tile, coords, shown);
    },
    onAdd(map) {
      L.GridLayer.prototype.onAdd.call(this, map);
      // Am Handy ist auf der Karte kein Platz: Die Regler kommen darunter.
      this.dock();
      map.on("mousemove", this.hover, this);
      this.start();
    },
    onRemove(map) {
      this.stop();
      map.off("mousemove", this.hover, this);
      this.undock();
      L.GridLayer.prototype.onRemove.call(this, map);
    },
  });

  root.windLayer = ({ store, when, below, phone }) => {
    const layer = new WindLayer();
    const model = el("select", { ariaLabel: "Wettermodell" },
      ...Object.entries(Wind.MODELS).map(([value, m]) => el("option", { value, textContent: m.title })));
    const close = el("button", { type: "button", textContent: "×", title: "Wind ausblenden", ariaLabel: "Wind ausblenden" });
    const height = el("input", { type: "range", min: 0, max: 5000, step: 100, ariaLabel: "Höhe" });
    const time = el("input", { type: "range", min: 0, max: 0, step: 1, ariaLabel: "Zeit", disabled: true });
    const heightText = el("output"), timeText = el("output"), here = el("p"), status = el("p");
    status.setAttribute("role", "status");
    const last = Wind.COLORS[Wind.COLORS.length - 1][0];
    const legend = el("div", { className: "wind-legend" });
    legend.style.background = `linear-gradient(90deg, ${Wind.COLORS.map(([v, ...c]) => `rgb(${c}) ${(v / last) * 100}%`).join(", ")})`;
    const scale = el("div", { className: "wind-scale" }, ...[0, 20, 40, 60, 80].map((v) => {
      const mark = el("span", { textContent: v });
      mark.style.left = `${v}%`;
      return mark;
    }), el("span", { className: "unit", textContent: "km/h" }));
    const box = el("div", { className: "wind-box" },
      el("div", { className: "wind-head" }, model, close),
      el("label", {}, el("span", { textContent: "Höhe" }), heightText, height),
      el("label", {}, el("span", { textContent: "Zeit" }), timeText, time),
      legend, scale, here, status);
    const corner = new L.Control({ position: "bottomleft" });
    corner.onAdd = () => box;
    layer.dock = () => (phone.matches ? below.append(box) : corner.addTo(layer._map));
    layer.undock = () => { corner.remove(); box.remove(); };
    phone.addEventListener("change", () => { if (layer._map) { layer.undock(); layer.dock(); } });
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);

    if (Object.hasOwn(Wind.MODELS, store.get("wind-modell") ?? "")) model.value = store.get("wind-modell");
    height.value = store.get("wind-hoehe") ?? 2000;
    let times = [], want = null, control = null, timer = 0;

    const labels = () => {
      const h = Number(height.value);
      heightText.textContent = h ? `${h.toLocaleString("de-AT")} m über dem Meer` : "am Boden (10 m)";
      const t = times[time.value];
      timeText.textContent = t ? new Date(t).toLocaleString("de-AT",
        { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    };
    async function update(retry = true) {
      control?.abort();
      const mine = (control = new AbortController()), key = model.value;
      const current = () => control === mine;
      const slow = setTimeout(() => current() && (status.textContent = "Wind wird geladen …"), 150);
      try {
        const info = await latest(key);
        if (!current()) return;
        want ??= when();
        times = info.times.filter((t) => Date.parse(t) > Date.now() - 108e5);
        if (!times.length) throw new Error("Kein Modelllauf gefunden");
        time.max = times.length - 1;
        time.value = Wind.nearest(times, want);
        time.disabled = false;
        labels();
        const h = Number(height.value), t = times[time.value];
        const wind = await load(key, info, t, h, mine.signal);
        if (!current()) return;
        layer.show({ ...wind, raster: Wind.MODELS[key].raster, height: h });
        while (cache.size > MAX_FIELDS) cache.delete(cache.keys().next().value);
        const run = new Date(info.run).toLocaleString("de-AT", { weekday: "short", hour: "2-digit", minute: "2-digit" });
        status.textContent = `Modelllauf ${run}.` + (h ? " Schraffiert: Dort reicht der Berg höher." : "") +
          (Math.abs(Date.parse(t) - want) > 108e5 ? " Für den gewünschten Tag gibt es hier noch keine Werte." : "");
      } catch (e) {
        if (!current()) return;
        if (e.status === 404 && retry) { // der Lauf wurde inzwischen ersetzt
          delete runs[key];
          return update(false);
        }
        layer.show(null); // keine alten Farben zu neuen Reglern
        status.textContent = `Der Wind ist gerade nicht abrufbar (${e.message}).`;
      } finally {
        clearTimeout(slow);
      }
    }
    const soon = () => { labels(); clearTimeout(timer); timer = setTimeout(update, 200); };
    height.oninput = () => { store.set("wind-hoehe", height.value); soon(); };
    time.oninput = () => { want = Date.parse(times[time.value]); soon(); };
    model.onchange = () => { store.set("wind-modell", model.value); layer.show(null); soon(); };
    close.onclick = () => layer.remove();

    layer.start = () => { labels(); update(); };
    layer.stop = () => { clearTimeout(timer); control?.abort(); control = null; here.textContent = ""; };
    layer.hover = ({ latlng }) => {
      const wind = layer.shown && at(layer.shown, latlng.lat, latlng.lng);
      here.textContent = !wind ? "" : wind.inside ? "Hier: im Berg" : `Hier: ${kmh(wind.speed)} aus ${compass(wind.from)}`;
    };
    return layer;
  };
})(this);
