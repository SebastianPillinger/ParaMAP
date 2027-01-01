// Reine Rechenfunktionen, ohne Karte und Browser (siehe test/geo.test.js).
(function (root) {
  const R = 6371008.8; // mittlerer Erdradius in Metern
  const rad = (g) => (g * Math.PI) / 180;

  // Horizontale Entfernung zweier Punkte {lat, lng} in Metern (Haversine).
  function distance(a, b) {
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Nötiger Gleitwinkel für eine Strecke. ratio ist null, wenn es nicht abwärts geht.
  function glide(dist, fromHeight, toHeight) {
    const drop = fromHeight - toHeight;
    return {
      dist,
      drop,
      angle: dist > 0 ? (Math.atan2(drop, dist) * 180) / Math.PI : null,
      ratio: dist > 0 && drop > 0 ? dist / drop : null,
    };
  }

  // Zwischenpunkte entlang der Linie, höchstens alle `step` Meter und höchstens `max` Abschnitte.
  function samples(a, b, step, max) {
    const d = distance(a, b);
    const n = Math.max(1, Math.min(max, Math.ceil(d / step)));
    return Array.from({ length: n + 1 }, (_, i) => ({
      lat: a.lat + ((b.lat - a.lat) * i) / n,
      lng: a.lng + ((b.lng - a.lng) * i) / n,
      d: (d * i) / n,
    }));
  }

  // Lage eines Punkts im Höhenkachel-Raster: globale Pixelkoordinaten (Web Mercator, 256 px).
  function pixel(lat, lng, z) {
    const size = 256 * 2 ** z;
    const s = Math.sin(rad(lat));
    return {
      x: ((lng + 180) / 360) * size,
      y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size,
    };
  }

  // Terrarium-Kodierung: Höhe in Metern aus RGB.
  const decode = (r, g, b) => r * 256 + g + b / 256 - 32768;

  const api = { distance, glide, samples, pixel, decode };
  if (typeof module !== "undefined") module.exports = api;
  else root.Geo = api;
})(this);
