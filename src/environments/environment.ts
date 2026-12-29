// The live database: the same Supabase project as V13 (jfm-platform). V14 uses its own tables there and never touches
// V13's records table or V13's storage. The anon key is safe in the app:
// the database's row level security decides what each person can see.
// Leave them empty to run the built in demo with fictional data and no database.
export const environment = {
  /** The company this site belongs to, before anyone signs in. scripts/brand.mjs sets it for each company. */
  companyShort: 'JFM',
  supabaseUrl: 'https://tqghdbizpcllafwxtayv.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRxZ2hkYml6cGNsbGFmd3h0YXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ4NTQ2OTgsImV4cCI6MjExMDQzMDY5OH0.gaHeSqpAtit59H-jsKz_q38u2UuCo56gJuM4iC4p5iU',
  /** Microsoft app (client) ID for reading Outlook. The same app as V13; add this site's address as a redirect URI in Azure. */
  outlookClientId: 'b312ba3f-e932-4cce-9976-e1b10f1c5c30',
};
