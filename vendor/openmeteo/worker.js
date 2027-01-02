// SPDX-License-Identifier: GPL-2.0-only
// Liest einzelne Felder aus den Wetterdateien von Open-Meteo. Eigener Worker, weil die Bibliothek unter GPL steht.
// Anfrage: { id, file, fields: [{ name, ranges }], keep }, Abbruch: { abort: id }.
// Antwort: { id, data: [Float32Array] } oder { id, error, status }.
import { OmFileReader, OmDataType } from "./file-reader.js";

const TAIL = 65536; // am Dateiende steht das Inhaltsverzeichnis
const running = new Map();

// Lädt nur die gebrauchten Teile der Datei.
class Remote {
  constructor(url, signal) { this.url = url; this.signal = signal; }
  async fetch(range) {
    const answer = await fetch(this.url, { headers: { Range: range }, signal: this.signal });
    if (answer.status !== 206) throw Object.assign(new Error("Datei nicht erreichbar"), { status: answer.status });
    return { bytes: new Uint8Array(await answer.arrayBuffer()), range: answer.headers.get("content-range") };
  }
  open() {
    return (this.end ??= this.fetch(`bytes=-${TAIL}`).then(({ bytes, range }) => {
      const size = Number(range.split("/")[1]);
      return { size, from: size - bytes.length, bytes };
    }));
  }
  async count() { return (await this.open()).size; }
  async getBytes(offset, size) {
    const end = await this.open();
    if (offset >= end.from) return end.bytes.slice(offset - end.from, offset - end.from + size);
    return (await this.fetch(`bytes=${offset}-${offset + size - 1}`)).bytes;
  }
  async close() {}
}

// Gitter und Modellgelände ändern sich nicht: ganz laden und im Browser behalten.
class Kept {
  constructor(url, signal) { this.url = url; this.signal = signal; }
  open() { return (this.all ??= this.load()); }
  async load() {
    const cache = await globalThis.caches?.open("paramap-wind").catch(() => null);
    const old = await cache?.match(this.url);
    if (old) return new Uint8Array(await old.arrayBuffer());
    const answer = await fetch(this.url, { signal: this.signal });
    if (!answer.ok) throw Object.assign(new Error("Datei nicht erreichbar"), { status: answer.status });
    await cache?.put(this.url, answer.clone()).catch(() => {});
    return new Uint8Array(await answer.arrayBuffer());
  }
  async count() { return (await this.open()).length; }
  async getBytes(offset, size) { return (await this.open()).slice(offset, offset + size); }
  async close() {}
}

async function read({ file, fields, keep }, signal) {
  const root = await OmFileReader.create(new (keep ? Kept : Remote)(file, signal));
  try {
    return await Promise.all(fields.map(async ({ name, ranges }) => {
      const field = name ? await root.getChildByName(name) : root;
      if (!field) throw new Error(`${name} fehlt`);
      const data = await field.read({
        type: OmDataType.FloatArray, ioSizeMax: 4194304n, ioSizeMerge: 262144n, signal,
        ranges: ranges ?? field.getDimensions().map((end) => ({ start: 0, end })),
      });
      if (field !== root) field.dispose();
      return data;
    }));
  } finally {
    root.dispose();
  }
}

onmessage = async ({ data: job }) => {
  if (job.abort !== undefined) return running.get(job.abort)?.abort();
  const control = new AbortController();
  running.set(job.id, control);
  try {
    const data = await read(job, control.signal);
    postMessage({ id: job.id, data }, data.map((d) => d.buffer));
  } catch (e) {
    postMessage({ id: job.id, error: String(e.message ?? e), status: e.status });
  } finally {
    running.delete(job.id);
  }
};
