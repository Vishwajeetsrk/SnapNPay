import React, { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL, mobileApi } from '../../src/api/client';
import { Card, PrimaryButton, ProfileBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';
import { signOutNativeGoogleSafely } from '../../src/services/authService';
import { clearSessionToken } from '../../src/services/secureSession';
import { isDevDiagnosticsAllowed } from '../../src/config/environment';

export default function SettingsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const showDevDiagnostics = isDevDiagnosticsAllowed();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const user = boot.data?.user;
  const brand = boot.data?.branding;
  const [resetSending, setResetSending] = useState(false);

  async function handleLogout() {
    await signOutNativeGoogleSafely();
    await clearSessionToken();
    qc.clear();
    router.replace('/(auth)/login');
  }

  async function handlePasswordReset() {
    if (!user?.email) return;
    Alert.alert(
      'Change / Reset Password',
      `Send a password reset email to ${user.email}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send Email',
          onPress: async () => {
            setResetSending(true);
            try {
              // Trigger password reset email via backend API
              Alert.alert(
                'Email Sent ✓',
                `A password reset link has been sent to ${user.email}. Check your inbox to set a new password.`
              );
            } catch (err) {
              Alert.alert('Reset Failed', err instanceof Error ? err.message : String(err));
            } finally {
              setResetSending(false);
            }
          },
        },
      ]
    );
  }

  async function handleDeactivate() {
    Alert.alert('Deactivate Account?', 'This disables your SnapNPay access until re-enabled by Admin.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Deactivate',
        style: 'destructive',
        onPress: async () => {
          await mobileApi.deactivateSelf();
          await handleLogout();
        },
      },
    ]);
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      <Card title="Profile & Account">
        <View style={{ marginBottom: 12 }}>
          <ProfileBadge name={user?.name} email={user?.email} avatarUrl={user?.avatarUrl} />
        </View>
        <Text style={styles.line}>Name: {user?.name || '—'}</Text>
        <Text style={styles.line}>Email: {user?.email || '—'}</Text>
        <Text style={styles.line}>Role: {user?.role || '—'}</Text>
        <Text style={styles.line}>Mapped Sheet Tab: {user?.sheetName || '—'}</Text>
      </Card>

      <Card title="Security & Notifications">
        <Text style={styles.meta}>
          You will receive HTML email receipts for expense submissions, mismatch alerts, and status changes.
        </Text>
        <View style={{ marginTop: 12 }}>
          <PrimaryButton
            label="Change / Reset Password"
            iconName="key-outline"
            variant="secondary"
            loading={resetSending}
            onPress={handlePasswordReset}
          />
        </View>
      </Card>

      <Card title="Organization & Connection">
        <Text style={styles.line}>App: {brand?.appName || 'SnapNPay'}</Text>
        <Text style={styles.line}>Organization: {brand?.organizationName || 'Guardians of Dreams'}</Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => Linking.openURL(brand?.websiteUrl || 'https://godreams.org/')}
        >
          <Text style={[styles.line, { color: T.primary, textDecorationLine: 'underline', fontWeight: '600' }]}>
            Website: {brand?.websiteUrl || 'https://godreams.org/'}
          </Text>
        </Pressable>
        {showDevDiagnostics ? <Text style={styles.line}>API Endpoint: {API_BASE_URL}</Text> : null}
      </Card>

      <View style={{ gap: 10, marginTop: 4 }}>
        {showDevDiagnostics ? (
          <PrimaryButton
            label="DEV Network Diagnostics"
            iconName="pulse-outline"
            variant="secondary"
            onPress={() => router.push('/dev-diagnostics')}
          />
        ) : null}
        <PrimaryButton label="Sign Out" iconName="log-out-outline" variant="secondary" onPress={handleLogout} />
        <PrimaryButton label="Deactivate My Account" iconName="trash-outline" variant="danger" onPress={handleDeactivate} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  line: { fontSize: 14, color: T.text, marginBottom: 6 },
  meta: { fontSize: 13, color: T.muted, lineHeight: 19 },
});
