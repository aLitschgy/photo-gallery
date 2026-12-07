import fs from "fs";
import sharp from "sharp";
import {
  adminAction,
  adminGridFilenames,
  adminPhoto,
  dbPhotos,
  dbPhotoTags,
  dbTagId,
  dbTags,
  expect,
  login,
  longPress,
  makeJpeg,
  photoPath,
  publicGalleryFilenames,
  seed,
  test,
  thumbPath,
  uploadPhoto,
} from "./fixtures";
import path from "path";
import { BASE_URL, WORK_DIR } from "./env.mjs";
import type { Page } from "@playwright/test";

async function openAdmin(page: Page) {
  await login(page.request);
  // Les composants chargent les tags au montage : c'est notre signal d'hydratation.
  const hydrated = page.waitForResponse((r) => r.url().includes("?/getTags"));
  await page.goto("/admin");
  await hydrated;
  await expect(page.getByRole("heading", { name: "Administration de la Galerie" })).toBeVisible();
}

test.describe("Upload de photos", () => {
  test("envoie plusieurs photos depuis l'interface", async ({ page }) => {
    await openAdmin(page);
    const input = page.locator("input#photo");
    await input.setInputFiles([
      { name: "vacances.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(1200, 800) },
      { name: "plage.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(800, 1200) },
    ]);
    await expect(page.locator(".file-label")).toContainText("2 images sélectionnées");

    await page.getByRole("button", { name: "Envoyer" }).click();
    await expect(page.locator(".success-message")).toHaveText("2 photos uploadées avec succès !");
    await expect(page.locator(".file-label")).toContainText("Choisir des images");

    // La grille se met à jour sans rechargement.
    await expect.poll(() => adminGridFilenames(page)).toEqual(["vacances.jpg", "plage.jpg"]);

    // Base, fichiers originaux et miniatures.
    expect(dbPhotos().map((p) => [p.filename, p.width, p.height])).toEqual([
      ["vacances.jpg", 1200, 800],
      ["plage.jpg", 800, 1200],
    ]);
    for (const name of ["vacances.jpg", "plage.jpg"]) {
      expect(fs.existsSync(photoPath(name))).toBe(true);
      expect(fs.existsSync(thumbPath(name))).toBe(true);
    }
    // Aucun fichier temporaire ne traîne dans uploads/.
    expect(fs.readdirSync(path.join(WORK_DIR, "uploads"))).toEqual([]);

    // Visible sur la galerie publique.
    await page.goto("/");
    expect(await publicGalleryFilenames(page)).toEqual(["vacances.jpg", "plage.jpg"]);
  });

  test("génère une miniature de 1000 px de haut en conservant le ratio", async ({ page }) => {
    await seed(page.request, { photos: [{ name: "hd.jpg", width: 3000, height: 2000 }] });
    const meta = await sharp(thumbPath("hd.jpg")).metadata();
    expect(meta.height).toBe(1000);
    expect(meta.width).toBe(1500);
    // L'original est conservé tel quel.
    expect((await sharp(photoPath("hd.jpg")).metadata()).width).toBe(3000);
  });

  test("tient compte de l'orientation EXIF (photo prise en portrait)", async ({ page }) => {
    await login(page.request);
    // Pixels stockés en paysage 1200x800 mais orientation EXIF 6 (rotation 90°).
    await uploadPhoto(page.request, "rotee.jpg", await makeJpeg(1200, 800, { orientation: 6 }));

    const photo = dbPhotos().find((p) => p.filename === "rotee.jpg")!;
    expect([photo.width, photo.height]).toEqual([800, 1200]);
    const thumb = await sharp(thumbPath("rotee.jpg")).metadata();
    expect(thumb.height).toBe(1000);
    expect(thumb.width).toBeLessThan(thumb.height!);
  });

  test("renomme une photo si le nom existe déjà", async ({ page }) => {
    await seed(page.request, { photos: ["doublon.jpg", "doublon.jpg", "doublon.jpg"] });
    expect(dbPhotos().map((p) => p.filename)).toEqual([
      "doublon.jpg",
      "doublon-1.jpg",
      "doublon-2.jpg",
    ]);
    expect(fs.existsSync(thumbPath("doublon-2.jpg"))).toBe(true);
  });

  test("accepte un fichier de plusieurs Mo", async ({ page }) => {
    await login(page.request);
    // Image bruitée peu compressible : plusieurs Mo, au-delà de la limite par défaut (512 Ko).
    const big = await sharp({
      create: { width: 2500, height: 2500, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 60 } },
    })
      .jpeg({ quality: 100 })
      .toBuffer();
    expect(big.length).toBeGreaterThan(2 * 1024 * 1024);

    await openAdmin(page);
    await page.locator("input#photo").setInputFiles({ name: "lourde.jpg", mimeType: "image/jpeg", buffer: big });
    await page.getByRole("button", { name: "Envoyer" }).click();
    await expect(page.locator(".success-message")).toHaveText("1 photo uploadée avec succès !");
    expect(dbPhotos().map((p) => p.filename)).toEqual(["lourde.jpg"]);
  });

  test("affiche une erreur si le fichier n'est pas une image valide", async ({ page }) => {
    await openAdmin(page);
    await page.locator("input#photo").setInputFiles({
      name: "faux.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("ceci n'est pas une image"),
    });
    await page.getByRole("button", { name: "Envoyer" }).click();
    await expect(page.locator(".error-message")).toHaveText("Erreur lors de l'upload de toutes les photos");
    expect(dbPhotos()).toEqual([]);
  });

  test("ne laisse aucun fichier sur le disque après un upload raté", async ({ page }) => {
    await login(page.request);
    const form = new FormData();
    form.append("photo", new File([new TextEncoder().encode("pas une image")], "ratee.jpg", { type: "image/jpeg" }));
    const res = await page.request.post("/admin?/uploadPhoto", {
      multipart: form,
      headers: { "x-sveltekit-action": "true", origin: BASE_URL },
    });
    expect((await res.json()).type).toBe("failure");

    expect(fs.existsSync(photoPath("ratee.jpg"))).toBe(false);
    expect(fs.existsSync(thumbPath("ratee.jpg"))).toBe(false);
    expect(fs.readdirSync(path.join(WORK_DIR, "uploads"))).toEqual([]);

    // Le nom n'est pas « réservé » : un nouvel envoi valide garde son nom d'origine.
    await uploadPhoto(page.request, "ratee.jpg");
    expect(dbPhotos().map((p) => p.filename)).toEqual(["ratee.jpg"]);
  });

  test("signale un upload partiellement réussi", async ({ page }) => {
    await openAdmin(page);
    await page.locator("input#photo").setInputFiles([
      { name: "bonne.jpg", mimeType: "image/jpeg", buffer: await makeJpeg() },
      { name: "mauvaise.jpg", mimeType: "image/jpeg", buffer: Buffer.from("pas une image") },
    ]);
    await page.getByRole("button", { name: "Envoyer" }).click();
    await expect(page.locator(".success-message")).toHaveText("1 photo uploadée avec succès !");
    await expect(page.locator(".error-message")).toHaveText("1 photo n'a pas pu être uploadée");
    await expect.poll(() => adminGridFilenames(page)).toEqual(["bonne.jpg"]);
  });

  test("refuse un envoi sans fichier", async ({ page }) => {
    await login(page.request);
    const { body } = await adminAction(page.request, "uploadPhoto");
    expect(body.type).toBe("failure");
    expect(body.status).toBe(400);
  });
});

test.describe("Gestion des tags", () => {
  test("crée un tag normalisé en minuscules", async ({ page }) => {
    await openAdmin(page);
    const section = page.locator(".tags-manager-section");
    await expect(section.locator(".empty")).toHaveText("Aucun tag disponible");

    await section.getByLabel("Nom du tag").fill("  Coucher   De Soleil ");
    await section.getByRole("button", { name: "Créer" }).click();

    await expect(section.locator(".message.success")).toHaveText("Tag créé avec succès");
    await expect(section.locator(".tag-chip")).toHaveText(["coucher de soleil"]);
    await expect(section.getByLabel("Nom du tag")).toHaveValue("");
    expect(dbTags().map((t) => t.name)).toEqual(["coucher de soleil"]);
  });

  test("le bouton Créer est désactivé tant que le nom est vide", async ({ page }) => {
    await openAdmin(page);
    const section = page.locator(".tags-manager-section");
    await expect(section.getByRole("button", { name: "Créer" })).toBeDisabled();
    await section.getByLabel("Nom du tag").fill("   ");
    await expect(section.getByRole("button", { name: "Créer" })).toBeDisabled();
  });

  test("refuse les doublons, y compris avec une casse différente", async ({ page }) => {
    await seed(page.request, { tags: ["voyage"] });
    await openAdmin(page);
    const section = page.locator(".tags-manager-section");

    await section.getByLabel("Nom du tag").fill("VOYAGE");
    await section.getByRole("button", { name: "Créer" }).click();
    await expect(section.locator(".message.error")).toHaveText("Ce tag existe déjà");
    expect(dbTags()).toHaveLength(1);
  });

  test("refuse les caractères spéciaux", async ({ page }) => {
    await openAdmin(page);
    const section = page.locator(".tags-manager-section");
    for (const name of ["été-2024", "a+b", "_secret", "<script>"]) {
      await section.getByLabel("Nom du tag").fill(name);
      await section.getByRole("button", { name: "Créer" }).click();
      await expect(section.locator(".message.error")).toContainText("caractères spéciaux");
    }
    expect(dbTags()).toEqual([]);

    // Les lettres accentuées et les chiffres sont autorisés.
    await section.getByLabel("Nom du tag").fill("Été 2024");
    await section.getByRole("button", { name: "Créer" }).click();
    await expect(section.locator(".tag-chip")).toHaveText(["été 2024"]);
  });

  test("supprime un tag inutilisé", async ({ page }) => {
    await seed(page.request, { tags: ["ancien", "garde"] });
    await openAdmin(page);
    const section = page.locator(".tags-manager-section");

    await section.getByRole("button", { name: "Supprimer le tag ancien", exact: true }).click();
    await expect(section.locator(".message.success")).toHaveText("Tag supprimé avec succès");
    await expect(section.locator(".tag-chip")).toHaveText(["garde"]);
    expect(dbTags().map((t) => t.name)).toEqual(["garde"]);
  });

  test("refuse de supprimer un tag utilisé par des photos", async ({ page }) => {
    await seed(page.request, { photos: ["p.jpg"], tags: ["utilise"], photoTags: { "p.jpg": ["utilise"] } });
    await openAdmin(page);
    const section = page.locator(".tags-manager-section");

    await section.getByRole("button", { name: "Supprimer le tag utilise", exact: true }).click();
    await expect(section.locator(".message.error")).toHaveText(
      "Impossible de supprimer le tag: 1 photo(s) l'utilisent encore",
    );
    expect(dbTags().map((t) => t.name)).toEqual(["utilise"]);
  });

  test("le tag système _hidden n'apparaît pas dans l'interface", async ({ page }) => {
    await seed(page.request, { photos: ["p.jpg"], tags: ["normal"], hidden: ["p.jpg"] });
    expect(dbTags().map((t) => t.name)).toContain("_hidden");
    await openAdmin(page);
    await expect(page.locator(".tags-manager-section .tag-chip")).toHaveText(["normal"]);
  });

  test("filtre la grille en sélectionnant des tags (OU)", async ({ page }) => {
    await seed(page.request, {
      photos: ["chat.jpg", "chien.jpg", "les-deux.jpg", "aucun.jpg"],
      tags: ["chat", "chien"],
      photoTags: { "chat.jpg": ["chat"], "chien.jpg": ["chien"], "les-deux.jpg": ["chat", "chien"] },
    });
    await openAdmin(page);
    const section = page.locator(".tags-manager-section");
    const chip = (name: string) => section.locator(".tag-chip", { hasText: name });

    await chip("chat").click();
    await expect(chip("chat")).toHaveClass(/selected/);
    await expect.poll(() => adminGridFilenames(page)).toEqual(["chat.jpg", "les-deux.jpg"]);

    await chip("chien").click();
    await expect.poll(() => adminGridFilenames(page)).toEqual(["chat.jpg", "chien.jpg", "les-deux.jpg"]);

    // Sur un tag sélectionné, la croix désélectionne au lieu de supprimer.
    await section.getByRole("button", { name: "Supprimer le tag chat", exact: true }).click();
    await expect(chip("chat")).not.toHaveClass(/selected/);
    expect(dbTags().map((t) => t.name)).toContain("chat");
    await expect.poll(() => adminGridFilenames(page)).toEqual(["chien.jpg", "les-deux.jpg"]);

    // Au clavier.
    await chip("chien").focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => adminGridFilenames(page)).toHaveLength(4);
  });
});

