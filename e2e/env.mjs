// Configuration partagée entre le serveur de test et les tests e2e.
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(here, "..");
// Dossier de travail isolé : le serveur y tourne (process.cwd()), on ne touche
// jamais au gallery-data/ du dépôt.
export const WORK_DIR = path.join(ROOT_DIR, "e2e", ".tmp");
export const PHOTOS_DIR = path.join(WORK_DIR, "gallery-data", "photos");
export const THUMBS_DIR = path.join(PHOTOS_DIR, "minias");
export const DB_PATH = path.join(WORK_DIR, "gallery-data", "data", "photos.db");

export const PORT = Number(process.env.E2E_PORT || 4173);
export const BASE_URL = `http://localhost:${PORT}`;

export const PASSWORD = "e2e-password";
export const SESSION_SECRET = "e2e-session-secret-with-at-least-32-chars";
export const CUSTOM_SCRIPT = '<meta name="e2e-custom-script" content="loaded">';
