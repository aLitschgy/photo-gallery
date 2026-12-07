import type { Tag } from "./tag";

export interface Photo {
  filename: string;
  width: number;
  height: number;
  lexoRank: string;
  description?: string | null;
  author?: string | null;
  license?: string;
  tags?: Tag[];
}
