import { Component, type ReactNode } from "react";
import { CrisisLine } from "./CrisisLine";

/**
 * What a person sees when a page can't be shown: its file didn't download (a weak signal, or the app was updated while
 * the page sat open), or it broke. Without this the screen goes blank. Going to another address tries again. The crisis
 * line stays, because members meet this screen too. It never shows the error itself.
 */
export class PageGuard extends Component<{ at: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(before: { at: string }) {
    if (this.state.failed && before.at !== this.props.at) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <DidntOpen title="This page didn't open" text="The app may have just been updated, or the internet connection dropped. Press Try again. If it keeps happening, let WCF know." onRetry={() => location.reload()} />;
  }
}

/** The whole screen when nothing can be shown. Says what to do, and never why. */
export function DidntOpen({ title, text, onRetry }: { title: string; text: string; onRetry: () => void }) {
  return (
    <>
      <CrisisLine />
      <main className="login" id="main">
        <div className="login-card">
          <img className="login-lock" src="/lockup-white.png" alt="Warriors Choice Foundation" width="220" height="138" />
          <div className="redbar" aria-hidden="true" />
          <h1 className="no-dot">{title}</h1>
          <p role="alert">{text}</p>
          <button type="button" className="btn-red block" onClick={onRetry}>Try again</button>
        </div>
      </main>
    </>
  );
}

/** The app couldn't check who is signed in. Not the sign-in page: they may still be signed in, and signing in again wouldn't help. */
export function CantCheck({ onRetry }: { onRetry: () => void }) {
  return <DidntOpen title="We can't open the app right now" text="You haven't been signed out. Wait a minute, then try again." onRetry={onRetry} />;
}
