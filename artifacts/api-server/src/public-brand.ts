import express, { type Express } from "express";

/** Public, unauthenticated assets shared with the Expo web export/OTA server. */
export function registerPublicBrandAssets(app: Express, directory: string) {
  app.use("/assets/brand", express.static(directory, { maxAge: "1d", index: false }));
}
