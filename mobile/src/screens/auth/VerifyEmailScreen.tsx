import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../navigation/types';
import { mobileApi } from '../../api/client';
import { Card, PrimaryButton } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import {
  reloadCurrentFirebaseUser,
  sendCurrentUserVerificationEmail,
  signOutFirebaseAndGoogle,
} from '../../services/firebaseAuth';
import { saveSessionToken } from '../../services/secureSession';

type Props = NativeStackScreenProps<AuthStackParamList, 'VerifyEmail'> & {
  onAuthenticated: () => void;
};

export function VerifyEmailScreen({ route, navigation, onAuthenticated }: Props) {
  const [busy, setBusy] = useState(false);

  async function handleResend() {
    setBusy(true);
    try {
      await sendCurrentUserVerificationEmail();
      Alert.alert('Email Sent', `Verification email sent to ${route.params.email}.`);
    } catch (err) {
      Alert.alert('Unable to Send', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckVerified() {
    setBusy(true);
    try {
      const updated = await reloadCurrentFirebaseUser();
      if (!updated?.emailVerified) {
        Alert.alert('Still Unverified', 'Open the verification link in your inbox, then tap Check Verification Status.');
        return;
      }
      const firebaseIdToken = await updated.getIdToken(true);
      const res = await mobileApi.login({ firebaseIdToken });
      await saveSessionToken(res.token);
      onAuthenticated();
    } catch (err) {
      Alert.alert('Verification Check Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 20 }}>
      <Card title="Verify Your Email">
        <Text style={styles.desc}>
          Before accessing organization expenses, please verify {route.params.email} using the link sent to your inbox.
        </Text>
        <View style={{ gap: 10 }}>
          <PrimaryButton
            label="I Have Verified My Email"
            iconName="checkmark-circle-outline"
            onPress={handleCheckVerified}
            loading={busy}
          />
          <PrimaryButton
            label="Resend Verification Email"
            iconName="mail-outline"
            variant="secondary"
            onPress={handleResend}
            disabled={busy}
          />
          <PrimaryButton
            label="Use Another Account"
            variant="secondary"
            onPress={async () => {
              await signOutFirebaseAndGoogle();
              navigation.goBack();
            }}
          />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  desc: { fontSize: 14, color: T.muted, lineHeight: 21, marginBottom: 16 },
});
