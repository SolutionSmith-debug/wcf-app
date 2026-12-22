/** Vite: a file's text. Tests read Apex source to check the app and Salesforce agree. */
declare module "*?raw" {
  const text: string;
  export default text;
}
/** Vite: the files matching a pattern, by path. Only the paths are used. */
interface ImportMeta {
  glob(pattern: string): Record<string, () => Promise<unknown>>;
}
