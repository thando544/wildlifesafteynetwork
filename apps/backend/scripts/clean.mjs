import { rmSync } from "node:fs";

// Never resolve the build directory from the caller's working directory.
rmSync(new URL("../dist/", import.meta.url), { recursive: true, force: true });
