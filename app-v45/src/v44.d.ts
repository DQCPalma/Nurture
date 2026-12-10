/// <reference types="vite/client" />

declare module '@v44/domain/schema.js' {
  const Domain: any;
  export default Domain;
}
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
declare module '@www/intelligence.js' {
  const Intelligence: any;
  export default Intelligence;
}
