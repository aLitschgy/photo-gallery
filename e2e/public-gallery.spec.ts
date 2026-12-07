import fs from "fs";
import {
  dbInsertPhoto,
  expect,
  photoPath,
  publicGalleryFilenames,
  seed,
  test,
} from "./fixtures";
import { CUSTOM_SCRIPT } from "./env.mjs";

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

  test("les tags inconnus sont ignorés dans une combinaison", async ({ page }) => {
    await page.goto("/montagne+inconnu");
    expect(await publicGalleryFilenames(page)).toEqual(["montagne.jpg", "mer-montagne.jpg"]);
  });

  test("un tag existant sans photo donne une galerie vide", async ({ page }) => {
    await page.goto("/vide");
    expect(await publicGalleryFilenames(page)).toEqual([]);
  });

  test("un tag inconnu affiche toute la galerie", async ({ page }) => {
    const res = await page.goto("/inconnu");
    expect(res?.status()).toBe(200);
    expect(await publicGalleryFilenames(page)).toEqual(
      expect.arrayContaining(["mer.jpg", "montagne.jpg", "mer-montagne.jpg", "ville.jpg"]),
    );
  });

  // BUG connu : pour un tag inconnu, le serveur utilise getAllPhotos() au lieu de
  // getHomepagePhotos(), ce qui expose les photos masquées (src/routes/[[tags]]/+page.server.ts).
  test.fixme("un tag inconnu n'expose pas les photos masquées", async ({ page }) => {
    await page.goto("/inconnu");
    expect(await publicGalleryFilenames(page)).not.toContain("secrete.jpg");
  });

  test("le tag système _hidden n'est pas utilisable comme filtre public", async ({ page }) => {
    await page.goto("/_hidden");
    expect(await publicGalleryFilenames(page)).not.toEqual(["secrete.jpg"]);
  });
});
