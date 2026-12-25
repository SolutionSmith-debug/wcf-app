import { useEffect, useRef, useState } from "react";
import { planApi, planErrorText, planFileUrl } from "../../lib/event-plan-api";
import type { EventPlan } from "../../lib/event-plan";
import { useData } from "../../lib/useData";
import { useEventPhotos } from "./EventTabs";
import { readyFile, type Holder } from "./PlanParts";

export interface Tools extends Holder { p: EventPlan; id: string; photos: Set<string> }

/** Runs one change at a time and says how it went. quiet: the page keeps its place (the door list, with a line waiting). */
export function useRun(quiet = false) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), said = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (msg && !quiet) said.current?.focus(); }, [msg]);
  const run = async (work: () => Promise<unknown>, text: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setMsg(null);
    try {
      await work();
      setMsg({ ok: true, text });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: planErrorText(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const status = (
    <>
      <div role="status" aria-live="polite">{msg?.ok && <p ref={said} tabIndex={-1} className="notice-ok">{msg.text}</p>}</div>
      {msg && !msg.ok && <p ref={said} tabIndex={-1} className="error" role="alert">{msg.text}</p>}
    </>
  );
  return { busy, run, status, clear: () => setMsg(null) };
}

/** Adds files one by one through add(), which shows the page as it stands after each. */
export async function addFiles(files: File[], cost: string | undefined, add: (f: { blob: Blob; name: string }) => Promise<void>): Promise<void> {
  for (const f of files) await add(await readyFile(f, cost === undefined));
}
export const addedText = (files: File[], cost?: string) => (cost ? "Receipt added." : files.length === 1 ? "Picture added." : `${files.length} pictures added.`);

/** One event's plan, and the ways to change it. t is null until it has loaded. */
export function usePlan(id: string, quiet = false) {
  const { data, err, retry } = useData(() => planApi.plan(id), id, { text: planErrorText });
  const [p, setP] = useState<EventPlan | null>(null);
  const photos = useEventPhotos(id), { busy, run, status, clear } = useRun(quiet);
  useEffect(() => { setP(data); }, [data]);
  const t: Tools | null = p && {
    p, id, photos, busy, categories: p.categories, costs: p.costs, fileUrl: (f) => planFileUrl(id, f),
    save: async (s) => { clear(); const now = await planApi.save(id, s); setP(now); return now.costs; },
    tap: (s, text) => void run(async () => setP(await planApi.save(id, s)), text),
    drop: (what, row, text) => void run(async () => setP(await planApi.remove(id, what, row)), text),
    attach: (files, cost) => run(() => addFiles(files, cost, async (f) => setP(await planApi.addFile(id, f.blob, f.name, cost))), addedText(files, cost)),
  };
  return { t, err, retry, status, clear };
}
