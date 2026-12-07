import { describe, it, expect } from "vitest";
import jwt from "jsonwebtoken";
import { getUserFromToken } from "../src/lib/server/middleware/auth";
import { SESSION_SECRET } from "../src/lib/server/config/config";

describe("getUserFromToken", () => {
  it("retourne l'utilisateur d'un jeton valide", () => {
    const token = jwt.sign({ user: "admin" }, SESSION_SECRET, { expiresIn: "2h" });
    expect(getUserFromToken(token)).toBe("admin");
  });

  it("refuse un jeton signé avec un autre secret", () => {
    const token = jwt.sign({ user: "admin" }, "un-autre-secret");
    expect(getUserFromToken(token)).toBeNull();
  });

  it("refuse un jeton expiré", () => {
    const token = jwt.sign(
      { user: "admin", exp: Math.floor(Date.now() / 1000) - 10 },
      SESSION_SECRET,
    );
    expect(getUserFromToken(token)).toBeNull();
  });

  it("refuse un jeton non signé (alg: none)", () => {
    const token = jwt.sign({ user: "admin" }, "", { algorithm: "none" });
    expect(getUserFromToken(token)).toBeNull();
  });

  it("refuse un jeton sans utilisateur valide", () => {
    expect(getUserFromToken(jwt.sign({}, SESSION_SECRET))).toBeNull();
    expect(getUserFromToken(jwt.sign({ user: "" }, SESSION_SECRET))).toBeNull();
    expect(getUserFromToken(jwt.sign({ user: 42 }, SESSION_SECRET))).toBeNull();
  });

  it("refuse une valeur qui n'est pas un JWT", () => {
    expect(getUserFromToken("n'importe quoi")).toBeNull();
    expect(getUserFromToken("")).toBeNull();
  });
});
