import tailwind from "bun-plugin-tailwind";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const outdir = fileURLToPath(new URL("../dist/", import.meta.url));
rmSync(outdir, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [fileURLToPath(new URL("../index.html", import.meta.url))],
  outdir,
  target: "browser",
  minify: true,
  plugins: [tailwind],
});

if (!result.success) {
  for (const message of result.logs) console.error(message);
  process.exit(1);
}

console.log("Static frontend written to Zenith/frontend/dist/.");
