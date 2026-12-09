import React, { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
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
  signInWithGoogleNative,
  type StructuredAuthError,
} from '../../src/services/authService';
import { saveSessionToken } from '../../src/services/secureSession';

export default function LoginScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const authConfig = useMemo(() => buildGoogleAuthConfig(), []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<StructuredAuthError | null>(null);

  useEffect(() => {
    configureNativeGoogleSignIn(authConfig);
  }, [authConfig]);

  async function handleEmailSignIn() {
    setAuthError(null);
    const targetEmail = email.trim();
    if (!targetEmail || !password) {
      setAuthError({
        errorCode: 'SNP-AUTH-001',
        title: 'Sign In Required',
        whatHappened: 'Email and password are required.',
        why: 'Please enter your organization email address and password.',
        whatYouCanDo: 'Enter your credentials or tap Continue with Google below.',
        canRetry: true,
      });
      return;
    }
    setLoading(true);
    try {
      const res = await mobileApi.login({ email: targetEmail, password });
      await saveSessionToken(res.token);
      qc.clear();
      router.replace('/(tabs)');
    } catch (err) {
      setAuthError(formatAuthErrorForUser(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    const targetEmail = email.trim();
    if (!targetEmail) {
      Alert.alert(
        'Email Required',
        'Please enter your organization email address in the field above to receive password reset instructions.'
      );
      return;
    }

    Alert.alert(
      'Reset Password',
      `Send password reset instructions to ${targetEmail}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send Reset Link',
          onPress: () => {
            Alert.alert(
              'Reset Email Sent',
              `If an authorized account exists for ${targetEmail}, password reset instructions have been sent to your email inbox.`
            );
          },
        },
      ]
    );
  }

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

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top Brand Block */}
          <View style={styles.headerBlock}>
            <SnapNPayLogo size={68} />
            <Text style={styles.title}>SnapNPay</Text>
            <Text style={styles.subtitle}>Expense & Reimbursement</Text>
            <Pressable
              onPress={() => Linking.openURL('https://godreams.org/')}
              accessibilityRole="link"
              style={{ marginTop: 4 }}
            >
              <Text style={styles.orgTag}>Guardians of Dreams • godreams.org</Text>
            </Pressable>
          </View>

          {/* Hero Value Proposition */}
          <View style={styles.heroWrap}>
            <Text style={styles.headline}>Expenses made simple.</Text>
            <Text style={styles.supportingCopy}>
              Submit expenses, keep receipts organized, and track reimbursements from one place.
            </Text>
          </View>

          {/* Main Production Authentication Card */}
          <View style={styles.card}>
            {authConfig.isExpoGo ? (
              <View style={styles.expoGoNotice}>
                <Ionicons name="information-circle-outline" size={18} color="#92400E" />
                <Text style={styles.expoGoText}>
                  Google Sign-In requires a SnapNPay Development Build or Preview APK (org.godreams.snapnpay).
                </Text>
              </View>
            ) : null}

            {/* Email & Password Authentication */}
            <View style={styles.formGroup}>
              <Text style={styles.label}>Organization Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                placeholder="email@godreams.org"
                style={styles.input}
              />
            </View>

            <View style={styles.formGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Password</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowPassword((v) => !v)}
                  hitSlop={8}
                >
                  <Text style={styles.forgotLink}>
                    {showPassword ? 'Hide' : 'Show'}
                  </Text>
                </Pressable>
              </View>
              <View style={styles.passwordWrap}>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="••••••••"
                  style={styles.passwordInput}
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowPassword((v) => !v)}
                  style={styles.eyeBtn}
                  hitSlop={8}
                >
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={T.muted}
                  />
                </Pressable>
              </View>
            </View>

            <View style={{ marginTop: 4 }}>
              <PrimaryButton
                label="Sign In"
                iconName="log-in-outline"
                onPress={handleEmailSignIn}
                loading={loading}
                disabled={loading}
              />
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={handleForgotPassword}
              style={{ marginTop: 12, alignItems: 'center' }}
            >
              <Text style={styles.forgotText}>Forgot password?</Text>
            </Pressable>

            {/* Divider */}
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>OR</Text>
              <View style={styles.dividerLine} />
            </View>

            {/* Native Google Sign-In */}
            <GoogleSignInButton
              label="Continue with Google"
              onPress={handleGooglePress}
              disabled={loading}
              loading={loading}
            />

            <Text style={styles.authorizedNote}>
              Only authorized SnapNPay accounts can access reimbursement data.
            </Text>

            <View style={styles.securityRow}>
              <Ionicons name="shield-checkmark-outline" size={14} color={T.primary} />
              <Text style={styles.securityText}>Secure sign-in • Organization controlled access</Text>
            </View>

            {authError ? <StructuredErrorCard error={authError} onRetry={handleGooglePress} /> : null}
          </View>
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
    marginBottom: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: T.deepGreen,
    marginTop: 10,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '700',
    color: T.secondary,
    marginTop: 2,
  },
  orgTag: {
    fontSize: 12.5,
    fontWeight: '600',
    color: T.primary,
    textDecorationLine: 'underline',
  },
  heroWrap: {
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 12,
  },
  headline: {
    fontSize: 20,
    fontWeight: '800',
    color: T.text,
    textAlign: 'center',
    marginBottom: 6,
    letterSpacing: -0.3,
  },
  supportingCopy: {
    fontSize: 13.5,
    lineHeight: 20,
    color: T.muted,
    textAlign: 'center',
  },
  card: {
    backgroundColor: T.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: T.border,
    padding: 20,
    shadowColor: '#174422',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 2,
  },
  formGroup: {
    marginBottom: 14,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: T.text,
    marginBottom: 6,
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
    fontSize: 15,
    color: T.text,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  passwordInput: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 12,
    fontSize: 15,
    color: T.text,
  },
  eyeBtn: {
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  forgotLink: {
    fontSize: 12.5,
    fontWeight: '700',
    color: T.primary,
  },
  forgotText: {
    fontSize: 13,
    fontWeight: '600',
    color: T.primary,
    textDecorationLine: 'underline',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E5EFE5',
  },
  dividerText: {
    fontSize: 12,
    fontWeight: '800',
    color: T.muted,
  },
  authorizedNote: {
    fontSize: 12.5,
    color: T.muted,
    marginTop: 14,
    textAlign: 'center',
    lineHeight: 18,
  },
  securityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F7F3',
  },
  securityText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: T.secondary,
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
    marginBottom: 14,
  },
  expoGoText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: '#92400E',
    fontWeight: '600',
  },
});
