/** Runs `work` now and every `intervalMs`, never twice at once; returns a stop function. */
export function repeat(work: () => Promise<void>, intervalMs: number, onError: (error: unknown) => void): () => void {
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    work()
      .catch(onError)
      .finally(() => (running = false));
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
  return () => clearInterval(timer);
}
