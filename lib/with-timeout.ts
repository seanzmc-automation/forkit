export class TimeoutError extends Error {
  constructor() {
    super("This is taking too long. Check your connection and try again.");
    this.name = "TimeoutError";
  }
}

/**
 * Settles with `work`, or rejects after `ms`. Late results are ignored.
 * While `paused` returns true (a system dialog is in front) the wait restarts.
 */
export function withTimeout<T>(work: Promise<T>, ms: number, paused?: () => boolean): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const expired = new Promise<never>((_, reject) => {
    const wait = () => {
      timer = setTimeout(() => {
        if (paused?.()) wait();
        else reject(new TimeoutError());
      }, ms);
    };
    wait();
  });
  return Promise.race([work, expired]).finally(() => clearTimeout(timer));
}
