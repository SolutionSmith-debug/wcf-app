/** Vite: a file's text. Tests read Apex source to check the app and Salesforce agree. */
declare module "*?raw" {
  const text: string;
  export default text;
}
/** Vite: the files matching a pattern, by path: only the paths, or with each file's text. */
interface ImportMeta {
  glob(pattern: string): Record<string, () => Promise<unknown>>;
  glob(pattern: string, how: { query: "?raw"; import: "default"; eager: true }): Record<string, string>;
}
