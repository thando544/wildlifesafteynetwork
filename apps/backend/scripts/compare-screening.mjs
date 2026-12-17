import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const [mode, path] = process.argv.slice(2);
const baseline = process.memoryUsage.rss();
const start = performance.now();
const data = readFileSync(path);
const count = data.length / 32;
const at = i => data.subarray(i * 32, (i + 1) * 32);
function binary(key) {
  let lo = 0, hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const order = data.compare(key, 0, 32, mid * 32, mid * 32 + 32);
    if (!order) return true;
    if (order < 0) lo = mid + 1;
    else hi = mid;
  }
  return false;
}
let lookup = binary;
if (mode === "set") {
  const set = new Set();
  for (let i = 0; i < count; i++) set.add(at(i).toString("hex"));
  lookup = key => set.has(key.toString("hex"));
} else if (mode === "sqlite") {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE entries (k BLOB PRIMARY KEY) WITHOUT ROWID; BEGIN");
  const insert = db.prepare("INSERT INTO entries VALUES (?)");
  for (let i = 0; i < count; i++) insert.run(at(i));
  db.exec("COMMIT");
  const query = db.prepare("SELECT 1 FROM entries WHERE k=?");
  lookup = key => !!query.get(key);
} else if (mode !== "packed") throw Error("Unknown index");

const loadMs = performance.now() - start;
const rssDelta = process.memoryUsage.rss() - baseline;
const miss = randomBytes(32);
const times = [];
for (let i = 0; i < 22000; i++) {
  const key = i % 2 ? miss : at((i * 7919) % count);
  const t = performance.now();
  const found = lookup(key);
  const us = (performance.now() - t) * 1000;
  if (found !== (i % 2 === 0)) throw Error("Incorrect membership");
  if (i >= 2000) times.push(us);
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({ mode, count, loadMs, rssDelta, us: [.5, .95, .99].map(p => times[p * times.length - 1]) }));
