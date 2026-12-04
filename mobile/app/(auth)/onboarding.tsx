import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SnapNPayLogo } from '../../src/components/BrandMark';
import { PrimaryButton } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';

const SLIDES: Array<{
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
}> = [
  {
    icon: 'receipt-outline',
    title: 'Capture Bills in Seconds',
    body: 'Snap a receipt photo or pick a PDF directly from your phone and verify details before submitting.',
  },
  {
    icon: 'cloud-offline-outline',
    title: 'Works Even Offline',
    body: 'No signal in the field? Your draft and submission are queued locally and synced safely without duplicates.',
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Safe Finance Tracking',
    body: 'Every claim receives an immutable Reimbursement ID synced safely to your organization Sheet and Drive.',
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const cur = SLIDES[step];

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.brandHeader}>
        <SnapNPayLogo size={48} />
        <View>
          <Text style={styles.brandName}>SnapNPay</Text>
          <Text style={{ fontSize: 12.5, fontWeight: '600', color: T.secondary }}>Guardians of Dreams • godreams.org</Text>
        </View>
      </View>
      <View style={styles.card}>
        <View style={styles.iconCircle}>
          <Ionicons name={cur.icon} size={26} color={T.primary} />
        </View>
        <Text style={styles.kicker}>STEP {step + 1} OF {SLIDES.length}</Text>
        <Text style={styles.title}>{cur.title}</Text>
        <Text style={styles.body}>{cur.body}</Text>
        <View style={{ gap: 10, marginTop: 24 }}>
          {step < SLIDES.length - 1 ? (
            <PrimaryButton label="Next" iconName="arrow-forward-outline" onPress={() => setStep(step + 1)} />
          ) : (
            <PrimaryButton label="Get Started" iconName="checkmark-circle-outline" onPress={() => router.replace('/(auth)/login')} />
          )}
          <PrimaryButton label="Skip to Sign In" variant="secondary" onPress={() => router.replace('/(auth)/login')} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface, justifyContent: 'center', padding: 20 },
  brandHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 20 },
  brandName: { fontSize: 22, fontWeight: '800', color: T.deepGreen },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: T.border, padding: 22 },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#ECFDF3',
    borderWidth: 1,
    borderColor: T.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  kicker: { fontSize: 12, fontWeight: '700', color: T.primary, marginBottom: 6 },
  title: { fontSize: 21, fontWeight: '800', color: T.deepGreen, marginBottom: 8 },
  body: { fontSize: 15, color: T.muted, lineHeight: 22 },
});