test.describe("Panneau d'une photo", () => {
  test.beforeEach(async ({ page }) => {
    await seed(page.request, {
      photos: ["sujet.jpg", "autre.jpg"],
      tags: ["nature", "ville"],
    });
    await openAdmin(page);
    await adminPhoto(page, "sujet.jpg").locator(".photo-button").click();
    await expect(page.locator(".side-panel")).toBeVisible();
  });

  test("affiche la photo et l'état initial", async ({ page }) => {
    const panel = page.locator(".side-panel");
    await expect(panel.locator(".photo-preview img")).toHaveAttribute("src", "/photos/minias/sujet-minia.jpg");
    await expect(panel.locator(".no-tags").first()).toHaveText("Aucun tag pour cette photo");
    await expect(panel.locator("#hidden-toggle")).toHaveAttribute("aria-checked", "false");
    await expect(panel.locator(".available-tags .tag-chip")).toHaveText(["nature", "ville"]);
  });

  test("ajoute puis retire un tag", async ({ page }) => {
    const panel = page.locator(".side-panel");
    await panel.locator(".tag-chip-button", { hasText: "nature" }).click();

    await expect(panel.locator(".photo-tags .tag-chip")).toHaveText(["nature"]);
    await expect(panel.locator(".available-tags .tag-chip")).toHaveText(["ville"]);
    expect(dbPhotoTags("sujet.jpg")).toEqual(["nature"]);

    await panel.locator(".tag-chip-button", { hasText: "ville" }).click();
    await expect(panel.locator(".available-tags .no-tags")).toHaveText("Tous les tags sont déjà appliqués");

    await panel.locator(".photo-tags").getByRole("button", { name: "Supprimer le tag nature", exact: true }).click();
    await expect(panel.locator(".photo-tags .tag-chip")).toHaveText(["ville"]);
    expect(dbPhotoTags("sujet.jpg")).toEqual(["ville"]);
    // Le tag lui-même n'est pas supprimé.
    expect(dbTags().map((t) => t.name)).toEqual(["nature", "ville"]);
  });

  test("crée un nouveau tag depuis le panneau", async ({ page }) => {
    const panel = page.locator(".side-panel");
    await panel.getByPlaceholder("Nom du tag").fill("Portrait");
    await panel.getByRole("button", { name: "Créer" }).click();

    await expect(panel.locator(".available-tags .tag-chip")).toHaveText(["nature", "portrait", "ville"]);
    await expect(panel.getByPlaceholder("Nom du tag")).toHaveValue("");

    await panel.getByPlaceholder("Nom du tag").fill("nature");
    await panel.getByRole("button", { name: "Créer" }).click();
    await expect(panel.locator(".tag-error")).toHaveText("Ce tag existe déjà");
  });

  test("masque et réaffiche la photo de la page d'accueil", async ({ page }) => {
    const toggle = page.locator(".side-panel #hidden-toggle");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(adminPhoto(page, "sujet.jpg").locator(".hidden-overlay")).toBeVisible();
    expect(dbPhotoTags("sujet.jpg")).toEqual(["_hidden"]);
    // Le tag système n'apparaît pas dans la liste des tags de la photo.
    await expect(page.locator(".side-panel .photo-tags .tag-chip")).toHaveCount(0);

    const visitor = await page.context().browser()!.newPage();
    await visitor.goto(page.url().replace("/admin", "/"));
    expect(await publicGalleryFilenames(visitor)).toEqual(["autre.jpg"]);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(adminPhoto(page, "sujet.jpg").locator(".hidden-overlay")).toHaveCount(0);
    await visitor.reload();
    expect(await publicGalleryFilenames(visitor)).toEqual(["sujet.jpg", "autre.jpg"]);
    await visitor.close();
  });

  test("l'état masqué est conservé à la réouverture du panneau", async ({ page }) => {
    await page.locator(".side-panel #hidden-toggle").click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".side-panel")).toHaveCount(0);

    await openAdmin(page);
    await adminPhoto(page, "sujet.jpg").locator(".photo-button").click();
    await expect(page.locator(".side-panel #hidden-toggle")).toHaveAttribute("aria-checked", "true");
  });

  test("une photo est par défaut sans description et en CC BY-NC-SA", async ({ page }) => {
    const panel = page.locator(".side-panel");
    await expect(panel.locator("#photo-description")).toHaveValue("");
    await expect(panel.locator("#photo-author")).toHaveValue("");
    await expect(panel.locator("#photo-license")).toHaveValue("CC-BY-NC-SA-4.0");
    await expect(panel.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
    expect(dbPhotos().map((p) => [p.description, p.license])).toEqual([
      [null, "CC-BY-NC-SA-4.0"],
      [null, "CC-BY-NC-SA-4.0"],
    ]);
  });

  test("enregistre une description et une licence", async ({ page }) => {
    const panel = page.locator(".side-panel");
    await panel.locator("#photo-description").fill("Lever de soleil\nsur le lac");
    await panel.locator("#photo-author").fill("Jeanne Dupont");
    await panel.locator("#photo-license").selectOption("CC-BY-SA-4.0");
    await panel.getByRole("button", { name: "Enregistrer" }).click();

    await expect(panel.locator(".details-saved")).toHaveText("Enregistré");
    await expect(panel.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
    const sujet = dbPhotos().find((p) => p.filename === "sujet.jpg")!;
    expect(sujet.description).toBe("Lever de soleil\nsur le lac");
    expect(sujet.author).toBe("Jeanne Dupont");
    expect(sujet.license).toBe("CC-BY-SA-4.0");

    // Les valeurs sont rechargées à la réouverture du panneau.
    await openAdmin(page);
    await adminPhoto(page, "sujet.jpg").locator(".photo-button").click();
    await expect(page.locator(".side-panel #photo-description")).toHaveValue("Lever de soleil\nsur le lac");
    await expect(page.locator(".side-panel #photo-author")).toHaveValue("Jeanne Dupont");
    await expect(page.locator(".side-panel #photo-license")).toHaveValue("CC-BY-SA-4.0");

    // Vider la description et l'auteur les supprime.
    await page.locator(".side-panel #photo-description").fill("");
    await page.locator(".side-panel #photo-author").fill("");
    await page.locator(".side-panel").getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator(".side-panel .details-saved")).toBeVisible();
    const cleared = dbPhotos().find((p) => p.filename === "sujet.jpg")!;
    expect(cleared.description).toBeNull();
    expect(cleared.author).toBeNull();
  });

    test("se ferme avec le bouton, Échap ou un clic à côté", async ({ page }) => {
    await page.locator(".side-panel .close-btn").click();
    await expect(page.locator(".side-panel")).toHaveCount(0);

    await adminPhoto(page, "sujet.jpg").locator(".photo-button").click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".side-panel")).toHaveCount(0);

    await adminPhoto(page, "sujet.jpg").locator(".photo-button").click();
    await page.locator(".side-panel-overlay").click({ position: { x: 10, y: 10 } });
    await expect(page.locator(".side-panel")).toHaveCount(0);
  });
});

