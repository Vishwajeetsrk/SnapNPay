import React, { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mobileApi } from '../../src/api/client';
import { SnapNPayLogo } from '../../src/components/BrandMark';
import { GoogleSignInButton, PrimaryButton, StructuredErrorCard } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';
import {
  buildGoogleAuthConfig,
  configureNativeGoogleSignIn,
  formatAuthErrorForUser,
  isDevLoginAllowed,
  logDevAuthConfig,
  signInWithGoogleNative,
  type StructuredAuthError,
} from '../../src/services/authService';
import { saveSessionToken } from '../../src/services/secureSession';
import { isDevDiagnosticsAllowed } from '../../src/config/environment';

export default function LoginScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const devMode = useMemo(() => isDevLoginAllowed(), []);
  const showDevDiagnostics = useMemo(() => isDevDiagnosticsAllowed(), []);
  const authConfig = useMemo(() => buildGoogleAuthConfig(), []);

  const [devEmail, setDevEmail] = useState('');
  const [devExpanded, setDevExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<StructuredAuthError | null>(null);

  useEffect(() => {
    logDevAuthConfig(authConfig);
    configureNativeGoogleSignIn(authConfig);
  }, [authConfig]);

  async function handleGooglePress() {
    setAuthError(null);
    setLoading(true);
    try {
      const { idToken } = await signInWithGoogleNative(authConfig);
      const res = await mobileApi.login({ idToken });
      await saveSessionToken(res.token);
      qc.clear();
      router.replace('/(tabs)');
    } catch (err) {
      setAuthError(formatAuthErrorForUser(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleDevEmailLogin() {
    if (!devMode) return;
    setAuthError(null);
    if (!devEmail.trim()) {
      setAuthError({
        errorCode: 'SNP-AUTH-001',
        title: 'Developer Email Required',
        whatHappened: 'No email was entered for DEV login.',
        why: 'Developer login requires an active email record in the DEV user table.',
        whatYouCanDo: 'Enter a DEV test email or use Continue with Google above.',
        canRetry: true,
      });
      return;
    }
    setLoading(true);
    try {
      const res = await mobileApi.login({ email: devEmail.trim() });
      await saveSessionToken(res.token);
      qc.clear();
      router.replace('/(tabs)');
    } catch (err) {
      setAuthError(formatAuthErrorForUser(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <SnapNPayLogo size={64} />
            <Text style={styles.title}>SnapNPay</Text>
            <Text style={styles.subtitle}>Guardians of Dreams</Text>
            <Pressable onPress={() => Linking.openURL('https://godreams.org/')} accessibilityRole="link">
              <Text style={styles.websiteLink}>godreams.org</Text>
            </Pressable>
          </View>

          <Text style={styles.valueProp}>
            Submit expenses. Track reimbursements. Keep every receipt organized.
          </Text>

          <View style={styles.card}>
            {authConfig.isExpoGo ? (
              <View style={styles.expoGoNotice}>
                <Ionicons name="information-circle-outline" size={18} color="#92400E" />
                <Text style={styles.expoGoText}>
                  Expo Go previews the app UI cleanly, while Google Sign-In requires an EAS Development/Preview APK (Android) or IPA (iOS) built for org.godreams.snapnpay.
                </Text>
              </View>
            ) : null}

            <GoogleSignInButton
              label="Continue with Google"
              onPress={handleGooglePress}
              disabled={loading}
              loading={loading}
            />

              <Text style={styles.helper}>
                Only authorized accounts can access reimbursement data.
                {showDevDiagnostics ? ` • API: ${authConfig.apiBaseUrl}` : ''}
              </Text>

              {showDevDiagnostics ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/dev-diagnostics')}
                  style={{ marginTop: 10, alignItems: 'center' }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: T.primary, textDecorationLine: 'underline' }}>
                    Open DEV Network Diagnostics
                  </Text>
                </Pressable>
              ) : null}

            {authError ? <StructuredErrorCard error={authError} onRetry={handleGooglePress} /> : null}
          </View>

          {devMode ? (
            <View style={styles.devWrap}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setDevExpanded((v) => !v)}
                style={styles.devToggle}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="code-slash-outline" size={16} color={T.secondary} />
                  <Text style={styles.devToggleText}>Developer Login (DEV Builds Only)</Text>
                </View>
                <Ionicons name={devExpanded ? 'chevron-up' : 'chevron-down'} size={16} color={T.secondary} />
              </Pressable>

              {devExpanded ? (
                <View style={styles.devBody}>
                  <Text style={styles.devBanner}>Developer login is available only in DEV builds.</Text>
                  <TextInput
                    value={devEmail}
                    onChangeText={setDevEmail}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    placeholder="Enter authorized DEV user email"
                    style={styles.input}
                  />
                  <PrimaryButton
                    label="DEV Sign In"
                    iconName="terminal-outline"
                    variant="secondary"
                    onPress={handleDevEmailLogin}
                    loading={loading}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: T.warmSurface },
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 28,
  },
  headerBlock: {
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: T.deepGreen,
    marginTop: 12,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '700',
    color: T.secondary,
    marginTop: 2,
  },
  websiteLink: {
    fontSize: 12.5,
    fontWeight: '600',
    color: T.primary,
    marginTop: 3,
    textDecorationLine: 'underline',
  },
  valueProp: {
    fontSize: 14.5,
    lineHeight: 21,
    color: T.muted,
    textAlign: 'center',
    marginBottom: 22,
    paddingHorizontal: 8,
  },
  card: {
    backgroundColor: T.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: T.border,
    padding: 18,
    shadowColor: '#174422',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 2,
  },
  helper: {
    fontSize: 12.5,
    color: T.muted,
    marginTop: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  expoGoNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginBottom: 12,
  },
  expoGoText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: '#92400E',
    fontWeight: '600',
  },
  devWrap: {
    marginTop: 18,
    backgroundColor: '#F5F8F5',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: T.border,
    overflow: 'hidden',
  },
  devToggle: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  devToggleText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: T.secondary,
  },
  devBody: {
    padding: 14,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: T.border,
  },
  devBanner: {
    fontSize: 12,
    color: T.muted,
    marginBottom: 10,
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 12,
    backgroundColor: '#FFFFFF',
    fontSize: 15,
    color: T.text,
  },
});
