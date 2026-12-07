import { describe, it, expect, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

/** Copie le dossier de migrations en ne gardant que les migrations antérieures à `tag` */
function copyMigrationsBefore(tag: string, target: string) {
  fs.cpSync(MIGRATIONS_DIR, target, { recursive: true });
  const journalPath = path.join(target, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
  const index = journal.entries.findIndex((e: { tag: string }) => e.tag === tag);
  expect(index).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, index);
  fs.writeFileSync(journalPath, JSON.stringify(journal));
}

describe("Migration 0002 : description et licence", () => {
  let tmpDir: string | null = null;

  afterEach(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = null;
  });

  it("passe les photos existantes en CC-BY-NC-SA sans description", () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-migration-"));
    const oldMigrations = path.join(tmpDir, "drizzle-old");
    copyMigrationsBefore("0002_photo_description_license", oldMigrations);

    const sqlite = new Database(path.join(tmpDir, "photos.db"));
    const db = drizzle(sqlite);

    try {
      // Base dans l'état d'avant la mise à jour, avec des photos existantes
      migrate(db, { migrationsFolder: oldMigrations });
      const insert = sqlite.prepare(
        "INSERT INTO photos (filename, width, height, lexoRank) VALUES (?, 800, 600, ?)",
      );
      insert.run("ancienne-1.jpg", "a");
      insert.run("ancienne-2.jpg", "b");

      // Mise à jour : application des nouvelles migrations
      migrate(db, { migrationsFolder: MIGRATIONS_DIR });

      const rows = sqlite
        .prepare("SELECT filename, description, author, license FROM photos ORDER BY lexoRank")
        .all();
      expect(rows).toEqual([
        { filename: "ancienne-1.jpg", description: null, author: null, license: "CC-BY-NC-SA-4.0" },
        { filename: "ancienne-2.jpg", description: null, author: null, license: "CC-BY-NC-SA-4.0" },
      ]);
    } finally {
      sqlite.close();
    }
  });
});
