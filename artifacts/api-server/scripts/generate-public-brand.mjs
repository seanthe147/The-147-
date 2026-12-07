// Small, checked-in web assets derived from the existing approved venue logo.
// Run from any directory: node artifacts/api-server/scripts/generate-public-brand.mjs
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../../the-147/assets/images/favicon.png", import.meta.url));
const output = fileURLToPath(new URL("../../the-147/public/assets/brand/", import.meta.url));
await mkdir(output, { recursive: true });
await sharp(source).resize(192, 192).png().toFile(`${output}/favicon.png`);
// Centre-crop only the blank blue margins; retain the complete venue wordmark.
await sharp(source).resize(1200, 630, { fit: "cover", position: "centre" })
  .flatten({ background: "#0845a6" }).jpeg({ quality: 90 }).toFile(`${output}/social-card.jpg`);