test.describe("Sélection multiple", () => {
  test.beforeEach(async ({ page }) => {
    await seed(page.request, {
      photos: ["a.jpg", "b.jpg", "c.jpg", "d.jpg"],
      tags: ["lot"],
    });
    await openAdmin(page);
  });

  test("un appui long active le mode sélection sans ouvrir le panneau", async ({ page }) => {
    await longPress(page, "b.jpg");
    await expect(page.locator(".bulk-label")).toHaveText("1 photo(s) sélectionnée(s)");
    await expect(page.locator(".hint")).toContainText("Mode sélection actif");
    await expect(adminPhoto(page, "b.jpg").locator('input[type="checkbox"]')).toBeChecked();
    await expect(page.locator(".side-panel")).toHaveCount(0);

    // En mode sélection, un clic coche/décoche au lieu d'ouvrir le panneau.
    await adminPhoto(page, "c.jpg").locator(".photo-button").click();
    await expect(page.locator(".bulk-label")).toHaveText("2 photo(s) sélectionnée(s)");
    await adminPhoto(page, "c.jpg").locator(".photo-button").click();
    await expect(page.locator(".bulk-label")).toHaveText("1 photo(s) sélectionnée(s)");
    await expect(page.locator(".side-panel")).toHaveCount(0);
  });

  test("Maj+clic sélectionne une plage", async ({ page }) => {
    await longPress(page, "a.jpg");
    await adminPhoto(page, "c.jpg").locator(".photo-button").click({ modifiers: ["Shift"] });
    await expect(page.locator(".bulk-label")).toHaveText("3 photo(s) sélectionnée(s)");
    await expect(adminPhoto(page, "d.jpg").locator('input[type="checkbox"]')).not.toBeChecked();
  });

  test("tout sélectionner, réinitialiser et quitter avec Échap", async ({ page }) => {
    await longPress(page, "a.jpg");
    await page.getByRole("button", { name: "Tout sélectionner" }).click();
    await expect(page.locator(".bulk-label")).toHaveText("4 photo(s) sélectionnée(s)");

    await page.getByRole("button", { name: "Réinitialiser" }).click();
    await expect(page.locator(".bulk-label")).toHaveText("0 photo(s) sélectionnée(s)");

    await page.keyboard.press("Escape");
    await expect(page.locator(".bulk-actions")).toHaveCount(0);
    await expect(page.locator('.gallery-grid input[type="checkbox"]')).toHaveCount(0);
  });

  test("ajoute un tag à plusieurs photos", async ({ page }) => {
    await longPress(page, "a.jpg");
    await adminPhoto(page, "c.jpg").locator(".photo-button").click();

    const add = page.getByRole("button", { name: "Ajouter le tag" });
    await expect(add).toBeDisabled();
    await page.getByLabel("Tag à ajouter").selectOption({ label: "lot" });
    await add.click();

    await expect.poll(() => dbPhotoTags("a.jpg")).toEqual(["lot"]);
    expect(dbPhotoTags("c.jpg")).toEqual(["lot"]);
    expect(dbPhotoTags("b.jpg")).toEqual([]);

    await page.goto("/lot");
    expect(await publicGalleryFilenames(page)).toEqual(["a.jpg", "c.jpg"]);
  });

  test("change la licence de plusieurs photos", async ({ page }) => {
    await longPress(page, "a.jpg");
    await adminPhoto(page, "c.jpg").locator(".photo-button").click();

    const apply = page.getByRole("button", { name: "Appliquer la licence" });
    await expect(apply).toBeDisabled();
    await page.getByLabel("Licence à appliquer").selectOption("CC0-1.0");
    await apply.click();

    await expect
      .poll(() => dbPhotos().map((p) => [p.filename, p.license]))
      .toEqual([
        ["a.jpg", "CC0-1.0"],
        ["b.jpg", "CC-BY-NC-SA-4.0"],
        ["c.jpg", "CC0-1.0"],
        ["d.jpg", "CC-BY-NC-SA-4.0"],
      ]);
  });

  test("définit puis retire l'auteur de plusieurs photos", async ({ page }) => {
    await longPress(page, "b.jpg");
    await adminPhoto(page, "d.jpg").locator(".photo-button").click();

    await page.getByLabel("Auteur à appliquer").fill("  Jeanne   Dupont ");
    await page.getByRole("button", { name: "Appliquer l'auteur" }).click();
    await expect
      .poll(() => dbPhotos().map((p) => [p.filename, p.author]))
      .toEqual([
        ["a.jpg", null],
        ["b.jpg", "Jeanne Dupont"],
        ["c.jpg", null],
        ["d.jpg", "Jeanne Dupont"],
      ]);

    // Un champ vide retire l'auteur, après confirmation.
    await page.getByLabel("Auteur à appliquer").fill("");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Appliquer l'auteur" }).click();
    await expect.poll(() => dbPhotos().every((p) => p.author === null)).toBe(true);
  });

  test("propose les tags créés après le chargement de la page", async ({ page }) => {
    const section = page.locator(".tags-manager-section");
    await section.getByLabel("Nom du tag").fill("nouveau");
    await section.getByRole("button", { name: "Créer" }).click();
    await expect(section.locator(".tag-chip", { hasText: "nouveau" })).toBeVisible();

    await longPress(page, "a.jpg");
    await expect(page.getByLabel("Tag à ajouter").locator("option")).toHaveText(["Ajouter un tag…", "lot", "nouveau"]);
  });

  test("masque puis réaffiche plusieurs photos", async ({ page }) => {
    await longPress(page, "a.jpg");
    await adminPhoto(page, "b.jpg").locator(".photo-button").click();
    await page.getByRole("button", { name: "Cacher", exact: true }).click();

    await expect(adminPhoto(page, "a.jpg").locator(".hidden-overlay")).toBeVisible();
    await expect(adminPhoto(page, "b.jpg").locator(".hidden-overlay")).toBeVisible();
    await expect(adminPhoto(page, "c.jpg").locator(".hidden-overlay")).toHaveCount(0);

    const visitor = await page.context().browser()!.newPage();
    await visitor.goto(new URL("/", page.url()).href);
    expect(await publicGalleryFilenames(visitor)).toEqual(["c.jpg", "d.jpg"]);

    await page.getByRole("button", { name: "Afficher", exact: true }).click();
    await expect(page.locator(".gallery-grid .hidden-overlay")).toHaveCount(0);
    await visitor.reload();
    expect(await publicGalleryFilenames(visitor)).toEqual(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]);
    await visitor.close();
  });

  test("tout sélectionner ne prend que les photos filtrées", async ({ page }) => {
    await adminAction(page.request, "addTagToPhoto", { filename: "b.jpg", tagId: String(dbTagId("lot")) });
    await openAdmin(page);
    await page.locator(".tags-manager-section .tag-chip", { hasText: "lot" }).click();
    await expect.poll(() => adminGridFilenames(page)).toEqual(["b.jpg"]);

    await longPress(page, "b.jpg");
    await page.getByRole("button", { name: "Tout sélectionner" }).click();
    await expect(page.locator(".bulk-label")).toHaveText("1 photo(s) sélectionnée(s)");
  });
});

