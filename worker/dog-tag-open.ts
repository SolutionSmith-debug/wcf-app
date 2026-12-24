import { useMock } from "./data";
import type { Env } from "./types";

/** Off = nobody can make a page, and a scanned patch says the page isn't there. Apart from dog-tag.ts, which needs member.ts. */
export const tagOpen = (env: Env, url: string): boolean => useMock(env, url) || env.DOG_EMERGENCY === "1";
