// Deployment settings. Public by design: contains no secrets (LIFF ID and web-app URL are not credentials;
// the backend checks the LINE token and the staff registry on every call).
window.GV_CONFIG = {
  CLIENT_VERSION: '0.1.1',
  LIFF_ID: 'REPLACE_WITH_NEW_LIFF_ID',          // LINE Developers > channel 2011743278 > LIFF > new app
  API_URL: 'REPLACE_WITH_APPS_SCRIPT_WEBAPP_URL', // Apps Script > Deploy > Web app URL (ends with /exec)
  REQUEST_TIMEOUT_MS: 30000
};
