import { test as base, expect, type APIRequestContext, type Page } from "@playwright/test";
import Database from "better-sqlite3";
import { parse as parseDevalue } from "devalue";
import fs from "fs";
import path from "path";
import sharp from "sharp";
import { BASE_URL, DB_PATH, PASSWORD, PHOTOS_DIR, THUMBS_DIR } from "./env.mjs";

// ---------- Accès direct à l'état du serveur (base + fichiers) ----------

function withDb<T>(fn: (db: Database.Database) => T): T {
  const db = new Database(DB_PATH);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

/** Vide la base et le dossier photos entre chaque test. */
export function resetState() {
  withDb((db) => {
    db.exec("DELETE FROM photo_tags; DELETE FROM photos; DELETE FROM tags;");
  });
  fs.rmSync(PHOTOS_DIR, { recursive: true, force: true });
  fs.mkdirSync(THUMBS_DIR, { recursive: true });
}

export type DbPhoto = {
  filename: string;
  width: number;
  height: number;
  lexoRank: string;
  description: string | null;
  author: string | null;
  license: string;
};

export function dbPhotos(): DbPhoto[] {
  return withDb((db) =>
    db.prepare("SELECT * FROM photos ORDER BY lexoRank").all() as DbPhoto[],
  );
}

export function dbTags(): { id: number; name: string }[] {
  return withDb((db) => db.prepare("SELECT * FROM tags ORDER BY name").all() as any);
}

export function dbTagId(name: string): number {
  const tag = dbTags().find((t) => t.name === name);
  if (!tag) throw new Error(`Tag ${name} absent de la base`);
  return tag.id;
}

export function dbPhotoTags(filename: string): string[] {
  return withDb((db) =>
    (
      db
        .prepare(
          `SELECT t.name FROM photo_tags pt JOIN tags t ON t.id = pt.tag_id
           WHERE pt.photo_filename = ? ORDER BY t.name`,
        )
        .all(filename) as { name: string }[]
    ).map((r) => r.name),
  );
}

/** Insère une photo en base sans fichier sur disque. */
export function dbInsertPhoto(filename: string, lexoRank: string) {
  withDb((db) =>
    db
      .prepare("INSERT INTO photos (filename, width, height, lexoRank) VALUES (?, 800, 600, ?)")
      .run(filename, lexoRank),
  );
}

export const photoPath = (filename: string) => path.join(PHOTOS_DIR, filename);
export const thumbPath = (filename: string) =>
  path.join(THUMBS_DIR, filename.replace(/(\.[^.]*)$/, "-minia$1"));

// ---------- Génération d'images ----------

const COLORS = ["#e64553", "#40a02b", "#1e66f5", "#df8e1d", "#8839ef", "#179299"];
let colorIndex = 0;

export async function makeJpeg(
  width = 1200,
  height = 800,
  options: { orientation?: number } = {},
): Promise<Buffer> {
  let image = sharp({
    create: { width, height, channels: 3, background: COLORS[colorIndex++ % COLORS.length] },
  }).jpeg({ quality: 80 });
  if (options.orientation) {
    image = image.withMetadata({ orientation: options.orientation });
  }
  return image.toBuffer();
}

// ---------- Appels HTTP (form actions SvelteKit) ----------

/** Connecte le contexte (cookies partagés avec la page). */
export async function login(request: APIRequestContext) {
  const res = await request.post("/login", { data: { password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
}

/** Appelle une form action de /admin comme le fait src/lib/api/admin.ts. */
export async function adminAction(
  request: APIRequestContext,
  action: string,
  fields: Record<string, string | string[]> = {},
  options: { origin?: string } = {},
) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const v of Array.isArray(value) ? value : [value]) form.append(key, v);
  }
  const res = await request.post(`/admin?/${action}`, {
    multipart: form,
    headers: {
      accept: "application/json",
      "x-sveltekit-action": "true",
      origin: options.origin ?? BASE_URL,
    },
    maxRedirects: 0,
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  // SvelteKit sérialise les données des actions avec devalue.
  const data = typeof body?.data === "string" ? parseDevalue(body.data) : undefined;
  return { status: res.status(), body, data, res };
}

export async function uploadPhoto(
  request: APIRequestContext,
  name: string,
  buffer?: Buffer,
) {
  const form = new FormData();
  form.append(
    "photo",
    new File([new Uint8Array(buffer ?? (await makeJpeg()))], name, { type: "image/jpeg" }),
  );
  const res = await request.post("/admin?/uploadPhoto", {
    multipart: form,
    headers: { accept: "application/json", "x-sveltekit-action": "true", origin: BASE_URL },
  });
  const body = await res.json();
  expect(body.type, `upload de ${name}`).toBe("success");
}

/** Prépare un jeu de données via l'API de l'application. */
export async function seed(
  request: APIRequestContext,
  data: {
    photos?: (string | { name: string; width: number; height: number })[];
    tags?: string[];
    photoTags?: Record<string, string[]>;
    hidden?: string[];
  },
) {
  await login(request);
  for (const p of data.photos ?? []) {
    const { name, width, height } = typeof p === "string" ? { name: p, width: 1200, height: 800 } : p;
    await uploadPhoto(request, name, await makeJpeg(width, height));
  }
  for (const tag of data.tags ?? []) {
    const { body } = await adminAction(request, "createTag", { name: tag });
    expect(body.type, `création du tag ${tag}`).toBe("success");
  }
  for (const [filename, tags] of Object.entries(data.photoTags ?? {})) {
    for (const tag of tags) {
      const { body } = await adminAction(request, "addTagToPhoto", {
        filename,
        tagId: String(dbTagId(tag)),
      });
      expect(body.type).toBe("success");
    }
  }
  if (data.hidden?.length) {
    const { body } = await adminAction(request, "setPhotosHiddenBulk", {
      filenames: data.hidden,
      hidden: "true",
    });
    expect(body.type).toBe("success");
  }
}

// ---------- Sélecteurs ----------

/** Noms de fichiers affichés par la galerie publique, dans l'ordre. */
export async function publicGalleryFilenames(page: Page): Promise<string[]> {
  await page.locator("#gallery").waitFor({ state: "attached" });
  // La mise en page est calculée côté client après hydratation.
  await page.waitForLoadState("networkidle");
  const hrefs = await page
    .locator("#gallery a.item")
    .evaluateAll((els) => els.map((el) => el.getAttribute("href") ?? ""));
  return hrefs.map((h) => h.split("/").pop()!);
}

/** Noms de fichiers affichés dans la grille d'administration, dans l'ordre. */
export async function adminGridFilenames(page: Page): Promise<string[]> {
  return page
    .locator(".gallery-grid .photo-item")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-filename") ?? ""));
}

export function adminPhoto(page: Page, filename: string) {
  return page.locator(`.gallery-grid .photo-item[data-filename="${filename}"]`);
}

/** Appui long sur une photo de la grille admin (active le mode sélection). */
export async function longPress(page: Page, filename: string) {
  await adminPhoto(page, filename).scrollIntoViewIfNeeded();
  const box = await adminPhoto(page, filename).locator(".photo-button").boundingBox();
  if (!box) throw new Error(`Photo ${filename} non visible`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

// ---------- Fixture ----------

export const test = base.extend<{ resetDb: void }>({
  resetDb: [
    async ({}, use) => {
      resetState();
      await use();
    },
    { auto: true },
  ],
});

export { expect };
