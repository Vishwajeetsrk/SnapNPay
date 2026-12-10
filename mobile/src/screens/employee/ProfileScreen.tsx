import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import ImagePicker from 'react-native-image-crop-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { Card, PrimaryButton, ProfileBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import { sendFirebasePasswordReset } from '../../services/firebaseAuth';

export function ProfileScreen({ onSignedOut }: { onSignedOut: () => Promise<void> }) {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const user = boot.data?.user;
  const brand = boot.data?.branding;

  const [name, setName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setAvatarUrl(user.avatarUrl || '');
  }, [user]);

  async function pickAvatarPhoto(source: 'camera' | 'gallery') {
    try {
      const opts = {
        mediaType: 'photo' as const,
        width: 220,
        height: 220,
        cropping: true,
        cropperCircleOverlay: true,
        includeBase64: true,
        compressImageQuality: 0.72,
      };
      const img = source === 'camera' ? await ImagePicker.openCamera(opts) : await ImagePicker.openPicker(opts);
      if (!img || Array.isArray(img) || !img.data) return;
      const mime = img.mime || 'image/jpeg';
      const dataUrl = `data:${mime};base64,${img.data}`;
      if (dataUrl.length > 46_000) {
        Alert.alert('Photo Too Large', 'Choose a slightly smaller image (<45 KB compressed).');
        return;
      }
      setAvatarUrl(dataUrl);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'E_PICKER_CANCELLED') {
        Alert.alert('Photo Error', err instanceof Error ? err.message : String(err));
      }
    }
  }

  async function handleSaveProfile() {
    setSaveBusy(true);
    try {
      await mobileExtendedApi.updateProfile({
        name: name.trim(),
        avatarUrl: avatarUrl.trim(),
      });
      await qc.invalidateQueries({ queryKey: ['bootstrap'] });
      Alert.alert('Profile Saved ✓', 'Your photo and display name updated across Android, iOS, and Web.');
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setSaveBusy(false);
    }
  }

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
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <Card title="My Profile & Photo">
        <View style={styles.avatarRow}>
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatarLarge} />
          ) : (
            <ProfileBadge size={54} name={name || user?.name} email={user?.email} />
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{name || user?.name || 'SnapNPay User'}</Text>
            <Text style={styles.meta}>{user?.email || '—'} • {user?.role || 'EMPLOYEE'}</Text>
          </View>
        </View>

        <Text style={styles.label}>Display Name</Text>
        <TextInput value={name} onChangeText={setName} placeholder="Full Name" style={styles.input} />

        <Text style={styles.label}>Profile Photo URL (or tap buttons below)</Text>
        <TextInput value={avatarUrl} onChangeText={setAvatarUrl} placeholder="https://…" autoCapitalize="none" style={styles.input} />

        <View style={{ gap: 8, marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Choose Photo" iconName="image-outline" variant="secondary" onPress={() => void pickAvatarPhoto('gallery')} />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Take Photo" iconName="camera-outline" variant="secondary" onPress={() => void pickAvatarPhoto('camera')} />
            </View>
          </View>
          {avatarUrl ? (
            <PrimaryButton label="Remove Photo" iconName="close-circle-outline" variant="secondary" onPress={() => setAvatarUrl('')} />
          ) : null}
        </View>

        <PrimaryButton label="Save Profile & Photo" iconName="checkmark-circle-outline" loading={saveBusy} onPress={handleSaveProfile} />
      </Card>

      <Card title="Google Workspace Access">
        <Text style={styles.line}>Sheet Tab: {user?.sheetName || 'Auto-created on first claim'}</Text>
        <Text style={styles.line}>Default Project: {user?.defaultProject || 'General'}</Text>
        <Text style={styles.line}>Organization: {brand?.organizationName || 'Guardians of Dreams'}</Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => Linking.openURL(brand?.websiteUrl || 'https://godreams.org/')}
          style={{ marginVertical: 6 }}
        >
          <Text style={[styles.line, { color: T.primary, textDecorationLine: 'underline', fontWeight: '700' }]}>
            {brand?.websiteUrl || 'https://godreams.org/'}
          </Text>
        </Pressable>
        <View style={{ gap: 10, marginTop: 8 }}>
          {user?.sheetUrl ? (
            <PrimaryButton label="Open My Google Sheet Tab" iconName="grid-outline" variant="secondary" onPress={() => Linking.openURL(user.sheetUrl!)} />
          ) : null}
          {user?.driveFolderUrl ? (
            <PrimaryButton label="Open My Drive Folder" iconName="folder-open-outline" variant="secondary" onPress={() => Linking.openURL(user.driveFolderUrl!)} />
          ) : null}
        </View>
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
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  avatarLarge: { width: 58, height: 58, borderRadius: 29, borderWidth: 1.5, borderColor: T.border },
  title: { fontSize: 16, fontWeight: '800', color: T.deepGreen },
  label: { fontSize: 13, fontWeight: '700', color: T.secondary, marginBottom: 6 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
    backgroundColor: '#fff',
    fontSize: 14,
  },
  line: { fontSize: 14, color: T.text, marginBottom: 6 },
  meta: { fontSize: 13, color: T.muted, lineHeight: 19 },
});
