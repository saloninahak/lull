/** wrangler bundles a .bin file as bytes (see "rules" in wrangler.jsonc) */
declare module '*.bin' {
  const bytes: ArrayBuffer;
  export default bytes;
}
