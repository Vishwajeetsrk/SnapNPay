const fs = require('node:fs');
const path = require('node:path');

const PUBLIC_ENV_ALLOWLIST = new Set([
  'EXPO_PUBLIC_ENVIRONMENT',
  'EXPO_PUBLIC_API_URL',
  'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
  'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID',
  'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
  'SNAPNPAY_ENVIRONMENT',
  'SNAPNPAY_API_URL',
  'SNAPNPAY_GOOGLE_WEB_CLIENT_ID',
  'SNAPNPAY_GOOGLE_ANDROID_CLIENT_ID',
  'SNAPNPAY_GOOGLE_IOS_CLIENT_ID',
]);

function loadPublicBuildEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!PUBLIC_ENV_ALLOWLIST.has(key)) continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadPublicBuildEnv();

module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    [
      'transform-inline-environment-variables',
      {
        include: Array.from(PUBLIC_ENV_ALLOWLIST),
      },
    ],
  ],
};
