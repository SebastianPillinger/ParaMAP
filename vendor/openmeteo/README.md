# Leser für das Dateiformat von Open-Meteo

Aus den npm-Paketen `@openmeteo/file-reader` 0.0.21 und `@openmeteo/file-format-wasm` 0.0.21, Lizenz GPL-2.0-only (siehe `LICENSE`).

- `file-reader.js` ist `dist/esm/index.browser.js`. Geändert am 2027-01-02: Der Import von `@openmeteo/file-format-wasm` zeigt auf die Datei daneben, der Verweis auf die Source Map fehlt.
- `om_file_format.web.js` und `om_file_format.web.wasm` sind unverändert.
- Quelltext: https://github.com/open-meteo/typescript-omfiles und https://github.com/open-meteo/om-file-format
- `worker.js` ist eigener Code für diese Seite und steht ebenfalls unter GPL-2.0-only. Er läuft getrennt von der Seite und tauscht mit ihr nur Zahlenreihen aus.
