// Farbrelief, im Browser aus den freien Höhenkacheln berechnet: Farbe nach Höhe, Schatten nach Neigung.
(function (root) {
  const STEPS = [
    [-50, 120, 170, 190], [0, 96, 150, 104], [500, 138, 180, 112], [1000, 190, 205, 130], [1500, 224, 205, 138],
    [2000, 205, 163, 112], [2500, 170, 132, 112], [3000, 190, 182, 184], [3600, 250, 250, 255],
  ];
  const ramp = new Uint8Array(4600 * 3); // Farbe je Höhenmeter
  for (let h = 0, k = 1; h < 4600; h++) {
    while (k < STEPS.length - 1 && h > STEPS[k][0]) k++;
    const a = STEPS[k - 1], b = STEPS[k];
    const t = Math.min(1, (h - a[0]) / (b[0] - a[0]));
    for (let c = 0; c < 3; c++) ramp[h * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
  }

  function paint(ctx, img, z, lat) {
    ctx.drawImage(img, 0, 0, 256, 256);
    const d = ctx.getImageData(0, 0, 256, 256).data;
    const h = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) h[i] = Geo.decode(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    shade(ctx, h, z, lat);
  }

  // Malt das Relief zu 256 x 256 Höhen. flat: nur die Farben, das Licht kommt dann aus flight3d.js.
  function shade(ctx, h, z, lat, flat) {
    const px = ctx.createImageData(256, 256), d = px.data;
    const metres = (40075017 * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** z);
    const exaggerate = z >= 13 ? 1.2 : 1.2 + (13 - z) * 0.35; // kleine Maßstäbe wirken sonst flach
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        const x0 = Math.max(0, x - 1), x1 = Math.min(255, x + 1);
        const y0 = Math.max(0, y - 1), y1 = Math.min(255, y + 1);
        const gx = ((h[y * 256 + x1] - h[y * 256 + x0]) / ((x1 - x0) * metres)) * exaggerate;
        const gy = ((h[y1 * 256 + x] - h[y0 * 256 + x]) / ((y1 - y0) * metres)) * exaggerate;
        // Licht aus Nordwest, 45° hoch
        const light = (0.5 * gx + 0.5 * gy + 0.7071) / Math.sqrt(1 + gx * gx + gy * gy);
        const bright = flat ? 1 : 0.35 + 0.92 * Math.max(0, light);
        const i = y * 256 + x, c = Math.max(0, Math.min(4599, Math.round(h[i]))) * 3;
        for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.min(255, ramp[c + k] * bright);
        d[i * 4 + 3] = 255;
      }
    ctx.putImageData(px, 0, 0);
  }

  const Relief = L.GridLayer.extend({
    createTile(coords, done) {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 256;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const n = Math.PI * (1 - (2 * (coords.y + 0.5)) / 2 ** coords.z);
        paint(tile.getContext("2d", { willReadFrequently: true }), img, coords.z,
          (Math.atan(Math.sinh(n)) * 180) / Math.PI);
        done(null, tile);
      };
      img.onerror = () => done(new Error("Höhendaten nicht erreichbar"), tile);
      img.src = `${ELEVATION_TILES}/${coords.z}/${coords.x}/${coords.y}.png`;
      return tile;
    },
  });
  root.reliefShade = shade;
  root.reliefLayer = (options) => new Relief(options);
})(this);
