// Démarre le build de production (server.js) dans un dossier isolé, comme
// le fait entrypoint.sh dans l'image Docker. Prérequis : `npm run build`.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { pathToFileURL } from "url";
import {
  CUSTOM_SCRIPT,
  DB_PATH,
  PASSWORD,
  PORT,
  ROOT_DIR,
  SESSION_SECRET,
  THUMBS_DIR,
  WORK_DIR,
} from "./env.mjs";

if (!fs.existsSync(path.join(ROOT_DIR, "build", "handler.js"))) {
  console.error("Build introuvable : lancez `npm run build` avant les tests e2e.");
  process.exit(1);
}

fs.rmSync(WORK_DIR, { recursive: true, force: true });
fs.mkdirSync(THUMBS_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
// Le footer affiche la version lue depuis le package.json du dossier courant.
fs.copyFileSync(
  path.join(ROOT_DIR, "package.json"),
  path.join(WORK_DIR, "package.json"),
);

Object.assign(process.env, {
  DB_PATH,
  PORT: String(PORT),
  PASSWORD,
  SESSION_SECRET,
  CUSTOM_SCRIPT,
  BODY_SIZE_LIMIT: "52428800",
  NODE_ENV: "production",
});

// Même script de migration que dans l'image Docker.
execFileSync(process.execPath, [path.join(ROOT_DIR, "migrate.js")], {
  stdio: "inherit",
  env: process.env,
});

process.chdir(WORK_DIR);
await import(pathToFileURL(path.join(ROOT_DIR, "server.js")).href);
