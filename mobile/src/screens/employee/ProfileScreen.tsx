import React, { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { Card, PrimaryButton, ProfileBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import { sendFirebasePasswordReset } from '../../services/firebaseAuth';

export function ProfileScreen({ onSignedOut }: { onSignedOut: () => Promise<void> }) {
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const user = boot.data?.user;
  const brand = boot.data?.branding;
  const [resetBusy, setResetBusy] = useState(false);

  async function handlePasswordReset() {
    if (!user?.email) return;
    setResetBusy(true);
    try {
      await sendFirebasePasswordReset(user.email);
      Alert.alert('Reset Link Sent ✓', `Password reset instructions have been emailed to ${user.email}.`);
    } catch (err) {
      Alert.alert('Reset Unavailable', err instanceof Error ? err.message : String(err));
    } finally {
      setResetBusy(false);
    }
  }

  async function handleDeactivate() {
    Alert.alert('Deactivate Access?', 'This disables your SnapNPay access until re-enabled by an Admin.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Deactivate',
        style: 'destructive',
        onPress: async () => {
          await mobileApi.deactivateSelf();
          await onSignedOut();
        },
      },
    ]);
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      <Card title="Profile & Access">
        <View style={{ marginBottom: 12 }}>
          <ProfileBadge name={user?.name} email={user?.email} avatarUrl={user?.avatarUrl} />
        </View>
        <Text style={styles.line}>Name: {user?.name || '—'}</Text>
        <Text style={styles.line}>Email: {user?.email || '—'}</Text>
        <Text style={styles.line}>Role: {user?.role || '—'}</Text>
        <Text style={styles.line}>Sheet Tab: {user?.sheetName || '—'}</Text>
        <Text style={styles.line}>Default Project: {user?.defaultProject || 'General'}</Text>
      </Card>

      <Card title="Organization">
        <Text style={styles.line}>{brand?.organizationName || 'Guardians of Dreams'}</Text>
        <Text style={styles.meta}>{brand?.tagline || 'Lived experience. Leading the future.'}</Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => Linking.openURL(brand?.websiteUrl || 'https://godreams.org/')}
          style={{ marginTop: 8 }}
        >
          <Text style={[styles.line, { color: T.primary, textDecorationLine: 'underline', fontWeight: '700' }]}>
            {brand?.websiteUrl || 'https://godreams.org/'}
          </Text>
        </Pressable>
      </Card>

      <Card title="Security">
        <View style={{ gap: 10 }}>
          <PrimaryButton
            label="Send Password Reset Email"
            iconName="key-outline"
            variant="secondary"
            loading={resetBusy}
            onPress={handlePasswordReset}
          />
          <PrimaryButton label="Sign Out" iconName="log-out-outline" variant="secondary" onPress={() => void onSignedOut()} />
          <PrimaryButton label="Deactivate My Account" iconName="trash-outline" variant="danger" onPress={handleDeactivate} />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  line: { fontSize: 14, color: T.text, marginBottom: 6 },
  meta: { fontSize: 13, color: T.muted, lineHeight: 19 },
});
