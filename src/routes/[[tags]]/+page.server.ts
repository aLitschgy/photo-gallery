import type { PageServerLoad } from "./$types";
import { error } from "@sveltejs/kit";
import fs from "fs";
import path from "path";
import {
  getHomepagePhotos,
  getTagByName,
  getPhotosByAllTags,
  getPhotosByAnyTag,
} from "$lib/server/db/db";

function notFound(): never {
  error(404, "Aucune photo ne correspond à cette adresse");
}

export const load: PageServerLoad = async ({ params }) => {
  const tagsParam = params.tags;
  const version = __APP_VERSION__;

  let photosDB;

  // Pas de filtre : page d'accueil (sans les photos masquées)
  if (!tagsParam) {
    photosDB = getHomepagePhotos();
  } else {
    // "a+b" : intersection (ET), "a-b" : union (OU), "a" : un seul tag
    const mode: "and" | "or" =
      !tagsParam.includes("+") && tagsParam.includes("-") ? "or" : "and";
    const tagNames = tagsParam
      .split(mode === "and" ? "+" : "-")
      .map((t: string) => decodeURIComponent(t.trim()));

    const tags = tagNames.map((name) => getTagByName(name));
    const tagIds = tags
      .filter((tag) => tag !== undefined)
      .map((tag) => tag.id);

    // En mode ET, un tag inconnu ne peut correspondre à aucune photo.
    // En mode OU, les tags inconnus sont simplement ignorés.
    const hasUnknownTag = tagIds.length < tags.length;
    if (tagIds.length === 0 || (mode === "and" && hasUnknownTag)) {
      notFound();
    }

    photosDB =
      mode === "or" ? getPhotosByAnyTag(tagIds) : getPhotosByAllTags(tagIds);
  }

  // Convertit les photos en format pour la galerie
  const images = photosDB
    .map((photo) => {
      const f = photo.filename;
      // Check in both possible locations
      const staticPath = path.join(process.cwd(), "static", "photos", f);
      const galleryPath = path.join(process.cwd(), "gallery-data", "photos", f);

      const fileExists =
        fs.existsSync(staticPath) || fs.existsSync(galleryPath);

      if (!fileExists) {
        console.warn(`Fichier référencé dans la DB mais absent: ${f}`);
        return null;
      }

      return {
        src: `/photos/${f}`,
        thumb: `/photos/minias/${f.replace(/(\.[^.]*)$/, "-minia$1")}`,
        width: photo.width,
        height: photo.height,
        lexoRank: photo.lexoRank,
        description: photo.description ?? null,
        author: photo.author ?? null,
        license: photo.license,
        tags: photo.tags || [],
      };
    })
    .filter((p) => p !== null);

  // Une URL filtrée sans aucune photo à afficher est une page introuvable.
  if (tagsParam && images.length === 0) {
    notFound();
  }

  return {
    images,
    version,
  };
};
