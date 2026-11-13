import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import { createLocalFiles, LOCAL_FILE_INDEX } from "./local-files-core";

const cache = FileSystem.cacheDirectory;
const documents = FileSystem.documentDirectory;
const hrDirectory = documents ? `${documents}the147-hr/` : null;

function within(path: string, directory: string | null): boolean {
  if (!directory || !path.startsWith(directory)) return false;
  try {
    const relative = decodeURIComponent(path.slice(directory.length));
    return !!relative && !relative.includes("\\") &&
      !relative.split("/").some(part => part === ".." || part === ".");
  } catch { return false; }
}

const files = createLocalFiles({
  readIndex: () => AsyncStorage.getItem(LOCAL_FILE_INDEX),
  writeIndex: value => AsyncStorage.setItem(LOCAL_FILE_INDEX, value),
  removeIndex: () => AsyncStorage.removeItem(LOCAL_FILE_INDEX),
  isOwned: path => within(path, cache) || within(path, hrDirectory),
  deleteFile: path => FileSystem.deleteAsync(path, { idempotent: true }),
  clearOwnedDirectories: async () => {
    // Cache belongs to this app, not the user's original picked documents.
    if (cache) {
      for (const name of await FileSystem.readDirectoryAsync(cache)) {
        await FileSystem.deleteAsync(`${cache}${name}`, { idempotent: true });
      }
    }
    if (hrDirectory) await FileSystem.deleteAsync(hrDirectory, { idempotent: true });
    // Older releases wrote downloads directly to Documents without an index.
    // Never erase unknown/user files, nor claim they were cleared.
    if (documents) {
      const remaining = await FileSystem.readDirectoryAsync(documents);
      for (const name of remaining) {
        const info = await FileSystem.getInfoAsync(`${documents}${name}`);
        if (info.exists && !info.isDirectory) {
          throw new Error("Older untracked files remain in app storage. Remove those local copies or reinstall the app to clear them; no server documents were deleted.");
        }
      }
    }
  },
});

export async function trackPickedFile(uri: string): Promise<void> {
  if (Platform.OS !== "web") await files.track(uri);
}

export async function saveLocalHrDocument(name: string, base64: string): Promise<string> {
  if (!hrDirectory) throw new Error("Local document storage is unavailable.");
  await FileSystem.makeDirectoryAsync(hrDirectory, { intermediates: true });
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const uri = `${hrDirectory}${Date.now()}-${Math.random().toString(36).slice(2)}-${safeName}`;
  await files.track(uri); // Record before writing so an interrupted write is covered.
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}

export async function clearLocalFiles(): Promise<void> {
  if (Platform.OS !== "web") await files.clear();
}
