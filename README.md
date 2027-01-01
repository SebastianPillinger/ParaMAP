# Gleitwinkel-Karte

Landkarte für Gleitschirmflieger. Punkte anklicken, sie werden zu einer Linie verbunden, und die Karte zeigt Länge, Höhenunterschied, nötige Gleitzahl und Gleitwinkel.

## Benutzen

Im Browser: https://sebastianpillinger.github.io/ParaMAP/

Oder das Repository herunterladen und `index.html` im Browser öffnen. Es braucht keine Installation, aber eine Internetverbindung.

- **Klick** auf die Karte setzt einen Punkt, **Ziehen** verschiebt ihn.
- **Zwischenpunkt:** auf die Linie klicken oder das Plus in der Mitte eines Abschnitts an die gewünschte Stelle ziehen. Die folgenden Punkte bleiben erhalten.
- Die Geländehöhe wird automatisch geladen. Du kannst sie überschreiben, zum Beispiel mit deiner Flughöhe.
- **Streckenplanung:** Für jeden Abschnitt steht da, wie hoch du mindestens abfliegen musst, um über dem nächsten Punkt mit deiner Reserve anzukommen, auch wenn ein Berg dazwischen liegt. Das Höhenprofil zeigt diesen Flugweg grün und deinen Gleitweg ab Start blau.
- Gleitzahl (Vorgabe 8) und Reserve (Vorgabe 100 m) sind frei wählbar.
- Rechts oben schaltest du die Darstellung um und blendest Gipfelnamen sowie Orte und Straßen ein oder aus. Luftbild, Geländerelief, Orte und Straßen gibt es nur für Österreich, Gipfelnamen für die Alpen.
- **Thermik** und **typische Flugwege** lassen sich dort ebenfalls zuschalten und nach Jahres- und Tageszeit filtern (nur auf der Webseite, nicht in der heruntergeladenen Fassung).

## Strecke in 3D abfliegen

Der grüne Knopf öffnet die geplante Strecke als Flug in 3D, mit echtem Gelände im Maßstab 1:1, Erdkrümmung und den Namen der Gipfel, die von dort wirklich zu sehen sind. Mit nur einem Punkt startest du dort zum freien Flug.

- **Ziehen** schaut sich um, **Mausrad** zoomt, **Doppelklick** schaut wieder nach vorn, **Leertaste** hält an.
- „Selbst fliegen“ löst dich von der Strecke: lenken mit ← und →, ↑ steigt, ↓ sinkt schneller.
- Geflogen wird mit 38 km/h und deiner Gleitzahl. Wo die Höhe für den nächsten Abschnitt fehlt, steigst du am Punkt mit angenommenen 2 m/s.
- Luftbild gibt es für Österreich, sonst Farbrelief.

**Genauigkeit** (720 zufällige Gipfel in und um Österreich, höchster Geländewert im Umkreis von rund 60 m gegen die Höhe in OpenStreetMap):

| Höhendaten | mittlere Abweichung (Median) | 9 von 10 Gipfeln unter |
|---|---|---|
| Österreich, 10-m-Modell | 2 m | 9 m |
| Kacheln an der Grenze | 23 m | 74 m |
| Ausland, EU-DEM | 35 m, meist zu niedrig | 85 m |

## Rechnung

Gleitzahl = horizontale Länge ÷ Höhenunterschied, Gleitwinkel = arctan(Höhenunterschied ÷ Länge). Die nötige Abflughöhe ist der größte Wert aus Geländehöhe + Reserve + Entfernung ÷ Gleitzahl entlang des Abschnitts. Beim Start vom Boden zählt das Gelände erst ab 200 m, und die Reserve wächst über den ersten Kilometer an.

Wind, Auf- und Abwinde sind nicht berücksichtigt. Hindernisse wie Seile und Bäume fehlen. Die Karte dient nur zur Planung.

## Quellen

- Karte: [OpenTopoMap](https://opentopomap.org) (CC-BY-SA), Daten © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende, SRTM
- Straßenkarte: © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende
- Outdoor-Karte: [CyclOSM](https://www.cyclosm.org), Daten © OpenStreetMap-Mitwirkende
- Gipfel: © OpenStreetMap-Mitwirkende über [Overture Maps](https://overturemaps.org), Ausgabe 2026-12-16 ([ODbL](https://opendatacommons.org/licenses/odbl/)), erzeugt mit `tools/build_peaks.py`
- Thermik und Flugwege: [thermal.kk7.ch](https://thermal.kk7.ch) ([CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)), nur für nicht kommerzielle Nutzung
- Farbrelief: aus den Höhendaten im Browser berechnet
- Luftbild, Geländerelief, Orte und Straßen: Datenquelle [basemap.at](https://basemap.at) (CC BY 4.0)
- Höhen: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles) ([Quellenangaben](https://github.com/tilezen/joerd/blob/master/docs/attribution.md))
- [three.js](https://threejs.org) 0.188 (MIT), liegt in `vendor/`, erzeugt mit `tools/build_three.sh`
- [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause), liegt in `vendor/`

## Tests

`node --test`
