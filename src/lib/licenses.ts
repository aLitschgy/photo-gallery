// Licences proposées pour les photos (identifiants SPDX quand ils existent)

export interface License {
  id: string;
  label: string;
  name: string;
  url: string | null;
}

export const DEFAULT_LICENSE = "CC-BY-NC-SA-4.0";

export const LICENSES: readonly License[] = [
  {
    id: "CC0-1.0",
    label: "CC0 1.0",
    name: "Domaine public (CC0 1.0)",
    url: "https://creativecommons.org/publicdomain/zero/1.0/deed.fr",
  },
  {
    id: "CC-BY-4.0",
    label: "CC BY 4.0",
    name: "Attribution 4.0 International",
    url: "https://creativecommons.org/licenses/by/4.0/deed.fr",
  },
  {
    id: "CC-BY-SA-4.0",
    label: "CC BY-SA 4.0",
    name: "Attribution - Partage dans les mêmes conditions 4.0 International",
    url: "https://creativecommons.org/licenses/by-sa/4.0/deed.fr",
  },
  {
    id: "CC-BY-ND-4.0",
    label: "CC BY-ND 4.0",
    name: "Attribution - Pas de modification 4.0 International",
    url: "https://creativecommons.org/licenses/by-nd/4.0/deed.fr",
  },
  {
    id: "CC-BY-NC-4.0",
    label: "CC BY-NC 4.0",
    name: "Attribution - Pas d'utilisation commerciale 4.0 International",
    url: "https://creativecommons.org/licenses/by-nc/4.0/deed.fr",
  },
  {
    id: "CC-BY-NC-SA-4.0",
    label: "CC BY-NC-SA 4.0",
    name: "Attribution - Pas d'utilisation commerciale - Partage dans les mêmes conditions 4.0 International",
    url: "https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr",
  },
  {
    id: "CC-BY-NC-ND-4.0",
    label: "CC BY-NC-ND 4.0",
    name: "Attribution - Pas d'utilisation commerciale - Pas de modification 4.0 International",
    url: "https://creativecommons.org/licenses/by-nc-nd/4.0/deed.fr",
  },
  {
    id: "ALL-RIGHTS-RESERVED",
    label: "© Tous droits réservés",
    name: "Tous droits réservés",
    url: null,
  },
];

export const DESCRIPTION_MAX_LENGTH = 2000;
export const AUTHOR_MAX_LENGTH = 200;

export function isValidLicense(id: string): boolean {
  return LICENSES.some((license) => license.id === id);
}

/** Retourne la licence correspondante, ou la licence par défaut si inconnue */
export function getLicense(id: string | null | undefined): License {
  return (
    LICENSES.find((license) => license.id === id) ??
    LICENSES.find((license) => license.id === DEFAULT_LICENSE)!
  );
}
