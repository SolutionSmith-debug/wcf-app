/** The 3D dog's lessons, shared by the Worker (worker/dog-lessons.ts) and the staff and handler pages. */
export interface DogStep { title: string; text: string; note: string | null; sources: string[] }
/** steps: the same words the 3D dog shows, so the lesson can be read (or read aloud) without it. */
export interface DogLesson { id: string; title: string; steps: DogStep[] }
/**
 * ready false: this copy of the app was put online without the 3D files.
 * handlersToo: only on the staff list. True where handlers can see these drafts too (sample data or a test site).
 */
export interface DogLessons { ready: boolean; lessons: DogLesson[]; handlersToo?: boolean }

/** The handler's list in two groups, by the 3D files' lesson ids. One this list doesn't know shows under "More lessons". */
const GROUPS: { title: string; ids: string[] }[] = [
  { title: "First aid", ids: ["gdv", "cpr", "choking", "bleeding", "shock", "heat", "poison", "seizure", "transport"] },
  { title: "Know your dog", ids: ["vitals", "check", "movement", "fitness", "weight", "senses"] },
];
export function lessonGroups(lessons: DogLesson[]): { title: string; lessons: DogLesson[] }[] {
  const known = new Set(GROUPS.flatMap((g) => g.ids));
  return [
    ...GROUPS.map((g) => ({ title: g.title, lessons: g.ids.flatMap((id) => lessons.filter((l) => l.id === id)) })),
    { title: "More lessons", lessons: lessons.filter((l) => !known.has(l.id)) },
  ].filter((g) => g.lessons.length > 0);
}