test.describe("Suppression de photos", () => {
  test("supprime une photo après confirmation", async ({ page }) => {
    await seed(page.request, { photos: ["garder.jpg", "jeter.jpg"], tags: ["t"], photoTags: { "jeter.jpg": ["t"] } });
    await openAdmin(page);

    page.once("dialog", (dialog) => {
      expect(dialog.message()).toBe("Voulez-vous vraiment supprimer cette photo ?");
      dialog.accept();
    });
    await adminPhoto(page, "jeter.jpg").locator(".delete-button").click();

    await expect.poll(() => adminGridFilenames(page)).toEqual(["garder.jpg"]);
    expect(dbPhotos().map((p) => p.filename)).toEqual(["garder.jpg"]);
    expect(fs.existsSync(photoPath("jeter.jpg"))).toBe(false);
    expect(fs.existsSync(thumbPath("jeter.jpg"))).toBe(false);
    // Les associations aux tags sont supprimées en cascade : le tag redevient supprimable.
    expect(dbPhotoTags("jeter.jpg")).toEqual([]);
    const { body } = await adminAction(page.request, "deleteTag", { tagId: String(dbTagId("t")) });
    expect(body.type).toBe("success");
  });

  test("ne supprime rien si l'utilisateur annule", async ({ page }) => {
    await seed(page.request, { photos: ["reste.jpg"] });
    await openAdmin(page);

    page.once("dialog", (dialog) => dialog.dismiss());
    await adminPhoto(page, "reste.jpg").locator(".delete-button").click();

    await page.waitForTimeout(300);
    expect(await adminGridFilenames(page)).toEqual(["reste.jpg"]);
    expect(fs.existsSync(photoPath("reste.jpg"))).toBe(true);
  });

  test("le bouton supprimer n'ouvre pas le panneau de la photo", async ({ page }) => {
    await seed(page.request, { photos: ["x.jpg"] });
    await openAdmin(page);
    page.once("dialog", (dialog) => dialog.dismiss());
    await adminPhoto(page, "x.jpg").locator(".delete-button").click();
    await expect(page.locator(".side-panel")).toHaveCount(0);
  });

  test("renvoie une erreur pour une photo inexistante", async ({ page }) => {
    await login(page.request);
    const { body } = await adminAction(page.request, "deletePhoto", { filename: "inconnue.jpg" });
    expect(body.type).toBe("failure");
    expect(body.status).toBe(404);
  });
});

