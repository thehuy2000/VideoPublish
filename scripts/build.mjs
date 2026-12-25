import { build } from "esbuild";
import { cp, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
const common = { bundle: true, logLevel: "warning" };
const node = { ...common, platform: "node", format: "cjs", target: "node24", external: ["electron"] };
await Promise.all([
  build({ ...node, entryPoints: ["src/app/main.ts"], outfile: "dist/main.cjs" }),
  build({ ...node, entryPoints: ["src/app/preload.ts"], outfile: "dist/preload.cjs" }),
  build({
    ...common,
    entryPoints: { ui: "src/ui/index.tsx" },
    outdir: "dist",
    target: "chrome140",
    jsx: "automatic",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  }),
  cp("src/ui/index.html", "dist/index.html"),
  cp("assets/icon.png", "dist/icon.png"),
]);
