// Small fetch wrapper: browser-like headers, timeout, and retry on network errors / 5xx / 429.

export const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

class HttpError extends Error {
  constructor(message, retry) {
    super(message);
    this.retry = retry;
  }
}

/**
 * GET a URL and return its body as text (or parsed JSON with `json: true`).
 * Throws with a short, readable message on failure.
 */
export async function get(url, { headers = {}, timeout = 20_000, retries = 1, json = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8', ...headers },
        signal: AbortSignal.timeout(timeout),
      });
      // When Douban suspects a bot it redirects to a captcha page on sec.douban.com.
      if (new URL(res.url).hostname === 'sec.douban.com') {
        throw new HttpError('blocked by Douban (redirected to sec.douban.com)', false);
      }
      if (!res.ok) throw new HttpError(`HTTP ${res.status}`, res.status >= 500 || res.status === 429);
      const body = await res.text();
      if (!json) return body;
      try {
        return JSON.parse(body);
      } catch {
        throw new HttpError(`response is not JSON: ${body.slice(0, 80)}`, false);
      }
    } catch (err) {
      const retryable = !(err instanceof HttpError) || err.retry;
      if (attempt >= retries || !retryable) throw err;
      await new Promise((resolve) => setTimeout(resolve, 3_000 * (attempt + 1)));
    }
  }
}

/** One-line description of a fetch/parse error. */
export function describeError(err) {
  if (err?.name === 'TimeoutError') return 'timed out';
  const cause = err?.cause?.code ?? err?.cause?.message;
  return cause ? `${err.message} (${cause})` : String(err?.message ?? err);
}
