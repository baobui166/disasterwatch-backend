// GET a JSON document from an outside source, with a timeout and a few retries.
// Retries only what may pass on a second try (network errors, timeouts, 5xx);
// a 4xx is our request's fault and fails at once.

export class HttpStatusError extends Error {
  status: number;

  constructor(status: number, url: string) {
    super(`HTTP ${status} ${url}`);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

interface FetchJsonOptions {
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isRetryable = (error: unknown) => !(error instanceof HttpStatusError) || error.status >= 500;

export async function fetchJson<T = unknown>(
  url: string,
  { timeoutMs = 20_000, retries = 2, retryDelayMs = 1_000 }: FetchJsonOptions = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new HttpStatusError(res.status, url);
      const text = await res.text();
      return (text.trim() === "" ? null : JSON.parse(text)) as T;
    } catch (error) {
      if (attempt >= retries || !isRetryable(error)) throw error;
      await wait(retryDelayMs * 2 ** attempt);
    }
  }
}
