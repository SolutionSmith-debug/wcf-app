// Made-up commands, levels and one invented lesson for the Practice log on localhost (DEV_MOCK=1). WCF's own lesson text
// is only in Salesforce, never here.

export const SAMPLE_COMMANDS: {
  skill: string; lesson: boolean; module: number | null; part: number | null;
  about?: string; videoId?: string; videoTitle?: string; videoBy?: string; approved?: boolean;
}[] = [
  { skill: "Sit", lesson: true, module: 1, part: 2 },
  { skill: "Recall", lesson: false, module: 1, part: 2, about: "Sample text. Your dog comes to you when you call.", videoId: "SAMPLEVIDE0", videoTitle: "Sample video: coming when called", videoBy: "Sample Trainer" },
  { skill: "Heel", lesson: false, module: null, part: null, about: "Sample text. Your dog walks beside you.", approved: true },
];

/** Command, percent, days since it was set. */
export const SAMPLE_LEVELS: [string, number, number][] = [["Sit", 100, 4], ["Heel", 60, 1], ["Settle", 80, 1], ["Recall", 45, 3]];

export const SAMPLE_LESSON = JSON.stringify({ v: 1, steps: [
  { slide: 1, kicker: "Sample lesson", title: "Sit", lines: [{ t: "Sample slide. What sit looks like" }], notes: [{ k: "p", t: "Sample text. This lesson is invented." }] },
  { slide: 2, kicker: "Sample lesson", title: "A few at a time", lines: [{ t: "Ask once." }, { t: "Wait." }, { t: "Reward right away." }],
    notes: [{ k: "ol", items: ["Sample step one.", "Sample step two.", "Sample step three."] }] },
] });
