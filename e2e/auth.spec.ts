import jwt from "jsonwebtoken";
import { adminAction, dbTags, expect, login, test } from "./fixtures";
import { BASE_URL, PASSWORD, SESSION_SECRET } from "./env.mjs";

const COOKIE = "photo_gallery_session";

test.describe("Authentification", () => {
  test("/admin redirige vers /login sans session", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page).toHaveTitle("Connexion");
  });

  test("un mauvais mot de passe affiche une erreur", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Mot de passe").fill("mauvais");
    await page.getByRole("button", { name: "Entrer" }).click();

    await expect(page.locator(".error")).toHaveText("Mot de passe incorrect");
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.context().cookies()).find((c) => c.name === COOKIE)).toBeUndefined();
  });

  test("le bon mot de passe ouvre l'administration avec un cookie sécurisé", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Mot de passe").fill(PASSWORD);
    await page.getByLabel("Mot de passe").press("Enter");

    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Administration de la Galerie" })).toBeVisible();

    const cookie = (await page.context().cookies()).find((c) => c.name === COOKIE);
    expect(cookie).toBeDefined();
    expect(cookie!.httpOnly).toBe(true);
    expect(cookie!.sameSite).toBe("Strict");
    expect(cookie!.path).toBe("/");
    // En HTTP direct, le cookie ne doit pas être "Secure" sinon il serait ignoré.
    expect(cookie!.secure).toBe(false);
    // Durée de vie de 2h.
    const ttl = cookie!.expires - Date.now() / 1000;
    expect(ttl).toBeGreaterThan(2 * 3600 - 120);
    expect(ttl).toBeLessThanOrEqual(2 * 3600 + 5);
    expect((jwt.verify(cookie!.value, SESSION_SECRET) as any).user).toBe("admin");
  });

  test("le cookie est Secure derrière un reverse proxy HTTPS", async ({ request }) => {
    const res = await request.post("/login", {
      data: { password: PASSWORD },
      headers: { "x-forwarded-proto": "https" },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()["set-cookie"]).toMatch(/;\s*Secure/i);
  });

  test("la déconnexion supprime la session", async ({ page }) => {
    await login(page.request);
    await page.goto("/admin");
    await page.getByRole("button", { name: "Deconnexion" }).click();

    await expect(page).toHaveURL(/\/login$/);
    expect((await page.context().cookies()).find((c) => c.name === COOKIE)).toBeUndefined();

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("un jeton signé avec un autre secret est refusé", async ({ page, context }) => {
    const forged = jwt.sign({ user: "admin" }, "un-autre-secret");
    await context.addCookies([{ name: COOKIE, value: forged, url: BASE_URL }]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("un jeton expiré est refusé", async ({ page, context }) => {
    const expired = jwt.sign(
      { user: "admin", exp: Math.floor(Date.now() / 1000) - 60 },
      SESSION_SECRET,
    );
    await context.addCookies([{ name: COOKIE, value: expired, url: BASE_URL }]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("un jeton sans utilisateur est refusé", async ({ page, context }) => {
    await context.addCookies([
      { name: COOKIE, value: jwt.sign({ foo: "bar" }, SESSION_SECRET), url: BASE_URL },
    ]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe("Sécurité des actions d'administration", () => {
  test("les actions sont refusées sans session", async ({ request }) => {
    // Appel fetch de l'interface (en-tête x-sveltekit-action) : redirection sérialisée.
    const { body } = await adminAction(request, "createTag", { name: "pirate" });
    expect(body).toMatchObject({ type: "redirect", location: "/login" });

    // Soumission de formulaire classique : vraie redirection HTTP.
    const res = await request.post("/admin?/deletePhoto", {
      form: { filename: "x.jpg" },
      headers: { origin: BASE_URL, accept: "text/html" },
      maxRedirects: 0,
    });
    expect(res.status()).toBe(303);
    expect(res.headers()["location"]).toBe("/login");

    expect(dbTags()).toEqual([]);
  });

  test("les soumissions cross-origin sont bloquées (CSRF)", async ({ request }) => {
    await login(request);
    const { status } = await adminAction(
      request,
      "createTag",
      { name: "pirate" },
      { origin: "https://evil.example" },
    );
    expect(status).toBe(403);
    expect(dbTags()).toEqual([]);
  });

  test("les fichiers cachés et la traversée de répertoire sont refusés", async ({ request }) => {
    for (const url of [
      "/photos/.env",
      "/photos/..%2fdata%2fphotos.db",
      "/photos/%2e%2e/data/photos.db",
      "/photos/minias/..%2f..%2fdata%2fphotos.db",
    ]) {
      const res = await request.get(url, { maxRedirects: 0 });
      expect(res.status(), url).not.toBe(200);
      expect(await res.text(), url).not.toContain("SQLite format");
    }
  });
});
