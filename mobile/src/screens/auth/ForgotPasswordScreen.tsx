import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../navigation/types';
import { mobileApi } from '../../api/client';
import { Card, PrimaryButton } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import { sendFirebasePasswordReset } from '../../services/firebaseAuth';

type Props = NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>;

export function ForgotPasswordScreen({ route, navigation }: Props) {
  const [email, setEmail] = useState(route.params?.initialEmail || '');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSend() {
    const clean = email.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      Alert.alert('Valid Email Required', 'Enter your organization email address.');
      return;
    }
    setBusy(true);
    try {
      let runClientReset = true;
      try {
        const res = await mobileApi.requestPasswordReset(clean);
        runClientReset = res.clientTriggerRequired !== false;
      } catch {
        // Fallback to Firebase client reset
      }
      if (runClientReset) {
        await sendFirebasePasswordReset(clean);
      }
      setSent(true);
    } catch (err) {
      Alert.alert('Reset Failed', err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 20 }}>
      <Card title="Reset Your Password">
        <Text style={styles.desc}>
          Enter your organization email address. Firebase Authentication will send a secure password reset link.
        </Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="name@godreams.org"
          autoCapitalize="none"
          keyboardType="email-address"
          style={styles.input}
        />
        <PrimaryButton label="Send Reset Link" iconName="mail-outline" onPress={handleSend} loading={busy} />
        {sent ? (
          <View style={styles.okBox}>
            <Text style={styles.okText}>
              Password reset link sent to {email.trim()}. Check your inbox and return to sign in.
            </Text>
          </View>
        ) : null}
        <View style={{ marginTop: 12 }}>
          <PrimaryButton label="Back to Sign In" variant="secondary" onPress={() => navigation.goBack()} />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  desc: { fontSize: 14, color: T.muted, lineHeight: 20, marginBottom: 14 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: '#FFFFFF',
    fontSize: 15,
    marginBottom: 14,
  },
  okBox: {
    marginTop: 12,
    padding: 12,
    backgroundColor: '#DCFCE7',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  okText: { fontSize: 13, color: '#166534', fontWeight: '600' },
});
