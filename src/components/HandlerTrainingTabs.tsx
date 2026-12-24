import { PageTabs } from "./PageTabs";

/** Handler training's views, for trainers. */
export function HandlerTrainingTabs({ on }: { on: "modules" | "sessions" }) {
  return (
    <PageTabs label="Handler training" tabs={[
      { href: "/training", label: "Modules and quizzes", on: on === "modules" },
      { href: "/training/one-on-one", label: "One-on-one sessions", on: on === "sessions" },
    ]} />
  );
}
