/** The 3D dog's lessons, shared by the Worker (worker/dog-lessons.ts) and the staff page. */
export interface DogLesson { id: string; title: string; steps: number | null }
/** ready false: this copy of the app was put online without the 3D files. */
export interface DogLessons { ready: boolean; lessons: DogLesson[] }
