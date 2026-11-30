import { copyFile, mkdir } from "node:fs/promises";

await mkdir("public/fonts", { recursive: true });
await copyFile(
  "node_modules/@fontsource-variable/noto-serif-bengali/files/noto-serif-bengali-bengali-wght-normal.woff2",
  "public/fonts/noto-serif-bengali.woff2",
);
await copyFile(
  "node_modules/@fontsource-variable/noto-serif-bengali/LICENSE",
  "public/fonts/OFL-Noto-Serif-Bengali.txt",
);
