import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../src/", import.meta.url));
const failures = [];

for (const file of globSync("**/*.{ts,js,mjs,cjs}", { cwd: root })) {
  if (!file.endsWith(".ts")) {
    failures.push(`${file}: JavaScript belongs in the build directory`);
    continue;
  }
  const [layer, scope] = file.split(sep);
  const source = readFileSync(join(root, file), "utf8");
  for (const { fileName: specifier } of ts.preProcessFile(source, true, true).importedFiles) {
    const fail = reason => failures.push(`${file}: ${reason} (${specifier})`);
    if (/^postgres(?:\/|$)/.test(specifier) && !(layer === "infrastructure" && scope === "database")) {
      fail("Only database infrastructure may import Postgres.js");
    }
    if (layer === "modules" && /^express(?:\/|$)/.test(specifier)) {
      fail("Keep HTTP translation outside domain modules");
    }
    if (!specifier.startsWith(".")) continue;
    const path = normalize(join(dirname(file), specifier));
    const [target, name, entry, ...rest] = path.split(sep);
    if (target === "infrastructure" && name === "database") {
      if (layer === "api" || layer === "app.ts" || layer === "core") {
        fail("Inject capabilities instead of importing database infrastructure");
      }
      if (layer !== "infrastructure" && (entry !== "index.js" || rest.length)) {
        fail("Use the database public boundary");
      }
    }
    if (target === ".." || !path.endsWith(".js") || !existsSync(join(root, path.slice(0, -3) + ".ts"))) {
      fail("Use a NodeNext .js specifier backed by TypeScript under src");
    }
    if (target === "modules" && !(layer === "modules" && scope === name)
        && (entry !== "index.js" || rest.length)) {
      fail("Import the feature's public index");
    }
    if (target === "api" && (layer === "modules" || layer === "core" || layer === "infrastructure")) {
      fail("Only HTTP adapters and application wiring may depend on the API");
    }
    if (layer === "api" && target === "api" && scope !== name) {
      fail("Keep API versions independent");
    }
  }
}

if (failures.length) throw new Error(failures.join("\n"));
console.log("TypeScript module boundaries passed");
