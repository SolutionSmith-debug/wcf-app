import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

const require = createRequire(import.meta.url);

/**
 * The receipt reader (Tesseract, open-source text recognition) runs in the handler's browser and is served
 * by this app, never from another site. Its files are copied out of node_modules into public/ocr/ (not
 * committed), and the browser downloads them only when someone adds a receipt.
 */
function receiptReaderFiles(): Plugin {
  const pkg = (name: string) => dirname(require.resolve(`${name}/package.json`));
  const files: [string, string][] = [
    [join(pkg("tesseract.js"), "dist/worker.min.js"), "worker.min.js"],
    ...["tesseract-core-relaxedsimd-lstm", "tesseract-core-simd-lstm", "tesseract-core-lstm"].map((n): [string, string] => [join(pkg("tesseract.js-core"), `${n}.wasm.js`), `${n}.wasm.js`]),
    [join(pkg("@tesseract.js-data/eng"), "4.0.0_best_int/eng.traineddata.gz"), "eng.traineddata.gz"],
  ];
  return {
    name: "wcf-receipt-reader-files",
    buildStart() {
      const out = join(import.meta.dirname, "public/ocr");
      mkdirSync(out, { recursive: true });
      for (const [from, to] of files) copyFileSync(from, join(out, to));
    },
  };
}

// The cloudflare() plugin reads wrangler.jsonc: it runs the Worker (worker/index.ts)
// inside the Vite dev server and serves the SPA, with D1 simulated locally
// (Miniflare). `vite dev` / `vite build` / `vite preview` need NO Cloudflare token.
export default defineConfig({
  plugins: [receiptReaderFiles(), react(), cloudflare()],
});
