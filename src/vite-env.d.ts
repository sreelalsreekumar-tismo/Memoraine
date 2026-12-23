/// <reference types="vite/client" />
declare module '*/schema.cjs' { export const migrate: (db: any) => void }
declare module '*/backup-core.cjs' { export const exportEntries: (db: any) => { rel: string; text: string }[]; export const importEntries: (db: any, entries: { rel: string; text: string }[]) => number }
declare module 'sql.js/dist/sql-wasm.js' { const init: (o?: any) => Promise<any>; export default init; }