test.describe("Réordonnancement", () => {
  async function drag(page: Page, from: string, to: string) {
    await page.locator(".gallery-grid").scrollIntoViewIfNeeded();
    const source = await adminPhoto(page, from).boundingBox();
    const target = await adminPhoto(page, to).boundingBox();
    if (!source || !target) throw new Error("Photos non visibles");
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    // Déplacement progressif pour déclencher le drag & drop de SortableJS.
    await page.mouse.move(source.x + source.width / 2 + 20, source.y + source.height / 2, { steps: 5 });
    await page.mouse.move(target.x + target.width * 0.75, target.y + target.height / 2, { steps: 20 });
    await page.waitForTimeout(400);
    await page.mouse.up();
  }

  test.beforeEach(async ({ page }) => {
    await seed(page.request, { photos: ["1.jpg", "2.jpg", "3.jpg", "4.jpg"] });
    await openAdmin(page);
  });

  test("glisser-déposer change l'ordre de façon persistante", async ({ page }) => {
    await drag(page, "1.jpg", "3.jpg");
    await expect.poll(() => dbPhotos().map((p) => p.filename)).toEqual(["2.jpg", "3.jpg", "1.jpg", "4.jpg"]);
    expect(await adminGridFilenames(page)).toEqual(["2.jpg", "3.jpg", "1.jpg", "4.jpg"]);
    await expect(page.locator(".side-panel")).toHaveCount(0);

    await openAdmin(page);
    expect(await adminGridFilenames(page)).toEqual(["2.jpg", "3.jpg", "1.jpg", "4.jpg"]);
    await page.goto("/");
    expect(await publicGalleryFilenames(page)).toEqual(["2.jpg", "3.jpg", "1.jpg", "4.jpg"]);
  });

  test("déplace une photo en dernière position", async ({ page }) => {
    await drag(page, "2.jpg", "4.jpg");
    await expect.poll(() => dbPhotos().map((p) => p.filename)).toEqual(["1.jpg", "3.jpg", "4.jpg", "2.jpg"]);
  });

  test("l'API place une photo au début, au milieu et à la fin", async ({ page }) => {
    const order = () => dbPhotos().map((p) => p.filename);

    await adminAction(page.request, "reorderPhoto", { filename: "4.jpg", nextFilename: "1.jpg" });
    expect(order()).toEqual(["4.jpg", "1.jpg", "2.jpg", "3.jpg"]);

    await adminAction(page.request, "reorderPhoto", { filename: "4.jpg", prevFilename: "2.jpg", nextFilename: "3.jpg" });
    expect(order()).toEqual(["1.jpg", "2.jpg", "4.jpg", "3.jpg"]);

    await adminAction(page.request, "reorderPhoto", { filename: "1.jpg", prevFilename: "3.jpg" });
    expect(order()).toEqual(["2.jpg", "4.jpg", "3.jpg", "1.jpg"]);

    // Une nouvelle photo arrive toujours en dernier.
    await seed(page.request, { photos: ["5.jpg"] });
    expect(order()).toEqual(["2.jpg", "4.jpg", "3.jpg", "1.jpg", "5.jpg"]);
  });

  test("renvoie une erreur pour une photo inexistante", async ({ page }) => {
    const { body } = await adminAction(page.request, "reorderPhoto", { filename: "inconnue.jpg" });
    expect(body.type).toBe("failure");
  });
});

