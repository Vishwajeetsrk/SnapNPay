import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { mobileApi } from '../../src/api/client';
import { SnapNPayLogo } from '../../src/components/BrandMark';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';
import { clearSessionToken, getSessionToken } from '../../src/services/secureSession';

export default function SplashScreen() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    (async () => {
      const token = await getSessionToken();
      if (!token) {
        if (active) router.replace('/(auth)/onboarding');
        return;
      }
      try {
        await mobileApi.getBootstrap(4500);
        if (active) router.replace('/(tabs)');
      } catch {
        await clearSessionToken();
        if (active) router.replace('/(auth)/login');
      }
    })();
    return () => { active = false; };
  }, [router]);

  return (
    <View style={styles.root}>
      <SnapNPayLogo size={76} />
      <Text style={styles.title}>SnapNPay</Text>
      <Text style={styles.sub}>Guardians of Dreams • godreams.org</Text>
      <ActivityIndicator size="large" color={T.primary} style={{ marginTop: 22 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { fontSize: 28, fontWeight: '800', color: T.deepGreen, marginTop: 14, letterSpacing: -0.4 },
  sub: { fontSize: 14, fontWeight: '600', color: T.secondary, marginTop: 4 },
});
