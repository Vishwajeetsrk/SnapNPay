import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import ImagePicker from 'react-native-image-crop-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { Card, PrimaryButton, ProfileBadge } from '../../components/UiComponents';
import { SuccessPopup } from '../../components/SuccessPopup';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import { cacheBootstrapConfig } from '../../services/offlineQueue';
import { sendFirebasePasswordReset } from '../../services/firebaseAuth';

export function ProfileScreen({ onSignedOut }: { onSignedOut: () => Promise<void> }) {
  const { width } = useWindowDimensions();
  const isWide = width >= 640;
  const qc = useQueryClient();
  const navigation = useNavigation();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const user = boot.data?.user;
  const brand = boot.data?.branding;

  const [name, setName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [popup, setPopup] = useState<{ visible: boolean; title: string; message?: string }>({ visible: false, title: '' });

  function sanitizeProjectName(raw?: string): string {
    if (!raw) return '';
    const clean = raw.trim();
    if (/GMT|UTC|Standard Time|\d{4}-\d{2}-\d{2}|Dec 2026|2026/i.test(clean)) return '';
    return clean;
  }

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={() => setMenuVisible(true)} style={{ marginRight: 16 }}>
          <Ionicons name="ellipsis-vertical" size={24} color={T.deepGreen} />
        </Pressable>
      )
    });
  }, [navigation]);

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setAvatarUrl(user.avatarUrl || '');
  }, [user]);

  async function persistProfileUpdate(nextName: string, nextAvatar: string, silentAlert = false) {
    setSaveBusy(true);
    try {
      const res = await mobileExtendedApi.updateProfile({
        name: nextName.trim(),
        avatarUrl: nextAvatar.trim(),
      });
      const currentBoot = qc.getQueryData<{ user: typeof user; branding: typeof brand; lists: unknown[] }>(['bootstrap']);
      if (currentBoot && res.user) {
        const nextBoot = { ...currentBoot, user: res.user };
        qc.setQueryData(['bootstrap'], nextBoot);
        void cacheBootstrapConfig(nextBoot, currentBoot.branding?.configVersion || '');
      }
      await qc.invalidateQueries({ queryKey: ['bootstrap'] });
      if (!silentAlert) {
        setPopup({
          visible: true,
          title: 'Profile Saved ✓',
          message: 'Your photo and display name updated across Android, iOS, and Web.',
        });
      }
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setSaveBusy(false);
    }
  }

  async function pickAvatarPhoto(source: 'camera' | 'gallery') {
    try {
      const opts = {
        mediaType: 'photo' as const,
        width: 148,
        height: 148,
        cropping: true,
        cropperCircleOverlay: true,
        includeBase64: true,
        compressImageQuality: 0.56,
      };
      const img = source === 'camera' ? await ImagePicker.openCamera(opts) : await ImagePicker.openPicker(opts);
      if (!img || Array.isArray(img) || !img.data) return;
      const mime = img.mime || 'image/jpeg';
      const dataUrl = `data:${mime};base64,${img.data}`;
      if (dataUrl.length > 46_000) {
        Alert.alert('Image Too Large', 'Please crop closer or select a smaller image (max ~35 KB compressed).');
        return;
      }
      setAvatarUrl(dataUrl);
      await persistProfileUpdate(name || user?.name || 'User', dataUrl);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'E_PICKER_CANCELLED') {
        Alert.alert('Photo Error', err instanceof Error ? err.message : String(err));
      }
    }
  }

  async function handleSaveProfile() {
    await persistProfileUpdate(name, avatarUrl);
  }

  async function handlePasswordReset() {
    if (!user?.email) return;
    setResetBusy(true);
    try {
      await sendFirebasePasswordReset(user.email);
      setPopup({
        visible: true,
        title: 'Reset Link Sent ✓',
        message: `Password reset instructions have been emailed to ${user.email}.`,
      });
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
    <>
      <ScrollView
        style={styles.root}
        contentContainerStyle={[
          styles.scrollContent,
          isWide && { maxWidth: 640, alignSelf: 'center', width: '100%' },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.glassCard}>
          <View style={styles.avatarRow}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={styles.avatarLarge} />
            ) : (
              <ProfileBadge size={64} name={name || user?.name} email={user?.email} compact />
            )}
            <View style={{ flex: 1, minWidth: 160 }}>
              <Text style={styles.title}>{name || user?.name || 'SnapNPay User'}</Text>
              <Text style={styles.meta}>{user?.email || '—'}</Text>
              <View style={styles.roleBadge}>
                <Text style={styles.roleText}>{user?.role || 'EMPLOYEE'}</Text>
              </View>
            </View>
          </View>

          <Text style={styles.label}>Display Name</Text>
          <TextInput value={name} onChangeText={setName} placeholder="Full Name" style={styles.glassInput} />

          <Text style={styles.label}>Profile Photo URL (or tap below)</Text>
          <TextInput value={avatarUrl} onChangeText={setAvatarUrl} placeholder="https://…" autoCapitalize="none" style={styles.glassInput} />

          <View style={{ gap: 8, marginBottom: 16 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1, minWidth: 160 }}>
                <PrimaryButton label="Gallery" iconName="image-outline" variant="secondary" onPress={() => void pickAvatarPhoto('gallery')} />
              </View>
              <View style={{ flex: 1, minWidth: 160 }}>
                <PrimaryButton label="Camera" iconName="camera-outline" variant="secondary" onPress={() => void pickAvatarPhoto('camera')} />
              </View>
            </View>
            {avatarUrl ? (
              <PrimaryButton label="Remove Photo" iconName="close-circle-outline" variant="secondary" onPress={() => setAvatarUrl('')} />
            ) : null}
          </View>

          <PrimaryButton label="Save Profile & Photo" iconName="checkmark-circle-outline" loading={saveBusy} onPress={handleSaveProfile} />
        </View>

        <View style={[styles.glassCard, { marginTop: 16 }]}>
          <Text style={styles.sectionTitle}>Google Workspace</Text>
          <Text style={styles.line}>Sheet Tab: <Text style={styles.lineValue}>{user?.sheetName || 'Auto-created'}</Text></Text>
          <Text style={styles.line}>Project: <Text style={styles.lineValue}>{sanitizeProjectName(user?.defaultProject) || 'General'}</Text></Text>
          <Text style={styles.line}>Org: <Text style={styles.lineValue}>{brand?.organizationName || 'Guardians of Dreams'}</Text></Text>

          <Pressable
            accessibilityRole="link"
            onPress={() => Linking.openURL(brand?.websiteUrl || 'https://godreams.org/')}
            style={{ marginVertical: 12 }}
          >
            <Text style={styles.linkLine}>
              {brand?.websiteUrl || 'https://godreams.org/'}
            </Text>
          </Pressable>

          <View style={{ gap: 10, marginTop: 8 }}>
            {user?.sheetUrl ? (
              <PrimaryButton label="Open My Google Sheet" iconName="grid-outline" variant="secondary" onPress={() => Linking.openURL(user.sheetUrl!)} />
            ) : null}
            {user?.driveFolderUrl ? (
              <PrimaryButton label="Open My Drive Folder" iconName="folder-open-outline" variant="secondary" onPress={() => Linking.openURL(user.driveFolderUrl!)} />
            ) : null}
          </View>
        </View>

        {user?.role === 'ADMIN' || user?.role === 'FINANCE' ? (
          <View style={[styles.glassCard, { marginTop: 16 }]}>
            <Text style={styles.sectionTitle}>Admin Center (Web Only)</Text>
            <Text style={styles.line}>
              For faster mobile speed and security, Admin, Finance, User Management, Dropdowns, Rules, and AI Operations are managed on the SnapNPay Web Portal.
            </Text>
            <View style={{ marginTop: 10 }}>
              <PrimaryButton
                label="Open Admin Web Portal"
                iconName="open-outline"
                onPress={() => Linking.openURL('https://websnapnpay.vercel.app/')}
              />
            </View>
          </View>
        ) : null}

        <View style={[styles.glassCard, { marginTop: 14 }]}>
          <Text style={styles.sectionTitle}>About & Policies</Text>
          <View style={styles.policyList}>
            <Pressable
              accessibilityRole="link"
              style={styles.policyItem}
              hitSlop={6}
              onPress={() => Linking.openURL('https://godreams.org/about/')}
            >
              <Text style={styles.linkLine}>About Guardians of Dreams</Text>
              <Ionicons name="chevron-forward" size={16} color={T.muted} />
            </Pressable>
            <Pressable
              accessibilityRole="link"
              style={styles.policyItem}
              hitSlop={6}
              onPress={() => Linking.openURL('https://godreams.org/privacypolicy')}
            >
              <Text style={styles.linkLine}>Privacy Policy</Text>
              <Ionicons name="chevron-forward" size={16} color={T.muted} />
            </Pressable>
            <Pressable
              accessibilityRole="link"
              style={[styles.policyItem, { borderBottomWidth: 0, paddingBottom: 2 }]}
              hitSlop={6}
              onPress={() => Linking.openURL('https://godreams.org/termsandconditions')}
            >
              <Text style={styles.linkLine}>Terms & Conditions</Text>
              <Ionicons name="chevron-forward" size={16} color={T.muted} />
            </Pressable>
          </View>
        </View>
      </ScrollView>
      <SuccessPopup
        visible={popup.visible}
        title={popup.title}
        message={popup.message}
        onClose={() => setPopup({ visible: false, title: '' })}
      />

      {/* Glassmorphism Dropdown Menu */}
      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setMenuVisible(false)}>
          <View style={styles.dropdownMenu}>
            <Pressable
              style={styles.dropdownItem}
              onPress={() => {
                setMenuVisible(false);
                // "Show all profile" essentially keeps us on this screen where they see everything
              }}
            >
              <Ionicons name="person-outline" size={18} color={T.deepGreen} />
              <Text style={styles.dropdownItemText}>Settings (Profile)</Text>
            </Pressable>

            <Pressable
              style={styles.dropdownItem}
              onPress={() => {
                setMenuVisible(false);
                handlePasswordReset();
              }}
            >
              <Ionicons name="key-outline" size={18} color={T.deepGreen} />
              <Text style={styles.dropdownItemText}>Reset Password</Text>
            </Pressable>

            <Pressable
              style={styles.dropdownItem}
              onPress={() => {
                setMenuVisible(false);
                handleDeactivate();
              }}
            >
              <Ionicons name="trash-outline" size={18} color={T.danger} />
              <Text style={[styles.dropdownItemText, { color: T.danger }]}>Deactivate Account</Text>
            </Pressable>

            <Pressable
              style={[styles.dropdownItem, { borderBottomWidth: 0 }]}
              onPress={() => {
                setMenuVisible(false);
                void onSignedOut();
              }}
            >
              <Ionicons name="log-out-outline" size={18} color={T.danger} />
              <Text style={[styles.dropdownItemText, { color: T.danger }]}>Sign Out</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  scrollContent: { padding: 16, paddingBottom: 120 },
  glassCard: {
    backgroundColor: '#FFFFFF',
    borderColor: T.border,
    borderWidth: 1,
    borderRadius: 20,
    padding: 18,
    elevation: 2,
    shadowColor: T.deepGreen,
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
  },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: T.deepGreen, marginBottom: 12 },
  avatarRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 18 },
  avatarLarge: { width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: T.border },
  title: { fontSize: 18, fontWeight: '800', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted, marginTop: 2 },
  roleBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FDE047',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    marginTop: 6,
  },
  roleText: { fontSize: 11, fontWeight: '800', color: '#854D0E' },
  label: { fontSize: 13, fontWeight: '700', color: '#475569', marginBottom: 6 },
  glassInput: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    marginBottom: 14,
    backgroundColor: '#FAFBF9',
    fontSize: 14,
    color: T.deepGreen,
  },
  line: { fontSize: 14, color: T.muted, marginBottom: 8, fontWeight: '600' },
  lineValue: { color: T.deepGreen, fontWeight: '700' },
  linkLine: { fontSize: 14, color: T.primary, fontWeight: '700' },
  policyList: { marginTop: 2 },
  policyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2EE',
    minHeight: 44,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.15)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
  },
  dropdownMenu: {
    marginTop: 50,
    marginRight: 16,
    width: 210,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 16,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 20,
    elevation: 10,
    borderColor: 'rgba(255, 255, 255, 0.8)',
    borderWidth: 1,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.04)',
    gap: 12,
  },
  dropdownItemText: {
    fontSize: 15,
    fontWeight: '700',
    color: T.deepGreen,
  }
});
