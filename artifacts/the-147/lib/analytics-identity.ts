export function createAnalyticsIdentity(store: {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}, createId: () => string) {
  const key = "the147.analytics.anonymous_id";
  let anonymousIdPromise: Promise<string> | null = null;
  let resetting = false;
  let generation = 0;
  return {
    async get(): Promise<string | null> {
      if (resetting) return null;
      const started = generation;
      anonymousIdPromise ??= store.getItem(key).then(async stored => {
        if (stored) return stored;
        const id = createId();
        await store.setItem(key, id);
        return id;
      }).catch(() => createId());
      const id = await anonymousIdPromise;
      return resetting || started !== generation ? null : id;
    },
    async clear() {
      resetting = true;
      generation++;
      try {
        // Drain pending writes before deleting, so they cannot restore the old ID.
        await anonymousIdPromise;
        anonymousIdPromise = null;
        await store.removeItem(key);
      } finally {
        anonymousIdPromise = null;
        resetting = false;
      }
    },
  };
}
