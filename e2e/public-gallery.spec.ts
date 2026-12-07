import fs from "fs";
import type { Page } from "@playwright/test";
import {
  adminAction,
  dbInsertPhoto,
  dbTagId,
  expect,
  photoPath,
  publicGalleryFilenames,
  seed,
  test,
} from "./fixtures";
import { CUSTOM_SCRIPT } from "./env.mjs";

async function expectNotFoundPage(page: Page) {
  await expect(page).toHaveTitle("404 - Page introuvable");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page introuvable");
  await expect(page.locator(".status")).toHaveText("404");
  await expect(page.getByRole("link", { name: "Retour à la galerie" })).toHaveAttribute("href", "/");
  await expect(page.locator("#gallery")).toHaveCount(0);
}

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf-8"));

test.describe("Galerie publique", () => {
  test("affiche une galerie vide sans erreur", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle("Photo Gallery");
    await expect(page.locator("#gallery a.item")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("affiche les photos dans l'ordre d'ajout avec leurs miniatures", async ({ page }) => {
    await seed(page.request, { photos: ["alpha.jpg", "beta.jpg", "gamma.jpg"] });

    await page.goto("/");
    expect(await publicGalleryFilenames(page)).toEqual(["alpha.jpg", "beta.jpg", "gamma.jpg"]);

    const first = page.locator("#gallery a.item").first();
    await expect(first).toHaveAttribute("href", "/photos/alpha.jpg");
    await expect(first).toHaveAttribute("data-pswp-width", "1200");
    await expect(first).toHaveAttribute("data-pswp-height", "800");
    await expect(first.locator("img")).toHaveAttribute("src", "/photos/minias/alpha-minia.jpg");

    // Les miniatures sont réellement chargées par le navigateur.
    const loaded = await page
      .locator("#gallery img")
      .evaluateAll((imgs) =>
        Promise.all(
          (imgs as HTMLImageElement[]).map((img) =>
            img.complete ? img.naturalWidth : new Promise((r) => (img.onload = () => r(img.naturalWidth))),
          ),
        ),
      );
    expect(loaded.every((w) => (w as number) > 0)).toBe(true);
  });

  test("calcule une mise en page justifiée (photos positionnées sans chevauchement)", async ({ page }) => {
    await seed(page.request, {
      photos: [
        { name: "paysage.jpg", width: 1600, height: 900 },
        { name: "portrait.jpg", width: 800, height: 1200 },
        { name: "carre.jpg", width: 1000, height: 1000 },
      ],
    });

    await page.goto("/");
    const boxes = await page
      .locator("#gallery a.item")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    expect(boxes).toHaveLength(3);
    for (const box of boxes) {
      expect(box.width).toBeGreaterThan(0);
      expect(box.height).toBeGreaterThan(0);
    }
    // Le ratio de chaque vignette respecte celui de la photo.
    expect(boxes[0].width / boxes[0].height).toBeCloseTo(16 / 9, 1);
    expect(boxes[1].width / boxes[1].height).toBeCloseTo(2 / 3, 1);
    // Aucune vignette ne chevauche la suivante.
    for (let i = 1; i < boxes.length; i++) {
      const [a, b] = [boxes[i - 1], boxes[i]];
      const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      expect(overlap).toBe(false);
    }
    const galleryHeight = await page.locator("#gallery").evaluate((el) => el.clientHeight);
    expect(galleryHeight).toBeGreaterThan(0);
  });

  test("affiche la description, les tags et les crédits à côté de la photo dans la lightbox", async ({ page }) => {
    await seed(page.request, {
      photos: ["decrite.jpg", "nue.jpg"],
      tags: ["montagne", "brume du matin"],
      photoTags: { "decrite.jpg": ["montagne", "brume du matin"] },
      hidden: ["decrite.jpg"],
    });
    const { body } = await adminAction(page.request, "updatePhotoDetails", {
      filename: "decrite.jpg",
      description: "Brume matinale <img src=x onerror=\"window.__xss=1\">",
      author: "Jeanne <b>Dupont</b>",
      license: "CC-BY-SA-4.0",
    });
    expect(body.type).toBe("success");

    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // La photo est masquée de l'accueil : on l'ouvre depuis la page de son tag.
    await page.goto("/montagne");
    expect(await publicGalleryFilenames(page)).toEqual(["decrite.jpg"]);
    await expect(page.locator("#gallery a.item img").first()).toHaveAttribute(
      "alt",
      'Brume matinale <img src=x onerror="window.__xss=1">',
    );

    await page.locator("#gallery a.item").first().click();
    const caption = page.locator('.pswp__item[aria-hidden="false"] .pswp__dynamic-caption');
    await expect(caption).toBeVisible();
    // Le HTML de la description est affiché tel quel, jamais interprété.
    await expect(caption.locator(".pswp-caption-description")).toHaveText(
      'Brume matinale <img src=x onerror="window.__xss=1">',
    );
    await expect(caption.locator("img, b")).toHaveCount(0);
    // Tags en bulles (sans le tag système _hidden), entre description et crédits.
    await expect(caption.locator(".pswp-caption-tag")).toHaveText(["brume du matin", "montagne"]);
    await expect(caption.locator(".pswp-caption-tag").first()).toHaveAttribute("href", "/brume%20du%20matin");
    expect(
      await caption.evaluate((el) =>
        Array.from(el.children).map((c) => c.className),
      ),
    ).toEqual(["pswp-caption-description", "pswp-caption-tags", "pswp-caption-credits"]);
    // Crédits : « auteur – licence ».
    await expect(caption.locator(".pswp-caption-credits")).toHaveText("Jeanne <b>Dupont</b> – CC BY-SA 4.0");
    const license = caption.locator(".pswp-caption-credits a");
    await expect(license).toHaveText("CC BY-SA 4.0");
    await expect(license).toHaveAttribute("href", "https://creativecommons.org/licenses/by-sa/4.0/deed.fr");
    await expect(license).toHaveAttribute("rel", /license/);

    // Photo sans description, tag ni auteur : seule la licence par défaut est affichée.
    await page.goto("/");
    expect(await publicGalleryFilenames(page)).toEqual(["nue.jpg"]);
    await page.locator("#gallery a.item").first().click();
    const second = page.locator('.pswp__item[aria-hidden="false"] .pswp__dynamic-caption');
    await expect(second).toBeVisible();
    await expect(second.locator(".pswp-caption-description")).toHaveCount(0);
    await expect(second.locator(".pswp-caption-tags")).toHaveCount(0);
    await expect(second.locator(".pswp-caption-credits")).toHaveText("CC BY-NC-SA 4.0");

    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
    expect(errors).toEqual([]);
  });

  test("un clic sur un tag de la légende ouvre la page du tag", async ({ page }) => {
    await seed(page.request, {
      photos: ["un.jpg", "deux.jpg", "trois.jpg"],
      tags: ["lac", "foret"],
      photoTags: { "un.jpg": ["lac", "foret"], "trois.jpg": ["lac"] },
    });
    await page.goto("/");
    expect(await publicGalleryFilenames(page)).toHaveLength(3);

    await page.locator("#gallery a.item").first().click();
    const caption = page.locator('.pswp__item[aria-hidden="false"] .pswp__dynamic-caption');
    await caption.getByRole("link", { name: "lac" }).click();

    await expect(page).toHaveURL(/\/lac$/);
    await expect(page.locator(".pswp")).toHaveCount(0);
    expect(await publicGalleryFilenames(page)).toEqual(["un.jpg", "trois.jpg"]);

    // Sur une page de tag, la légende affiche aussi les tags de la photo.
    await page.locator("#gallery a.item").first().click();
    await expect(
      page.locator('.pswp__item[aria-hidden="false"] .pswp-caption-tag'),
    ).toHaveText(["foret", "lac"]);
  });

  test("ouvre la photo en plein écran dans la lightbox et navigue", async ({ page }) => {
    await seed(page.request, { photos: ["un.jpg", "deux.jpg"] });
    await page.goto("/");
    // Attendre l'hydratation : PhotoSwipe s'initialise côté client.
    expect(await publicGalleryFilenames(page)).toHaveLength(2);

    await page.locator("#gallery a.item").first().click();
    const pswp = page.locator(".pswp");
    await expect(pswp).toBeVisible();
    await expect(pswp.locator('img.pswp__img[src$="/photos/un.jpg"]').first()).toBeVisible();
    await expect(pswp.locator(".pswp__counter")).toHaveText("1 / 2");

    await page.keyboard.press("ArrowRight");
    await expect(pswp.locator(".pswp__counter")).toHaveText("2 / 2");

    await page.keyboard.press("Escape");
    await expect(pswp).toHaveCount(0);
    // L'URL n'a pas changé : on reste sur la galerie.
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("n'affiche pas les photos masquées sur la page d'accueil", async ({ page }) => {
    await seed(page.request, {
      photos: ["visible.jpg", "cachee.jpg"],
      hidden: ["cachee.jpg"],
    });
    await page.goto("/");
    expect(await publicGalleryFilenames(page)).toEqual(["visible.jpg"]);
  });

  test("ignore les photos présentes en base mais absentes du disque", async ({ page }) => {
    await seed(page.request, { photos: ["presente.jpg"] });
    dbInsertPhoto("fantome.jpg", "zz");

    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    expect(await publicGalleryFilenames(page)).toEqual(["presente.jpg"]);
  });

  test("affiche le footer avec la version et le lien du projet", async ({ page }) => {
    await page.goto("/");
    const link = page.locator("footer a");
    await expect(link).toHaveText(`Photo Gallery v${pkg.version}`);
    await expect(link).toHaveAttribute("href", "https://github.com/aLitschgy/photo-gallery");
    await expect(page.locator("footer")).toContainText(String(new Date().getFullYear()));
  });

  test("injecte le script personnalisé CUSTOM_SCRIPT dans le <head>", async ({ page }) => {
    expect(CUSTOM_SCRIPT).toContain("e2e-custom-script");
    await page.goto("/");
    await expect(page.locator('head meta[name="e2e-custom-script"]')).toHaveAttribute("content", "loaded");
  });

  test("sert les photos originales et les miniatures redimensionnées", async ({ page, request }) => {
    await seed(page.request, { photos: [{ name: "grande.jpg", width: 3000, height: 2000 }] });

    const original = await request.get("/photos/grande.jpg");
    expect(original.status()).toBe(200);
    expect(original.headers()["content-type"]).toBe("image/jpeg");
    expect((await original.body()).equals(fs.readFileSync(photoPath("grande.jpg")))).toBe(true);

    const thumb = await request.get("/photos/minias/grande-minia.jpg");
    expect(thumb.status()).toBe(200);
    expect(thumb.headers()["content-type"]).toBe("image/jpeg");

    expect((await request.get("/photos/inexistante.jpg")).status()).toBe(404);
  });
});

test.describe("Filtrage par tags dans l'URL", () => {
  test.beforeEach(async ({ page }) => {
    await seed(page.request, {
      photos: ["mer.jpg", "montagne.jpg", "mer-montagne.jpg", "ville.jpg", "secrete.jpg"],
      tags: ["mer", "montagne", "coucher soleil", "vide"],
      photoTags: {
        "mer.jpg": ["mer"],
        "montagne.jpg": ["montagne", "coucher soleil"],
        "mer-montagne.jpg": ["mer", "montagne"],
        "secrete.jpg": ["mer"],
      },
      hidden: ["secrete.jpg"],
    });
  });

  test("un seul tag : photos ayant ce tag, y compris les photos masquées", async ({ page }) => {
    await page.goto("/mer");
    expect(await publicGalleryFilenames(page)).toEqual(["mer.jpg", "mer-montagne.jpg", "secrete.jpg"]);
  });

  test("tags séparés par + : intersection (ET)", async ({ page }) => {
    await page.goto("/mer+montagne");
    expect(await publicGalleryFilenames(page)).toEqual(["mer-montagne.jpg"]);
  });

  test("tags séparés par - : union (OU)", async ({ page }) => {
    await page.goto("/mer-coucher soleil");
    expect(await publicGalleryFilenames(page)).toEqual([
      "mer.jpg",
      "montagne.jpg",
      "mer-montagne.jpg",
      "secrete.jpg",
    ]);
  });

  test("les noms de tags sont insensibles à la casse et acceptent les espaces encodés", async ({ page }) => {
    await page.goto("/MONTAGNE");
    expect(await publicGalleryFilenames(page)).toEqual(["montagne.jpg", "mer-montagne.jpg"]);

    await page.goto("/coucher%20soleil");
    expect(await publicGalleryFilenames(page)).toEqual(["montagne.jpg"]);
  });

  test("en mode OU, les tags inconnus sont ignorés", async ({ page }) => {
    await page.goto("/montagne-inconnu");
    expect(await publicGalleryFilenames(page)).toEqual(["montagne.jpg", "mer-montagne.jpg"]);
  });

  test("affiche la page 404 si aucune photo ne correspond à l'URL", async ({ page }) => {
    for (const url of [
      "/inconnu", // tag inexistant
      "/vide", // tag existant sans photo
      "/montagne+inconnu", // ET avec un tag inexistant
      "/inconnu-autre", // OU sans aucun tag existant
      "/mer+coucher soleil", // ET sans photo commune
      "/_hidden", // le tag système n'est pas un filtre public
    ]) {
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(404);
      await expectNotFoundPage(page);
    }
  });

  test("une URL inconnue n'expose jamais les photos masquées", async ({ page }) => {
    const res = await page.goto("/inconnu");
    expect(res?.status()).toBe(404);
    expect(await page.content()).not.toContain("secrete.jpg");
  });

  test("affiche la page 404 si les photos du tag sont absentes du disque", async ({ page }) => {
    dbInsertPhoto("fantome.jpg", "zz");
    await adminAction(page.request, "addTagToPhoto", {
      filename: "fantome.jpg",
      tagId: String(dbTagId("vide")),
    });
    const res = await page.goto("/vide");
    expect(res?.status()).toBe(404);
  });
});

test.describe("Page d'erreur", () => {
  test("une page inexistante affiche la page 404 du thème", async ({ page }) => {
    const res = await page.goto("/une/page/inexistante");
    expect(res?.status()).toBe(404);
    await expectNotFoundPage(page);
  });

  test("le lien ramène à la galerie", async ({ page }) => {
    await seed(page.request, { photos: ["accueil.jpg"] });
    await page.goto("/inconnu");
    await page.getByRole("link", { name: "Retour à la galerie" }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await publicGalleryFilenames(page)).toEqual(["accueil.jpg"]);
  });

  test("une navigation côté client vers une URL inconnue affiche aussi la page 404", async ({ page }) => {
    await seed(page.request, { photos: ["accueil.jpg"] });
    await page.goto("/");
    expect(await publicGalleryFilenames(page)).toEqual(["accueil.jpg"]);
    // Lien interne : SvelteKit charge les données sans rechargement complet.
    await page.evaluate(() => {
      const a = document.createElement("a");
      a.href = "/inconnu";
      a.textContent = "lien interne";
      document.body.appendChild(a);
    });
    await page.getByRole("link", { name: "lien interne" }).click();
    await expectNotFoundPage(page);
  });

  test("le script personnalisé est aussi injecté sur la page d'erreur", async ({ page }) => {
    await page.goto("/inconnu");
    await expect(page.locator('head meta[name="e2e-custom-script"]')).toHaveAttribute("content", "loaded");
  });
});
