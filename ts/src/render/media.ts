/** What a renderer needs to know about a file. Everything but `url` is optional use. */
export type ResolvedMedia = {
  url: string;
  filename: string;
  /** In bytes. */
  size?: number;
  mime?: string;
  /** In pixels, when the library knows it. */
  width?: number;
  height?: number;
  /** The library's own title. The block's wins. */
  title?: string;
};
