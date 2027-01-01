# Gleitwinkel-Karte

Landkarte für Gleitschirmflieger. Punkte anklicken, sie werden zu einer Linie verbunden, und die Karte zeigt Länge, Höhenunterschied, nötige Gleitzahl und Gleitwinkel.

## Benutzen

Im Browser: https://sebastianpillinger.github.io/ParaMAP/

Oder das Repository herunterladen und `index.html` im Browser öffnen. Es braucht keine Installation, aber eine Internetverbindung.

- **Klick** auf die Karte setzt einen Punkt, **Ziehen** verschiebt ihn.
- Die Geländehöhe wird automatisch geladen. Du kannst sie überschreiben, zum Beispiel mit deiner Flughöhe.
- Das Höhenprofil vergleicht den Gleitweg deines Schirms mit dem Gelände und warnt, wenn ein Hang im Weg ist.
- Rechts oben schaltest du die Darstellung um: topografisch, Straßenkarte, Luftbild oder Geländerelief (die letzten zwei nur für Österreich).
- Die Gleitzahl deines Schirms lässt sich einstellen (Vorgabe 8).

## Rechnung

Gleitzahl = horizontale Länge ÷ Höhenunterschied, Gleitwinkel = arctan(Höhenunterschied ÷ Länge). Wind, Auf- und Abwinde sind nicht berücksichtigt. Hindernisse wie Seile und Bäume fehlen. Die Karte dient nur zur Planung.

## Quellen

- Karte: [OpenTopoMap](https://opentopomap.org) (CC-BY-SA), Daten © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende, SRTM
- Straßenkarte: © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende
- Luftbild, Geländerelief und Beschriftung: Datenquelle [basemap.at](https://basemap.at) (CC BY 4.0)
- Höhen: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles) ([Quellenangaben](https://github.com/tilezen/joerd/blob/master/docs/attribution.md))
- [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause), liegt in `vendor/`

## Tests

`node --test`
