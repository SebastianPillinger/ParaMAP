// Gipfelnamen mit Höhe als eigene Kartenebene. Daten: peaks/, erzeugt von tools/build_peaks.py.
(function (root) {
  const loading = new Map();

  // Als <script> statt fetch, damit es auch ohne Webserver (index.html direkt geöffnet) geht.
  function load(name) {
    if (!loading.has(name)) {
      const p = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = `peaks/${name}.js`;
        s.onload = () => resolve(PEAKS[name]);
        s.onerror = () => reject(new Error("Gipfel nicht erreichbar"));
        document.head.append(s);
      });
      p.catch(() => loading.delete(name));
      loading.set(name, p);
    }
    return loading.get(name);
  }

  async function inside(south, west, north, east) {
    const names = [];
    for (let la = Math.floor(south); la <= north; la++)
      for (let ln = Math.floor(west); ln <= east; ln++)
        if (PEAK_CELLS.has(`${la}_${ln}`)) names.push(`${la}_${ln}`);
    const parts = await Promise.all(names.map((n) => load(n).catch(() => [])));
    return parts.flat().filter(([la, ln]) => la >= south && la <= north && ln >= west && ln <= east);
  }

  root.peaksInside = inside;
  root.peaksOverview = () => load("overview").catch(() => []);

  // Name des nächsten Gipfels im Umkreis von `radius` Metern, sonst null.
  root.peakNear = async function (pos, radius) {
    const dLat = radius / 111000, dLng = dLat / Math.cos((pos.lat * Math.PI) / 180);
    const found = await inside(pos.lat - dLat, pos.lng - dLng, pos.lat + dLat, pos.lng + dLng);
    let best = null, min = radius;
    for (const [lat, lng, name] of found) {
      const d = Geo.distance(pos, { lat, lng });
      if (d <= min) { min = d; best = name; }
    }
    return best;
  };

  const PeakLayer = L.LayerGroup.extend({
    onAdd(map) {
      this._run = 0;
      map.on("moveend", this.refresh, this);
      this.refresh();
    },
    onRemove(map) {
      this._run++;
      map.off("moveend", this.refresh, this);
      this.clearLayers();
    },
    async refresh() {
      const run = ++this._run, map = this._map, zoom = map.getZoom();
      const b = map.getBounds();
      let list = [];
      if (zoom >= 11) list = await inside(b.getSouth(), b.getWest(), b.getNorth(), b.getEast());
      else if (zoom >= 8) list = (await load("overview").catch(() => [])).filter(([la, ln]) => b.contains([la, ln]));
      if (run !== this._run) return; // Karte wurde inzwischen bewegt
      this.clearLayers();
      // Höchste zuerst; was sich mit einem schon gesetzten Namen überschneidet, entfällt.
      const boxes = [];
      list.sort((p, q) => (q[3] ?? 0) - (p[3] ?? 0));
      for (const [lat, lng, full, ele] of list) {
        const name = full.length > 26 ? full.split(" - ")[0] : full; // zweisprachige Namen kürzen
        const at = map.latLngToContainerPoint([lat, lng]);
        const w = Math.max(name.length * 3.6, 18) + 5;
        const box = [at.x - w, at.y - 8, at.x + w, at.y + 32];
        if (boxes.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) continue;
        boxes.push(box);
        const el = document.createElement("div");
        const text = document.createElement("b");
        text.textContent = name;
        el.append(text);
        if (ele !== null) el.append(document.createElement("br"), String(ele));
        this.addLayer(L.marker([lat, lng], {
          interactive: false, keyboard: false, zIndexOffset: -10000,
          icon: L.divIcon({ className: "peak", html: el, iconSize: [0, 0] }),
        }));
      }
    },
  });
  root.peakLayer = () => new PeakLayer();
})(this);
