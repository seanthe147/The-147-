/** FIFO limiter. A finite queue prevents expensive authentication work from
 * consuming unbounded memory while preserving capacity in Node's worker pool. */
export function createLimiter(concurrency: number, maxQueue = Infinity) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function limit<T>(work: () => Promise<T>): Promise<T> {
    if (active >= concurrency) {
      if (waiting.length >= maxQueue) {
        const error = new Error("Authentication busy; please retry shortly");
        Object.assign(error, { status: 503, statusCode: 503 });
        throw error;
      }
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      active++;
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next(); // Transfer this slot rather than allowing queue jumping.
      else active--;
    }
  };
}

export async function mapConcurrent<T, R>(
  values: readonly T[],
  concurrency: number,
  work: (value: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(values.length);
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (index < values.length) {
      const current = index++;
      results[current] = await work(values[current], current);
    }
  }));
  return results;
}
