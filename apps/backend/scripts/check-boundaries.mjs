import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
const root = fileURLToPath(new URL("../src/", import.meta.url));
async function inspect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await inspect(file);
      continue;
    }
    if (!entry.name.endsWith(".ts")) continue;
    const source = await readFile(file, "utf8");
    const from = relative(root, file).split(sep);
    function check(specifier) {
      if (!specifier.startsWith(".")) return;
      const target = relative(root, resolve(dirname(file), specifier)).split(
        sep,
      );
      if (specifier.endsWith(".js") && !specifier.includes("node_modules")) {
        // The new runtime must not silently depend on excluded legacy JavaScript.
        if (
          !existsSync(resolve(dirname(file), specifier.replace(/\.js$/, ".ts")))
        )
          throw new Error(`Legacy/missing import in ${file}: ${specifier}`);
      }
      if (from[0] === "modules" && target[0] === "api")
        throw new Error(`Domain imports API: ${file}`);
      if (
        target[0] === "modules" &&
        !(from[0] === "modules" && from[1] === target[1]) &&
        (target.length !== 3 || target[2] !== "index.js")
      )
        throw new Error(`Use module public index: ${file}`);
      if (
        from[0] === "api" &&
        target[0] === "api" &&
        /^v\d+$/.test(from[1]) &&
        /^v\d+$/.test(target[1]) &&
        from[1] !== target[1]
      )
        throw new Error(`API versions must be independent: ${file}`);
    }
    // Conservative static check for literal ESM imports/re-exports, including import types.
    for (const match of source.matchAll(
      /(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g,
    ))
      check(match[1]);
  }
}
await inspect(root);
console.log("TypeScript import boundaries passed");
