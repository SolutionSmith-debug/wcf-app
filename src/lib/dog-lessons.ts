/** The 3D dog's lessons, shared by the Worker (worker/dog-lessons.ts) and the staff and handler pages. */
export interface DogStep { title: string; text: string; note: string | null; sources: string[] }
/** steps: the same words the 3D dog shows, so the lesson can be read (or read aloud) without it. */
export interface DogLesson { id: string; title: string; steps: DogStep[] }
/** ready false: this copy of the app was put online without the 3D files. */
export interface DogLessons { ready: boolean; lessons: DogLesson[] }
