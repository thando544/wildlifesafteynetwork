
import { readFile, stat, writeFile } from "node:fs/promises";
import { screeningManifest } from "../dist/modules/identity/signed-screening.js";

try {
  const [input, output, source, keyId, revision, publication] = process.argv.slice(2);
  if (!/^[1-9]\d*$/.test(revision) || !/^[1-9]\d*$/.test(publication)
      || (await stat(input)).size > 32_000_000) throw Error();
  const rows = await readFile(input);
  const header = screeningManifest({
    source, keyId, revision: Number(revision), publishedAtMs: Number(publication),
  }, rows);
  for (let i = 32; i < rows.length; i += 32) {
    if (rows.compare(rows, i, i + 32, i - 32, i) >= 0) throw Error();
  }
  await writeFile(output, header, { mode: 0o600, flag: "wx" });
} catch {
  console.error("Invalid screening input, metadata or destination");
  process.exitCode = 1;
}
