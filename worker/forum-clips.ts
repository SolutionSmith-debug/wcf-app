// Videos on posts from WCF in the member community: what their files are called in the app's storage (R2, forum-video.ts).
// The key says nothing about what a video shows. Only Salesforce knows which post it is on.

const KEY = /^community\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const newClipKey = (): string => `community/${crypto.randomUUID()}`;
export const isClipKey = (x: unknown): x is string => typeof x === "string" && KEY.test(x);
export const CLIP_NAME = "wcf-video";
