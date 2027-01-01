// Start- und Landeplätze aus OpenStreetMap: Abfrage bauen und Antwort lesen (siehe test/sites.test.js).
// Schlüssel: wiki.openstreetmap.org/wiki/Tag:sport=free_flying, auch die älteren.
(function (root) {
  const yes = (v) => v !== undefined && v !== "no";

  function query([s, w, n, e]) {
    const box = [s, w, n, e].map((v) => v.toFixed(3)).join(",");
    return `[out:json][timeout:30];(${["site", "takeoff", "landing"].map((k) => `nwr["free_flying:${k}"](${box});`).join("")});out tags center;`;
  }

  // Liefert [{ id, lat, lng, takeoff, landing, name, direction, note }].
  function parse(answer) {
    return (answer.elements || []).flatMap((el) => {
      const t = el.tags || {}, at = el.center || el, old = (t["free_flying:site"] || "").split(";").map((s) => s.trim());
      const takeoff = old.includes("takeoff") || yes(t["free_flying:takeoff"]);
      const landing = old.includes("landing") || yes(t["free_flying:landing"]);
      if (!(takeoff || landing) || t["free_flying:paragliding"] === "no" || !Number.isFinite(at.lat) || !Number.isFinite(at.lon)) return [];
      const notes = [];
      if (t["free_flying:official"] === "no") notes.push("laut OpenStreetMap nicht offiziell zugelassen");
      if (t["free_flying:paragliding"] === "discouraged") notes.push("nur mit Einschränkungen, vorher erkundigen");
      if (t["free_flying:unsafe"] === "yes" || old.includes("unsafe")) notes.push("als gefährlich eingetragen");
      if (["no", "private"].includes(t.access)) notes.push("Zutritt nicht öffentlich");
      return [{
        id: `${el.type}${el.id}`, lat: at.lat, lng: at.lon, takeoff, landing, name: t.name || null,
        direction: takeoff ? t["direction:ideal"] || t.direction || t["free_flying:site_orientation"] || null : null,
        note: notes.join(", ") || null,
      }];
    });
  }

  const api = { query, parse };
  if (typeof module !== "undefined") module.exports = api;
  else root.Sites = api;
})(this);
