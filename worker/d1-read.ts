// The sign-in database answers one question at a time, about 700 a second (measured Dec 24 2026). When more arrive at once it
// turns some away, and a page that would have loaded a moment later shows an error instead. So a read waits a little and asks again.

const WAITS_MS = [80, 200, 450, 900];
/** Cloudflare's words for "too busy" and "the connection was lost": trouble that passes. Anything else is a real error. */
const PASSES = /overloaded|queued|network connection lost|storage caused object to be reset|reset because its code was updated|internal error in D1/i;

/** For a read only, never a write: the answer to a write can be lost after it was saved. */
export async function readAgain<T>(read: () => Promise<T>, waits: readonly number[] = WAITS_MS): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await read();
    } catch (e) {
      if (i >= waits.length || !PASSES.test(e instanceof Error ? e.message : String(e))) throw e;
      // Never all at the same moment again: each waits its own time.
      await new Promise((r) => setTimeout(r, waits[i] * (0.5 + Math.random())));
    }
  }
}
