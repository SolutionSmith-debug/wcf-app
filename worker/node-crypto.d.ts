// The one Node.js API the Worker uses (compatibility flag nodejs_compat). Declared here so the
// rest of Node's globals stay out of the Worker's types.
declare module "node:crypto" {
  export function scrypt(
    password: string | ArrayBufferView,
    salt: string | ArrayBufferView,
    keylen: number,
    options: { N: number; r: number; p: number; maxmem?: number },
    callback: (err: Error | null, key: Uint8Array) => void,
  ): void;
}
