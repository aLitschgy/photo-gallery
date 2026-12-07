import type { Tag } from "./tag";

export interface GalleryImage {
  src: string;
  width: number;
  height: number;
  lexoRank: string;
  description?: string | null;
  author?: string | null;
  license?: string;
  thumb?: string;
  tags?: Tag[];
}
