// Vercel Function (Node.js 22 runtime) serving the whole ZipShift API at /api/*.
//
// vercel.json rewrites /api/<rest> here as /api?__path=<rest>. The handler itself lives in
// server/vercel.ts; `pnpm run build:api` bundles it (with server/index.ts and its JSON data)
// into dist/api/zipshift-api.mjs during the Vercel build, because the TypeScript sources use
// extensionless and JSON imports that Node's ESM loader cannot run directly.
export { default } from '../dist/api/zipshift-api.mjs';
