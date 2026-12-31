// The two switches of booking a time with WCF. Apart from the routes, so member.ts can ask without loading them.
import { useMock } from "./data";
import type { Env } from "./types";

export const bookingOpen = (env: Env, url: string): boolean => env.MEMBER_BOOKING === "1" || useMock(env, url);
/** Emails about bookings go to real people, so they have a switch of their own: only with Seth's yes. */
export const bookingMail = (env: Env): boolean => env.BOOKING_MAIL === "1";
