import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../navigation/types';
import { mobileApi } from '../../api/client';
import { SnapNPayLogo } from '../../components/BrandMark';
import { GoogleSignInButton, PrimaryButton, StructuredErrorCard } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import {
  buildGoogleAuthConfig,
  configureNativeGoogleSignIn,
  formatAuthErrorForUser,
  type StructuredAuthError,
} from '../../services/authService';
import { signInWithFirebaseEmail, signInWithGoogleViaFirebase } from '../../services/firebaseAuth';
import { saveSessionToken } from '../../services/secureSession';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'> & {
  onAuthenticated: () => void;
};

export function LoginScreen({ navigation, onAuthenticated }: Props) {
  const baseAuthConfig = useMemo(() => buildGoogleAuthConfig(), []);
  const [runtimeWebClientId, setRuntimeWebClientId] = useState<string | undefined>(baseAuthConfig.webClientId);
  const authConfig = useMemo(
    () => ({
      ...baseAuthConfig,
      webClientId: runtimeWebClientId || baseAuthConfig.webClientId,
      iosClientId:
        baseAuthConfig.iosClientId ||
        '465799364385-up7f9lah33d92p64ht63a2k2vpbvttfu.apps.googleusercontent.com',
      googleConfigured: Boolean(runtimeWebClientId || baseAuthConfig.webClientId),
    }),
    [baseAuthConfig, runtimeWebClientId]
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<StructuredAuthError | null>(null);

  useEffect(() => {
    if (!runtimeWebClientId) {
      void mobileApi
        .getAuthConfig()
        .then((cfg) => {
          const cid = String(cfg?.googleClientId || '').trim();
          if (cid && cid.includes('.apps.googleusercontent.com')) {
            setRuntimeWebClientId(cid);
          }
        })
        .catch(() => {});
    }
  }, [runtimeWebClientId]);

  useEffect(() => {
    configureNativeGoogleSignIn(authConfig);
  }, [authConfig]);

  async function handleEmailSignIn() {
    setAuthError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setAuthError({
        errorCode: 'SNP-AUTH-001',
        title: 'Credentials Required',
        whatHappened: 'Please enter both your email and password.',
        why: 'Organization access requires Firebase authentication.',
        whatYouCanDo: 'Enter your work email and password, or tap Continue with Google.',
        canRetry: true,
      });
      return;
    }

    setLoading(true);
    try {
      const { firebaseIdToken, firebaseUser } = await signInWithFirebaseEmail(cleanEmail, password);
      if (!firebaseUser.emailVerified) {
        navigation.navigate('VerifyEmail', { email: cleanEmail });
        return;
      }
      const res = await mobileApi.login({ firebaseIdToken });
      await saveSessionToken(res.token);
      onAuthenticated();
    } catch (err) {
      setAuthError(formatAuthErrorForUser(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    setAuthError(null);
    setLoading(true);
    try {
      const { firebaseIdToken, googleIdToken } = await signInWithGoogleViaFirebase(
        authConfig.webClientId,
        authConfig.iosClientId
      );
      const res = await mobileApi.login(
        firebaseIdToken ? { firebaseIdToken } : { idToken: googleIdToken }
      );
      await saveSessionToken(res.token);
      onAuthenticated();
    } catch (err) {
      setAuthError(formatAuthErrorForUser(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.brandBlock}>
            <SnapNPayLogo size={72} />
            <Text style={styles.appTitle}>SnapNPay</Text>
            <Text style={styles.subtitle}>Expense & Reimbursement</Text>
            <Text style={styles.orgLine}>Guardians of Dreams</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="name@godreams.org"
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              style={styles.input}
            />

            <View style={styles.pwdHeader}>
              <Text style={styles.label}>Password</Text>
              <Pressable onPress={() => navigation.navigate('ForgotPassword', { initialEmail: email.trim() })}>
                <Text style={styles.linkText}>Forgot Password</Text>
              </Pressable>
            </View>

            <View style={styles.pwdWrap}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Enter password"
                placeholderTextColor="#94A3B8"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                textContentType="password"
                style={[styles.input, { flex: 1, marginBottom: 0, borderWidth: 0 }]}
              />
              <Pressable onPress={() => setShowPassword((v) => !v)} style={styles.eyeBtn}>
                <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={T.muted} />
              </Pressable>
            </View>

            <PrimaryButton label="Sign In" iconName="log-in-outline" onPress={handleEmailSignIn} loading={loading} />

            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>OR</Text>
              <View style={styles.dividerLine} />
            </View>

            <GoogleSignInButton onPress={handleGoogleSignIn} loading={loading} disabled={!authConfig.googleConfigured} />

            {authError ? <StructuredErrorCard error={authError} onRetry={() => setAuthError(null)} /> : null}
          </View>

          <Text style={styles.footer}>Secure sign-in • Organization controlled access</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: T.warmSurface },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  brandBlock: { alignItems: 'center', marginBottom: 22 },
  appTitle: { fontSize: 30, fontWeight: '800', color: T.deepGreen, marginTop: 12, letterSpacing: -0.4 },
  subtitle: { fontSize: 15, fontWeight: '700', color: T.primary, marginTop: 2 },
  orgLine: { fontSize: 13, fontWeight: '600', color: T.secondary, marginTop: 4 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: T.border,
    padding: 20,
    shadowColor: '#142847',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 2,
  },
  label: { fontSize: 13, fontWeight: '700', color: T.deepGreen, marginBottom: 6 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: '#FFFFFF',
    fontSize: 15,
    color: T.text,
    marginBottom: 14,
  },
  pwdHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  linkText: { fontSize: 13, fontWeight: '700', color: T.primary, marginBottom: 6 },
  pwdWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    marginBottom: 16,
    backgroundColor: '#FFFFFF',
  },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 12 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 16, gap: 10 },
  dividerLine: { flex: 1, height: 1, backgroundColor: T.border },
  dividerText: { fontSize: 12, fontWeight: '700', color: T.muted },
  footer: { textAlign: 'center', fontSize: 12.5, color: T.muted, marginTop: 18, fontWeight: '600' },
});
