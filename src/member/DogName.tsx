// A handler changes the name of a dog placed with them, on My dog (Seth, Dec 30 2026: "Handlers need the ability to edit the dog
// that is placed with them's name"). It is the dog's own record, so the new name shows everywhere; WCF keeps the name before.

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DOG_NAME_MAX, dogNameFrom, type HandlerDog } from "../lib/handler";
import { ApiError } from "../lib/api";
import { memberApi, memberError } from "./api";
import { useAction } from "./parts";

/** children: the dog's picture and name, given the button that opens the form. */
export function DogName({ dog, onSaved, children }: { dog: HandlerDog; onSaved: (name: string) => void; children: (button: ReactNode) => ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false), [text, setText] = useState("");
  /** The name just saved, until the form is opened again. */
  const [saved, setSaved] = useState<string | null>(null);
  const { busy, msg, setMsg, run } = useAction(memberError);
  const box = useRef<HTMLInputElement>(null), button = useRef<HTMLButtonElement>(null), done = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  useEffect(() => { if (saved) done.current?.focus(); }, [saved]);
  const show = (on: boolean) => { setMsg(null); setSaved(null); setText(dog.name); setOpen(on); };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const name = dogNameFrom(text);
    if (!name) { setMsg({ ok: false, text: memberError(new ApiError(400, "bad_dog_name")) }); box.current?.focus(); return; }
    void run(async () => {
      if (name !== dog.name) onSaved((await memberApi.renameDog(dog.ref, name)).name);
      setOpen(false);
      setSaved(name);
    });
  };
  return (
    <div className="dog-photo">
      {children(<button ref={button} type="button" className="link-btn" aria-expanded={open} aria-controls={open ? id : undefined} disabled={busy} onClick={() => show(!open)}>Change name<span className="sr-only"> of {dog.name}</span></button>)}
      {saved === dog.name && !open && <p className="hint" role="status" tabIndex={-1} ref={done}>Name saved.</p>}
      {open && (
        <form className="panel stack" id={id} aria-label={`Name of ${dog.name}`} onSubmit={save} noValidate>
          <div className="field">
            <label htmlFor={`${id}-n`}>Your dog&rsquo;s name</label>
            <p className="hint" id={`${id}-h`}>It changes everywhere in the app and on your dog&rsquo;s record at WCF, which keeps the old name too. Your vet, your county and the microchip company need to hear it from you.</p>
            {msg && <p className="field-error" id={`${id}-e`} role="alert">{msg.text}</p>}
            <input ref={box} id={`${id}-n`} type="text" autoComplete="off" maxLength={DOG_NAME_MAX} value={text} disabled={busy} aria-required="true" aria-invalid={msg ? true : undefined}
              aria-describedby={msg ? `${id}-h ${id}-e` : `${id}-h`} onChange={(e) => { setMsg(null); setText(e.target.value); }} />
          </div>
          <div className="row-actions">
            <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save name"}</button>
            <button type="button" className="link-btn" disabled={busy} onClick={() => { show(false); button.current?.focus(); }}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
