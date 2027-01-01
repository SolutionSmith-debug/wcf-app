import { useState } from "react";
import { weekdayOf } from "../../lib/booking";
import { calendarError, schedulesApi } from "../../lib/calendar-api";
import { addDays, todayEt } from "../../lib/format";
import type { Schedules } from "../../lib/schedule";
import { useData } from "../../lib/useData";

/** How far ahead the staff tabs look: a year, so a yearly meeting and next year's days off are there too. */
const AHEAD = 365;
/** From this week's Monday, so Team hours has the whole week. */
const useYear = (): [string, string] => useState((): [string, string] => { const t = todayEt(); return [addDays(t, 1 - weekdayOf(t)), addDays(t, AHEAD)]; })[0];

/** Hours, time away and meetings from this week on, and one way to change them: press runs a change, then reads it all again. */
export function useSchedules(): {
  d: Schedules | null; err: string | null; retry: (() => void) | null; busy: boolean; said: string | null; bad: string | null;
  press: (work: () => Promise<unknown>, text: string) => Promise<boolean>; clear: () => void;
} {
  const [from, to] = useYear(), r = useData(() => schedulesApi.all(from, to), `schedules-${from}`, { keep: true, text: calendarError });
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null), [bad, setBad] = useState<string | null>(null);
  const press = async (work: () => Promise<unknown>, text: string) => {
    setBusy(true);
    setBad(null);
    setSaid(null);
    try {
      await work();
      setSaid(text);
      r.reload();
      return true;
    } catch (x) {
      setBad(calendarError(x));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { d: r.data, err: r.err, retry: r.retry, busy, said, bad, press, clear: () => { setSaid(null); setBad(null); } };
}
