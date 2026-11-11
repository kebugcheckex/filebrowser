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

const plugins = [
  react(),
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
