"""Erzeugt peaks/*.js: benannte Gipfel der Alpen aus OpenStreetMap (über Overture Maps, AWS Open Data).

Aufruf:  pip install pyarrow requests
         python tools/build_peaks.py 2026-12-16.0
Die aktuelle Ausgabe steht auf https://docs.overturemaps.org.
"""
import io
import json
import math
import pathlib
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import pyarrow.parquet as pq
import requests

BUCKET = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/"
WEST, EAST, SOUTH, NORTH = 5, 17.2, 43.5, 48.5
OUT = pathlib.Path(__file__).resolve().parent.parent / "peaks"
http = requests.Session()
http.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=16, max_retries=3))


class Remote(io.RawIOBase):
    """Liest nur die benötigten Teile einer Datei per HTTP-Range."""

    def __init__(self, key, size):
        self.url, self.size, self.pos = BUCKET + key, size, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = (0, self.pos, self.size)[whence] + offset
        return self.pos

    def read(self, n=-1):
        if n < 0:
            n = self.size - self.pos
        if n == 0:
            return b""
        r = http.get(self.url, headers={"Range": f"bytes={self.pos}-{self.pos + n - 1}"})
        r.raise_for_status()
        self.pos += len(r.content)
        return r.content


def groups(file):
    meta = pq.ParquetFile(Remote(*file)).metadata
    col = {meta.schema.column(i).path: i for i in range(meta.num_columns)}
    for g in range(meta.num_row_groups):
        s = lambda p: meta.row_group(g).column(col[p]).statistics
        if (s("bbox.xmin").min <= EAST and s("bbox.xmax").max >= WEST
                and s("bbox.ymin").min <= NORTH and s("bbox.ymax").max >= SOUTH):
            yield file, g


def peaks(job):
    file, g = job
    table = pq.ParquetFile(Remote(*file), pre_buffer=True).read_row_group(
        g, columns=["class", "names.primary", "elevation", "bbox.xmin", "bbox.ymin"])
    return [
        [round(r["bbox"]["ymin"], 5), round(r["bbox"]["xmin"], 5), r["names"]["primary"], r["elevation"]]
        for r in table.to_pylist()
        if r["class"] in ("peak", "volcano") and r["names"] and r["names"]["primary"]
        and WEST <= r["bbox"]["xmin"] < EAST and SOUTH <= r["bbox"]["ymin"] < NORTH
    ]


def write(name, rows):
    data = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    (OUT / f"{name}.js").write_text(f'PEAKS["{name}"]={data};\n', encoding="utf-8")


def main(release):
    prefix = f"release/{release}/theme=base/type=land/"
    listing = http.get(BUCKET, params={"list-type": "2", "prefix": prefix}).text
    files = [(k, int(n)) for k, n in re.findall(r"<Key>([^<]+)</Key>.*?<Size>(\d+)", listing)]
    with ThreadPoolExecutor(8) as pool:
        jobs = [j for js in pool.map(lambda f: list(groups(f)), files) for j in js]
        rows = [r for rs in pool.map(peaks, jobs) for r in rs]
    rows.sort(key=lambda r: -(r[3] or 0))  # höchste zuerst, sie bekommen zuerst Platz

    OUT.mkdir(exist_ok=True)
    cells, overview = {}, {}
    for r in rows:
        cells.setdefault(f"{math.floor(r[0])}_{math.floor(r[1])}", []).append(r)
        overview.setdefault((math.floor(r[0] / 0.1), math.floor(r[1] / 0.15)), r)
    for name, part in cells.items():
        write(name, part)
    write("overview", list(overview.values()))  # höchster Gipfel je Rasterfeld für kleine Zoomstufen
    (OUT / "index.js").write_text(
        f"const PEAKS = {{}};\nconst PEAK_CELLS = new Set({json.dumps(sorted(cells))});\n", encoding="utf-8")
    print(len(rows), "Gipfel in", len(cells), "Dateien")


if __name__ == "__main__":
    main(sys.argv[1])
