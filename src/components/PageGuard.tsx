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
    return (
      <>
        <CrisisLine />
        <main className="login" id="main">
          <div className="login-card">
            <img className="login-lock" src="/lockup-white.png" alt="Warriors Choice Foundation" width="220" height="138" />
            <div className="redbar" aria-hidden="true" />
            <h1 className="no-dot">This page didn't open</h1>
            <p role="alert">Check your internet connection, then try again. If it keeps happening, let WCF know.</p>
            <button type="button" className="btn-red block" onClick={() => location.reload()}>Try again</button>
          </div>
        </main>
      </>
    );
  }
}
