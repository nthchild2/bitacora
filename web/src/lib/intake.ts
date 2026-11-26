export const GONE = 'Could not reach the intake helper (npm run dev).';
/** A message for a failed answer; the helper's own {error} always wins over these. */
export function failure(status: number, body: { error?: string }): string {
  if (body.error) return body.error;
  if (status === 404) return 'This review expired. Choose the file again.';
  if (status === 409) return 'Another report or document is being added. Try again in a moment.';
  if (status >= 500) return GONE; // the dev proxy answers a stopped helper with a bare 5xx
  return `The helper answered ${status}.`;
}

/** A call to the local intake helper; a failure carries a plain-sentence {error}. */
export async function post(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; body: any }> {
  try {
    const res = await fetch(url, { method: 'POST', ...init });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body: res.ok ? body : { ...body, error: failure(res.status, body) } };
  } catch {
    return { ok: false, status: 0, body: { error: GONE } };
  }
}
