export const LOCAL_FILE_INDEX = "@the147_local_files";

export function createLocalFiles(deps: {
  readIndex(): Promise<string | null>;
  writeIndex(value: string): Promise<void>;
  removeIndex(): Promise<void>;
  isOwned(path: string): boolean;
  deleteFile(path: string): Promise<void>;
  clearOwnedDirectories(): Promise<void>;
}) {
  // Serialize index updates so two picker/download operations cannot lose a path.
  let queue = Promise.resolve();
  function serial<T>(action: () => Promise<T>): Promise<T> {
    const result = queue.then(action);
    queue = result.then(() => {}, () => {});
    return result;
  }
  async function read(): Promise<string[]> {
    const raw = await deps.readIndex();
    if (!raw) return [];
    const paths: unknown = JSON.parse(raw);
    if (!Array.isArray(paths) || paths.some(path => typeof path !== "string")) {
      throw new Error("The local file record is damaged. File removal could not be verified.");
    }
    return paths;
  }
  return {
    track(path: string) {
      return serial(async () => {
        if (!deps.isOwned(path)) throw new Error("Cannot track a file outside app-owned storage.");
        const paths = await read();
        await deps.writeIndex(JSON.stringify([...new Set([...paths, path])]));
      });
    },
    clear() {
      return serial(async () => {
        const paths = await read();
        for (const path of paths) {
          if (!deps.isOwned(path)) throw new Error("Unsafe local file path; cleanup was stopped.");
          await deps.deleteFile(path);
        }
        await deps.clearOwnedDirectories();
        // Keep the index on any error so a retry can finish.
        await deps.removeIndex();
      });
    },
  };
}
