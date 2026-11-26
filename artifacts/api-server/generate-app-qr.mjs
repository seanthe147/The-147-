import QRCode from "qrcode";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// The first-party URL is permanent. Update store destinations in the handler,
// never replace this URL after the QR code has been printed.
const url = "https://the147bradford.replit.app/api/download";
const directory = new URL("./src/templates/download/", import.meta.url);
await mkdir(directory, { recursive: true });
const options = { errorCorrectionLevel: "H", margin: 4, scale: 48, color: { dark: "#000000", light: "#ffffff" } };
await QRCode.toFile(fileURLToPath(new URL("the-147-app-qr.png", directory)), url, options);
await writeFile(new URL("the-147-app-qr.svg", directory), await QRCode.toString(url, { ...options, type: "svg" }));
console.log("Generated printable PNG and SVG:", url);
