module.exports = ({ config }) => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '';
  const iosClientPrefix = iosClientId.replace(/\.apps\.googleusercontent\.com$/i, '').trim();
  const iosUrlScheme = iosClientPrefix
    ? `com.googleusercontent.apps.${iosClientPrefix}`
    : 'com.googleusercontent.apps.PLACEHOLDER_IOS_CLIENT_ID';

  const plugins = (config.plugins || []).map((entry) => {
    if (Array.isArray(entry) && entry[0] === '@react-native-google-signin/google-signin') {
      return [
        '@react-native-google-signin/google-signin',
        { ...(entry[1] || {}), iosUrlScheme }
      ];
    }
    return entry;
  });

  const extra = { ...(config.extra || {}) };
  if (process.env.EAS_PROJECT_ID) {
    extra.eas = { ...(extra.eas || {}), projectId: process.env.EAS_PROJECT_ID };
  }

  return {
    ...config,
    ...(process.env.EXPO_OWNER ? { owner: process.env.EXPO_OWNER } : {}),
    plugins,
    extra
  };
};
