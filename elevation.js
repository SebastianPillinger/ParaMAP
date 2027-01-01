// Geländehöhen aus den freien "Terrain Tiles" (AWS Open Data).
const ELEVATION_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";

(function (root) {
  const Z = 14; // ca. 6,5 m pro Pixel in den Alpen
  const VOID = -500; // tiefer liegt in den Alpen nichts: Datenlücke
  const cache = new Map();

  function tile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    if (!cache.has(key)) {
      const p = new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          const c = document.createElement("canvas");
          c.width = c.height = 256;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0);
          resolve(ctx.getImageData(0, 0, 256, 256).data);
        };
        img.onerror = () => reject(new Error("Höhendaten nicht erreichbar"));
        img.src = `${ELEVATION_TILES}/${key}.png`;
      });
      p.catch(() => cache.delete(key)); // später erneut versuchen
      cache.set(key, p);
    }
    return cache.get(key);
  }

  async function at(px, py, z = Z) {
    const n = 2 ** z;
    const data = await tile(z, ((Math.floor(px / 256) % n) + n) % n, Math.floor(py / 256));
    const i = 4 * ((((py % 256) + 256) % 256) * 256 + (((px % 256) + 256) % 256));
    const h = Geo.decode(data[i], data[i + 1], data[i + 2]);
    // In Lücken (es gibt sie an der Grenze Österreichs) gilt die nächstgröbere Kachel.
    if (h > VOID) return h;
    if (z <= 8) throw new Error("Keine Höhendaten");
    return at(Math.floor(px / 2), Math.floor(py / 2), z - 1);
  }

  // Höhe in Metern, zwischen den vier nächsten Rasterpunkten gemittelt.
  root.elevation = async function (lat, lng) {
    const p = Geo.pixel(lat, lng, Z);
    const x = p.x - 0.5, y = p.y - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const [a, b, c, d] = await Promise.all([
      at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1),
    ]);
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
})(this);
