import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

/**
 * Zoom's own web screen for the class inside the app (its Meeting SDK, src/components/ClassCall.tsx), served by this app and never from
 * another site. Copied out of node_modules into public/zoom-room/sdk/ (not committed), English only, and downloaded only when a call opens.
 */
function zoomRoomFiles(): Plugin {
  return {
    name: "wcf-zoom-room-files",
    buildStart() {
      const from = join(import.meta.dirname, "node_modules/@zoom/meetingsdk"), out = join(import.meta.dirname, "public/zoom-room/sdk"), mark = join(out, "version.txt");
      const version = (JSON.parse(readFileSync(join(from, "package.json"), "utf8")) as { version: string }).version;
      if (existsSync(mark) && readFileSync(mark, "utf8") === version) return;
      rmSync(out, { recursive: true, force: true });
      cpSync(join(from, "dist/ui"), join(out, "ui"), { recursive: true });
      cpSync(join(from, "dist/lib"), join(out, "lib"), { recursive: true, filter: (f) => !/[\\/]lang[\\/](?!en-US)/.test(f) });
      copyFileSync(join(from, `dist/zoom-meeting-${version}.min.js`), join(out, "zoom-meeting.min.js"));
      writeFileSync(mark, version);
    },
  };
}

/**
 * For the accessibility check only (SAMPLE_CLOCK=1, never a deploy). A built Worker has no clock until its first request, so sample
 * data that works out its dates as it loads would land in 1970. This gives it the time of the build until the real clock runs.
 */
function sampleClock(): Plugin {
  const id = "virtual:sample-clock";
  return {
    name: "wcf-sample-clock",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load: (source) => (source === `\0${id}` ? `
      const Real = Date, built = ${Date.now()};
      globalThis.Date = class extends Real {
        constructor(...a) { if (a.length) super(...a); else super(Real.now() || built); }
        static now() { return Real.now() || built; }
      };` : undefined),
    transform: (code, file) => (file.endsWith("/worker/index.ts") ? { code: `import "${id}";\n${code}`, map: null } : undefined),
  };
}

// The cloudflare() plugin reads wrangler.jsonc: it runs the Worker (worker/index.ts)
// inside the Vite dev server and serves the SPA, with D1 simulated locally
// (Miniflare). `vite dev` / `vite build` / `vite preview` need NO Cloudflare token.
export default defineConfig({
  plugins: [receiptReaderFiles(), zoomRoomFiles(), ...(process.env.SAMPLE_CLOCK === "1" ? [sampleClock()] : []), react(), cloudflare()],
});
