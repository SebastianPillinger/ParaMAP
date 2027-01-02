# Gleitwinkel-Karte

Landkarte für Gleitschirmflieger. Punkte anklicken, sie werden zu einer Linie verbunden, und die Karte zeigt Länge, Höhenunterschied, nötige Gleitzahl und Gleitwinkel.

## Benutzen

Im Browser: https://sebastianpillinger.github.io/ParaMAP/

Die Startseite erklärt alles kurz, die Karte selbst liegt in `karte.html`. Alte geteilte Links auf die Startseite öffnen weiter direkt die Karte.

Oder das Repository herunterladen und `index.html` im Browser öffnen. Es braucht keine Installation, aber eine Internetverbindung.

Das Bedienfeld hat vier Bereiche: **Strecke** (Ergebnis und Punkte), **Flugdaten** (Schirm, Reserve, Abflug, Wind), **Karte** (Kartenbild und alles, was sich einblenden lässt) und **Sichern & teilen**. Am PC steht es links neben der Karte, am Handy liegt es als Leiste unten und lässt sich hochziehen.

- **Klick** auf die Karte setzt einen Punkt, **Ziehen** verschiebt ihn.
- **Zwischenpunkt:** auf die Linie klicken oder das Plus in der Mitte eines Abschnitts an die gewünschte Stelle ziehen. Die folgenden Punkte bleiben erhalten.
- Die Geländehöhe wird automatisch geladen. Du kannst sie überschreiben, zum Beispiel mit deiner Flughöhe.
- **Streckenplanung:** Für jeden Abschnitt steht da, wie hoch du mindestens abfliegen musst, um über dem nächsten Punkt mit deiner Reserve anzukommen, auch wenn ein Berg dazwischen liegt. Das Höhenprofil zeigt diesen Flugweg grün und deinen Gleitweg ab Start blau.
- **Wind in der Gleitrechnung:** Mit der Abflugzeit holt die Karte von selbst die Windvorhersage entlang der Strecke. Gleitzahl, Abflughöhen und Flugzeit rechnen an jeder Stelle mit dem Wind, der dort in deiner Flughöhe zu der Uhrzeit weht, zu der du vorbeikommst. Möglich ist das für rund eine Woche im Voraus. Du kannst den Wind auch selbst eintragen oder ohne Wind rechnen.
- **Windkarte:** Der Schalter „Windvorhersage“ im Bereich „Karte“ legt die Vorhersage als Farbfläche mit Pfeilen über die Karte. Höhe (am Boden oder 100 bis 5.000 m über dem Meer) und Zeit stellst du mit Reglern ein, das Modell wählst du aus: ICON-D2 (rund 2 km, 2 Tage, stündlich, Mitteleuropa) oder ECMWF IFS (25 km, 6 Tage, alle 3 Stunden, Europa). Schraffiert ist, wo das Gelände im Modell höher liegt als die gewählte Höhe. Nur auf der Webseite, beim ersten Mal werden rund 9 MB geladen.
- **Wertung:** freie Strecke, flaches Dreieck oder FAI-Dreieck mit Punkten nach den Regeln des [World XContest](https://www.xcontest.org/world/en/rules/). Grüne Bereiche zeigen, wo der dritte Wendepunkt ein FAI-Dreieck ergibt.
- **Zylinder:** Wendepunkte mit Radius und kürzestem Weg, wie bei Wettkampfaufgaben.
- **Lufträume:** eine OpenAir-Datei laden, für Österreich gratis bei [Austro Control](https://www.austrocontrol.at/piloten/vor_dem_flug/aim_produkte/luftraumstruktur). Sie erscheinen auf der Karte und im Höhenprofil, mit Warnung, wenn die geplante Strecke hineinführt. Die Datei bleibt im Browser. Flugflächen gelten bei Normaldruck.
- **Start- und Landeplätze** aus OpenStreetMap für den Kartenausschnitt laden.
- **Speichern und teilen:** im Browser, als Link, als CUP, GPX oder XCTSK und als QR-Code für XCTrack. Dieselben Dateien lassen sich öffnen, auch per Ziehen auf die Seite.
- Gleitzahl (Vorgabe 8) und Reserve (Vorgabe 100 m) sind frei wählbar.
- Im Bereich „Karte“ wählst du das Kartenbild und blendest Gipfelnamen sowie Orte und Straßen ein oder aus. Luftbild, Geländerelief, Orte und Straßen gibt es nur für Österreich, Gipfelnamen für die Alpen.
- **Thermik** und **typische Flugwege** lassen sich dort ebenfalls zuschalten und nach Jahres- und Tageszeit filtern (nur auf der Webseite, nicht in der heruntergeladenen Fassung).

## Strecke in 3D abfliegen

Der Knopf „Strecke in 3D abfliegen“ (am Handy „3D“) öffnet die geplante Strecke als Flug in 3D, mit echtem Gelände im Maßstab 1:1, Erdkrümmung und den Namen der Gipfel, die von dort wirklich zu sehen sind. Mit nur einem Punkt startest du dort zum freien Flug.

- **Ziehen** schaut sich um, **Mausrad** zoomt, **Doppelklick** schaut wieder nach vorn, **Leertaste** hält an.
- Oben rechts (oder mit der Taste **L**) wechselst du mitten im Flug zwischen Luftbild und Farbrelief.
- „Selbst fliegen“ löst dich von der Strecke: lenken mit ← und →, ↑ steigt, ↓ sinkt schneller.
- Geflogen wird mit Gleitzahl, Geschwindigkeit und Wind aus der Planung, auch beim Selbstfliegen. Gegen Seitenwind hält der Schirm sichtbar vor. Änderst du die Startzeit, wird die Strecke mit dem Wind dieser Zeit neu gerechnet. Wo die Höhe für den nächsten Abschnitt fehlt, steigst du am Punkt mit dem eingestellten Steigwert (Vorgabe 2 m/s).
- **Sonne:** Licht und Bergschatten passen zu Tag und Uhrzeit des Flugs und wandern beim Fliegen mit. Die Startzeit kommt aus „Vorhersage für“ in der Planung und lässt sich im 3D-Flug ändern. Der Sonnenstand stimmt auf wenige Hundertstel Grad mit dem NREL-Algorithmus überein. Schatten sind bis rund 13 km ums Auge mit 26 m Raster gerechnet, bis rund 50 km mit 104 m.
- Luftbild gibt es für Österreich, sonst Farbrelief. Im Luftbild bleiben dessen eigene Schatten sichtbar.

**Genauigkeit** (720 zufällige Gipfel in und um Österreich, höchster Geländewert im Umkreis von rund 60 m gegen die Höhe in OpenStreetMap):

| Höhendaten | mittlere Abweichung (Median) | 9 von 10 Gipfeln unter |
|---|---|---|
| Österreich, 10-m-Modell | 2 m | 9 m |
| Kacheln an der Grenze | 23 m | 74 m |
| Ausland, EU-DEM | 35 m, meist zu niedrig | 85 m |

## Rechnung

Gleitzahl = horizontale Länge ÷ Höhenunterschied, Gleitwinkel = arctan(Höhenunterschied ÷ Länge). Die nötige Abflughöhe ist der größte Wert aus Geländehöhe + Reserve + Entfernung ÷ Gleitzahl entlang des Abschnitts. Beim Start vom Boden zählt das Gelände erst ab 200 m, und die Reserve wächst über den ersten Kilometer an.

Mit Wind: Der Schirm hält gegen den Seitenwind vor. Geschwindigkeit über Grund = √(Eigengeschwindigkeit² − Seitenwind²) ± Längswind, und die Gleitzahl über Grund ändert sich im selben Verhältnis. Gerechnet wird in Schritten von rund 30 m (auf langen Strecken bis 1/1500 der Länge), jeweils mit dem Wind für Ort, Höhe und Uhrzeit. Weil das Steigen Zeit kostet und der Wind sich mit der Zeit ändert, wird mehrmals gerechnet, bis die Uhrzeiten passen. Beim Kreisen wird der Schirm nicht versetzt.

Vorhersagewind: Modell ICON des Deutschen Wetterdienstes (rund 2 km für zwei Tage, danach gröber) an Stützpunkten alle 4 km oder mehr, höchstens rund 25. In der Höhe wird zwischen 10, 80 und 180 m über dem Modellgelände und den Druckflächen von 950 bis 500 hPa gemittelt, dazu zwischen den Stunden und den Stützpunkten.

Windkarte: Zwischen den Druckflächen des Modells wird nach deren vorhergesagter Höhe gemittelt, in Bodennähe mit den Werten in 10 und 180 m (ECMWF: 10 und 100 m) über dem Modellgelände. Das Modellgelände ist glatter als das echte, enge Täler und einzelne Gipfel fehlen darin, und damit auch ihr Wind.

Auf- und Abwinde sind nicht berücksichtigt. Hindernisse wie Seile und Bäume fehlen. Die Karte dient nur zur Planung.

## Quellen

Die Seite steht in keiner Verbindung zu Naviter oder XCTrack und enthält nichts von ihnen. Sie liest und schreibt nur deren veröffentlichte Dateiformate ([CUP und OpenAir](https://github.com/naviter/seeyou_file_formats), [XCTSK](https://xctrack.org/Competition_Interfaces.html)).

- Windvorhersage: [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0), nur für nicht kommerzielle Nutzung, höchstens 10.000 Abfragen am Tag. Übertragen werden Stützpunkte entlang der Strecke, auf rund 1 km gerundet, und der Flugtag, beim Selbstfliegen auch Orte abseits davon. Mit „Selbst eintragen“ oder „Ohne Wind“ wird nichts abgefragt
- Windkarte: [Open-Meteo](https://registry.opendata.aws/open-meteo/) über das Open-Data-Programm von AWS (CC BY 4.0), Datenbasis: Deutscher Wetterdienst (ICON-D2, CC BY 4.0) und © ECMWF (IFS, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), auf die gewählte Höhe umgerechnet
- Leser für die Wetterdateien: [@openmeteo/file-reader](https://github.com/open-meteo/typescript-omfiles) 0.0.21 (GPL-2.0), liegt mit Lizenz in `vendor/openmeteo/` und läuft getrennt vom Rest der Seite
- Start- und Landeplätze: © OpenStreetMap-Mitwirkende (ODbL), abgefragt über [Overpass API](https://overpass-api.de)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 (MIT), liegt in `vendor/`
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

## Impressum und Datenschutz

Name, Wohnort und Kontakt stehen in `impressum.html` und `datenschutz.html`. Kommt ein neuer externer Dienst dazu oder überträgt die Karte etwas anderes, muss die Tabelle in `datenschutz.html` mitgeändert werden.

## Veröffentlichen

Nach Änderungen an CSS oder JavaScript die Zahl hinter `?v=` in `karte.html`, `index.html`, `impressum.html` und `datenschutz.html` erhöhen. Sonst mischt der Browser bis zu zehn Minuten lang alte und neue Dateien. Farben stehen für alle Seiten in `farben.css`.

## Tests

`node --test`
