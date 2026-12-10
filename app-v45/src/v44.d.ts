/// <reference types="vite/client" />

declare module '@v44/persistence/localAdapter.js' {
  const Persistence: any;
  export default Persistence;
}
declare module '@v44/sync/incrementalSync.js' {
  const IncrementalSync: any;
  export default IncrementalSync;
}
declare module '@v44/cloud/supabaseAdapter.js' {
  const SupabaseCloud: any;
  export default SupabaseCloud;
}
