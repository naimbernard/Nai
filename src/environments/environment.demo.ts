// Demo build (Plan C and the preview inside Claude): no database, fictional data on this device only.
export const environment = {
  /** The company this site belongs to, before anyone signs in. scripts/brand.mjs sets it for each company. */
  companyShort: 'JFM',
  supabaseUrl: '',
  supabaseAnonKey: '',
  /** Microsoft app (client) ID for reading Outlook. The same app as V13; add this site's address as a redirect URI in Azure. */
  outlookClientId: 'b312ba3f-e932-4cce-9976-e1b10f1c5c30',
};
