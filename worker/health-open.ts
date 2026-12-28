// Whether the two health pages with a switch are in the app here. Apart from their routes, so member.ts can ask without loading them.
import { useMock } from "./data";
import type { Env } from "./types";

export const labsOpen = (env: Env, url: string): boolean => env.MEMBER_LABS === "1" || useMock(env, url);
export const foodOpen = (env: Env, url: string): boolean => env.DOG_FOOD === "1" || useMock(env, url);
