const test = require("node:test");
const assert = require("node:assert");
const Sites = require("../sites.js");
test("Start- und Landeplätze aus OpenStreetMap", () => {
  const list = Sites.parse({ elements: [
    { type: "node", id: 1, lat: 47, lon: 13, tags: { "free_flying:site": "takeoff", "free_flying:site_orientation": "S;SW", name: "Alt" } },
    { type: "way", id: 2, center: { lat: 47.1, lon: 13.1 }, tags: { "free_flying:landing": "yes", "free_flying:official": "no", direction: "N" } },
    { type: "node", id: 3, lat: 47, lon: 13, tags: { "free_flying:takeoff": "yes", "free_flying:paragliding": "no" } },
    { type: "node", id: 4, lat: 47, lon: 13, tags: { "free_flying:site": "towing" } },
    { type: "node", id: 5, lat: 47, lon: 13, tags: { "free_flying:takeoff": "no" } },
  ] });
  assert.deepEqual(list.map((s) => [s.id, s.takeoff, s.landing, s.direction]), [["node1", true, false, "S;SW"], ["way2", false, true, null]]);
  assert.match(list[1].note, /nicht offiziell/);
});
test("Abfrage nennt den Ausschnitt in der Reihenfolge Süd, West, Nord, Ost", () => {
  assert.match(Sites.query([47, 13, 47.5, 13.25]), /\(47\.000,13\.000,47\.500,13\.250\)/);
});