test.describe("Validation des actions", () => {
  test("rejette les paramètres manquants ou invalides", async ({ page }) => {
    await seed(page.request, { photos: ["p.jpg"], tags: ["t"] });
    const tagId = String(dbTagId("t"));
    const cases: [string, Record<string, string | string[]>, number][] = [
      ["createTag", {}, 400],
      ["deleteTag", { tagId: "abc" }, 400],
      ["deleteTag", { tagId: "999999" }, 404],
      ["addTagToPhoto", { tagId }, 400],
      ["addTagToPhoto", { filename: "p.jpg", tagId: "0" }, 400],
      ["removeTagFromPhoto", { filename: "p.jpg", tagId }, 404],
      ["setPhotoHidden", { filename: "p.jpg", hidden: "peut-être" }, 400],
      ["setPhotoHidden", { filename: "inconnue.jpg", hidden: "true" }, 404],
      ["addTagToPhotosBulk", { tagId }, 400],
      ["setPhotosHiddenBulk", { filenames: ["p.jpg"] }, 400],
      ["getPhotoTags", {}, 400],
      ["getPhotoHidden", {}, 400],
      ["deletePhoto", {}, 400],
      ["reorderPhoto", {}, 400],
      ["updatePhotoDetails", { license: "CC0-1.0" }, 400],
      ["updatePhotoDetails", { filename: "p.jpg" }, 400],
      ["updatePhotoDetails", { filename: "p.jpg", license: "WTFPL" }, 400],
      ["updatePhotoDetails", { filename: "p.jpg", license: "CC0-1.0", description: "a".repeat(2001) }, 400],
      ["updatePhotoDetails", { filename: "inconnue.jpg", license: "CC0-1.0" }, 404],
      ["updatePhotoDetails", { filename: "p.jpg", license: "CC0-1.0", author: "a".repeat(201) }, 400],
      ["setPhotosLicenseBulk", { license: "CC0-1.0" }, 400],
      ["setPhotosLicenseBulk", { filenames: ["p.jpg"] }, 400],
      ["setPhotosLicenseBulk", { filenames: ["p.jpg"], license: "WTFPL" }, 400],
      ["setPhotosLicenseBulk", { filenames: ["p.jpg", "inconnue.jpg"], license: "CC0-1.0" }, 404],
      ["setPhotosAuthorBulk", { author: "X" }, 400],
      ["setPhotosAuthorBulk", { filenames: ["p.jpg"], author: "a".repeat(201) }, 400],
      ["setPhotosAuthorBulk", { filenames: ["p.jpg", "inconnue.jpg"], author: "X" }, 404],
    ];
    for (const [action, fields, status] of cases) {
      const { body } = await adminAction(page.request, action, fields);
      expect(body.type, `${action} ${JSON.stringify(fields)}`).toBe("failure");
      expect(body.status, `${action} ${JSON.stringify(fields)}`).toBe(status);
    }
    // Rien n'a été modifié.
    expect(dbPhotoTags("p.jpg")).toEqual([]);
    expect(dbPhotos().map((p) => [p.description, p.author, p.license])).toEqual([
      [null, null, "CC-BY-NC-SA-4.0"],
    ]);
    expect(dbTags().map((t) => t.name)).toEqual(["t"]);
  });

  test("les actions de lecture renvoient les données attendues", async ({ page }) => {
    await seed(page.request, {
      photos: ["p.jpg"],
      tags: ["b", "a"],
      photoTags: { "p.jpg": ["a"] },
      hidden: ["p.jpg"],
    });
    const tags = await adminAction(page.request, "getTags");
    expect(tags.body.type).toBe("success");
    expect(tags.data.tags.map((t: any) => t.name)).toEqual(["a", "b"]);

    const photoTags = await adminAction(page.request, "getPhotoTags", { filename: "p.jpg" });
    expect(photoTags.data.tags.map((t: any) => t.name)).toEqual(["a"]);

    const hidden = await adminAction(page.request, "getPhotoHidden", { filename: "p.jpg" });
    expect(hidden.data).toEqual({ hidden: true });

    const visible = await adminAction(page.request, "getPhotoHidden", { filename: "inconnue.jpg" });
    expect(visible.data).toEqual({ hidden: false });

    const created = await adminAction(page.request, "createTag", { name: "Nouveau" });
    expect(created.data.tag).toEqual({ id: dbTagId("nouveau"), name: "nouveau" });

    const failure = await adminAction(page.request, "createTag", { name: "nouveau" });
    expect(failure.body.status).toBe(409);
    expect(failure.data).toEqual({ error: "Ce tag existe déjà" });
  });
});
