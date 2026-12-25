// Rules of the board pages that can be checked without a browser.

/**
 * What the Secretary's "how the notice went out, or an access problem" form sends for one recipient. How the notice went out
 * is one line for the whole review, so saving one person's access problem must not wipe it: left empty, that line isn't sent
 * at all and what is recorded stays. An empty access problem is still sent, because that is how one is cleared.
 */
export function recipientBody(b: Record<string, unknown>): Record<string, unknown> {
  const { channel, ...rest } = b;
  return channel === null || channel === undefined || channel === "" ? rest : b;
}
