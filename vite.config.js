import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";
import { readFileSync } from "fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

export default defineConfig({
  plugins: [sveltekit()],
  define: {
    // Version injectée au build : l'image Docker ne contient pas package.json.
    __APP_VERSION__: JSON.stringify(pkg.version),
    __filename: "import.meta.url",
    __dirname: "import.meta.dirname",
  },
});
