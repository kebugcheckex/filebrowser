import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { compression } from "vite-plugin-compression2";

// Vite empties dist/ on every build, including the committed dist/.gitkeep
// that keeps `//go:embed dist/*` valid on a clean tree. Put it back.
const keepGitkeep = (): Plugin => {
  let outDir = "";
  return {
    name: "filebrowser:keep-gitkeep",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      fs.writeFileSync(path.join(outDir, ".gitkeep"), "");
    },
  };
};

// pdf.js reads its CMaps, its Symbol and ZapfDingbats fonts, its JPEG 2000
// and JBIG2 decoders, and its annotation icons from base URLs, which it joins
// with fixed names. So they are copied as they are, in the package's layout,
// into a folder named after the version, where src/viewers/pdf/pdfjs.ts points
// pdf.js. The dev server serves them from node_modules instead.
//
// The decoders are the JavaScript builds: the worker runs under the CSP of
// the static files, which allows no WebAssembly. That also leaves out the
// CMYK profile, which only the WebAssembly colour management reads. The
// compression plugin below gives the decoders their .js.gz twins.
const pdfjsAssets = (): Plugin => {
  const root = path.resolve(import.meta.dirname, "node_modules/pdfjs-dist");
  const pick = (dir: string, test: (name: string) => boolean) =>
    fs
      .readdirSync(path.join(root, dir))
      .filter(test)
      .map((name) => `${dir}/${name}`);
  return {
    name: "filebrowser:pdfjs-assets",
    apply: "build",
    generateBundle() {
      const { version } = JSON.parse(
        fs.readFileSync(path.join(root, "package.json"), "utf8")
      ) as { version: string };
      const files = [
        ...pick(
          "cmaps",
          (name) => name.endsWith(".bcmap") || name === "LICENSE"
        ),
        ...pick("standard_fonts", (name) =>
          ["FoxitSymbol.pfb", "FoxitDingbats.pfb", "LICENSE_FOXIT"].includes(
            name
          )
        ),
        ...pick("wasm", (name) =>
          /^(\w+_nowasm_fallback\.js|LICENSE_(PDFJS_)?(OPENJPEG|JBIG2))$/.test(
            name
          )
        ),
        ...pick("web/images", (name) => /^annotation-.*\.svg$/.test(name)),
      ];
      for (const file of files) {
        this.emitFile({
          type: "asset",
          fileName: `assets/pdfjs-${version}/${file}`,
          source: fs.readFileSync(path.join(root, file)),
        });
      }
    },
  };
};

const plugins = [
  react(),
  pdfjsAssets(),
  // The Go static handler serves .js only through its .js.gz twin, so every
  // script needs one, even when gzip does not make it smaller.
  compression({
    include: /\.js$/,
    algorithms: ["gzip"],
    deleteOriginalAssets: false,
    skipIfLargerOrEqual: false,
  }),
  keepGitkeep(),
];

const resolve = {
  alias: { "@": path.resolve(import.meta.dirname, "src") },
};

// https://vite.dev/config/
export default defineConfig(({ command }) => {
  if (command === "serve") {
    // host:port of the Go backend that /api is proxied to.
    const backend = process.env.FB_BACKEND ?? "127.0.0.1:8080";
    return {
      plugins,
      resolve,
      server: {
        // The translation catalogs are imported from ../frontend/src/i18n,
        // outside this package, so dev has to be allowed to serve the repo.
        fs: { allow: [path.resolve(import.meta.dirname, "..")] },
        proxy: {
          "/api/command": {
            target: `ws://${backend}`,
            ws: true,
          },
          "/api": `http://${backend}`,
        },
      },
    };
  }

  // command === "build"
  return {
    plugins,
    resolve,
    base: "",
    // pdf.js's worker is an ES module.
    worker: { format: "es" },
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(import.meta.dirname, "./public/index.html"),
        },
      },
    },
    experimental: {
      renderBuiltUrl(filename, { hostType }) {
        if (hostType === "js") {
          return { runtime: `window.__prependStaticUrl("${filename}")` };
        } else if (hostType === "html") {
          return `[{[ .StaticURL ]}]/${filename}`;
        } else {
          return { relative: true };
        }
      },
    },
  };
});
