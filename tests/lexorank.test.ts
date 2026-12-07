import { describe, it, expect } from "vitest";
import { generateLexoRank, compareLexoRank } from "../src/lib/server/utils/lexorank.js";

const VALID = /^[0-9a-z]+$/;

/** Générateur pseudo-aléatoire déterministe (reproductible en CI). */
function seededRandom(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

describe("LexoRank", () => {
  it("retourne le rang initial pour une liste vide", () => {
    expect(generateLexoRank(null, null)).toBe("h");
  });

  it("génère un rang après le dernier élément", () => {
    expect(generateLexoRank("h", null)).toBe("i");
    expect(generateLexoRank("hz", null) > "hz").toBe(true);
    expect(generateLexoRank("z", null) > "z").toBe(true);
    expect(generateLexoRank("zzz", null) > "zzz").toBe(true);
  });

  it("génère un rang avant le premier élément", () => {
    const rank = generateLexoRank(null, "h");
    expect(rank < "h").toBe(true);
    expect(rank).toMatch(VALID);
  });

  it("génère un rang entre deux éléments", () => {
    for (const [a, b] of [
      ["a", "c"],
      ["h", "i"],
      ["h", "h1"],
      ["a", "b"],
      ["az", "b"],
      ["0", "1"],
      ["h", "hh"],
    ]) {
      const rank = generateLexoRank(a, b);
      expect(rank > a, `${a} < ${rank}`).toBe(true);
      expect(rank < b, `${rank} < ${b}`).toBe(true);
      expect(rank).toMatch(VALID);
    }
  });

  it("supporte des ajouts successifs en fin de liste", () => {
    let last: string | null = null;
    const ranks: string[] = [];
    for (let i = 0; i < 500; i++) {
      last = generateLexoRank(last, null);
      ranks.push(last);
    }
    expect([...ranks].sort()).toEqual(ranks);
    expect(new Set(ranks).size).toBe(ranks.length);
  });

  it("supporte des insertions successives en début de liste", () => {
    let first = "h";
    for (let i = 0; i < 200; i++) {
      const rank = generateLexoRank(null, first);
      expect(rank < first, `${rank} < ${first}`).toBe(true);
      expect(rank).toMatch(VALID);
      first = rank;
    }
  });

  it("supporte des insertions répétées au même endroit", () => {
    let prev = "h";
    let next = "i";
    for (let i = 0; i < 200; i++) {
      const rank = generateLexoRank(prev, next);
      expect(rank > prev && rank < next, `${prev} < ${rank} < ${next}`).toBe(true);
      // Alterne : se rapproche tantôt de la borne basse, tantôt de la haute.
      if (i % 2 === 0) next = rank;
      else prev = rank;
    }
  });

  it("conserve l'ordre sur des réordonnancements aléatoires (simulation de drag & drop)", () => {
    const random = seededRandom(42);
    const list: string[] = [];
    let last: string | null = null;
    for (let i = 0; i < 30; i++) {
      last = generateLexoRank(last, null);
      list.push(last);
    }

    for (let step = 0; step < 2000; step++) {
      const from = Math.floor(random() * list.length);
      list.splice(from, 1);
      const to = Math.floor(random() * (list.length + 1));
      const prev = to > 0 ? list[to - 1] : null;
      const next = to < list.length ? list[to] : null;
      const rank = generateLexoRank(prev, next);

      if (prev) expect(rank > prev, `étape ${step}: ${prev} < ${rank}`).toBe(true);
      if (next) expect(rank < next, `étape ${step}: ${rank} < ${next}`).toBe(true);
      expect(rank).toMatch(VALID);
      list.splice(to, 0, rank);
    }

    expect([...list].sort()).toEqual(list);
    expect(new Set(list).size).toBe(list.length);
  });

  it("compare deux rangs", () => {
    expect(compareLexoRank("a", "b")).toBe(-1);
    expect(compareLexoRank("b", "a")).toBe(1);
    expect(compareLexoRank("h", "h")).toBe(0);
    expect(compareLexoRank("h", "h0")).toBe(-1);
  });
});
