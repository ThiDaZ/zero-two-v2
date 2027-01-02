/**
 * Wraps a job so it never overlaps itself. Asking while it runs makes it run once more
 * afterwards, so work that arrived in between isn't missed.
 */
export function oneAtATime(run: () => Promise<void>, onError: (err: unknown) => void): () => Promise<void> {
  let current: Promise<void> | null = null;
  let again = false;
  return () => {
    if (current) {
      again = true;
      return current;
    }
    current = (async () => {
      do {
        again = false;
        await run().catch(onError);
      } while (again);
    })().finally(() => (current = null));
    return current;
  };
}
