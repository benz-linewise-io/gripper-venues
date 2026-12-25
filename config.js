// Deployment settings. Public by design: contains no secrets (LIFF ID and web-app URL are not credentials;
// the backend checks the LINE token and the staff registry on every call).
window.GV_CONFIG = {
  CLIENT_VERSION: '0.7.18',
  LIFF_ID: '2011743278-PUti1Jks',               // LINE Developers > channel 2011743278 > LIFF > Gripper Venues
  API_URL: 'https://script.google.com/macros/s/AKfycbypLoyJd4j_DIbboU93b0PIWc9eoxwk6mcNF7AcwRphtjZGuY9URX5w-cCxgjYE_zGo/exec',
  REQUEST_TIMEOUT_MS: 30000
};
