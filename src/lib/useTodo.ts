import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "./api";
import type { TodoData, TodoShop } from "./todo";

/** Everything waiting on this person. Shop orders come from the website, so they arrive on their own and never hold up the rest. */
export function useTodo(): { data: TodoData | null; shop: TodoShop | null; shopWait: boolean; err: string | null; reload: () => void } {
  const [data, setData] = useState<TodoData | null>(null);
  const [shop, setShop] = useState<TodoShop | null>(null);
  const [shopWait, setShopWait] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = useRef(0);

  // A reload keeps what is on screen until the new list is in; an answer to an older request is dropped.
  const reload = useCallback(() => {
    const mine = ++run.current;
    const live = () => run.current === mine;
    setErr(null);
    api.todo().then((d) => {
      if (!live()) return;
      setData(d);
      if (!d.shop) { setShop(null); setShopWait(false); return; }
      setShopWait(true);
      api.todoShop().catch((): TodoShop => ({ ok: false, items: [] })).then((s) => {
        if (!live()) return;
        setShop(s);
        setShopWait(false);
      });
    }).catch((e) => { if (live()) setErr(errorText(e)); });
  }, []);
  useEffect(() => {
    reload();
    return () => { run.current++; };
  }, [reload]);
  return { data, shop, shopWait, err, reload };
}
