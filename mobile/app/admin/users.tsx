import React, { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, PrimaryButton, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';
import type { MobileUser } from '../../src/types/models';

const ROLES = ['EMPLOYEE', 'FINANCE', 'ADMIN', 'SUPER_ADMIN'];

export default function AdminUsersScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['adminUsers'], queryFn: () => mobileApi.adminListUsers() });
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('EMPLOYEE');
  const [sheetName, setSheetName] = useState('');
  const [busyUser, setBusyUser] = useState<string | null>(null);

  async function handleSave() {
    if (!email.trim() || !name.trim()) {
      Alert.alert('Validation', 'Work Email and Full Name are required.');
      return;
    }
    try {
      await mobileApi.adminSaveUser({
        email: email.trim(),
        name: name.trim(),
        role: role.trim().toUpperCase(),
        sheetName: sheetName.trim(),
        active: true,
      });
      setEmail('');
      setName('');
      setSheetName('');
      qc.invalidateQueries({ queryKey: ['adminUsers'] });
      Alert.alert('Saved ✓', 'User record updated successfully.');
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : String(err));
    }
  }

  function handleEditSelect(u: MobileUser) {
    setEmail(u.email);
    setName(u.name);
    setRole(u.role);
    setSheetName(u.sheetName || '');
  }

  async function handleToggleActive(u: MobileUser) {
    if (busyUser) return;
    setBusyUser(u.userId);
    try {
      await mobileApi.adminSaveUser({
        ...u,
        active: !u.active,
      });
      qc.invalidateQueries({ queryKey: ['adminUsers'] });
      Alert.alert('Updated', `User ${u.name} is now ${!u.active ? 'Active' : 'Disabled'}.`);
    } catch (err) {
      Alert.alert('Update Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUser(null);
    }
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={q.data?.items || []}
        keyExtractor={(u) => u.userId}
        contentContainerStyle={{ padding: 16 }}
        ListHeaderComponent={
          <Card title="Add / Edit User (Admin Control)">
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Work Email *"
              autoCapitalize="none"
              keyboardType="email-address"
              style={styles.input}
            />
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Full Name *"
              style={styles.input}
            />

            <Text style={styles.label}>Select Role *</Text>
            <View style={styles.roleWrap}>
              {ROLES.map((r) => {
                const active = role === r;
                return (
                  <Pressable
                    key={r}
                    onPress={() => setRole(r)}
                    style={[styles.roleChip, active && { backgroundColor: T.primary, borderColor: T.primary }]}
                  >
                    <Text style={[styles.roleChipText, active && { color: '#fff' }]}>{r}</Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              value={sheetName}
              onChangeText={setSheetName}
              placeholder="Mapped Sheet Tab (e.g. Vishwajeet)"
              style={styles.input}
            />
            <PrimaryButton label="Save User Record" iconName="save-outline" onPress={handleSave} />
          </Card>
        }
        renderItem={({ item }) => (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={styles.name}>{item.name}</Text>
              <StatusBadge status={item.active ? 'SYNCED' : 'FAILED'} />
            </View>
            <Text style={styles.meta}>{item.email} • Role: {item.role}</Text>
            <Text style={styles.meta}>Sheet Tab: {item.sheetName || '—'}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <PrimaryButton
                label="Edit"
                iconName="create-outline"
                variant="secondary"
                onPress={() => handleEditSelect(item)}
              />
              <PrimaryButton
                label={item.active ? 'Disable' : 'Enable'}
                iconName={item.active ? 'pause-circle-outline' : 'checkmark-circle-outline'}
                variant={item.active ? 'danger' : 'secondary'}
                loading={busyUser === item.userId}
                disabled={Boolean(busyUser)}
                onPress={() => handleToggleActive(item)}
              />
            </View>
          </Card>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  input: { minHeight: 46, borderWidth: 1, borderColor: T.border, borderRadius: 10, paddingHorizontal: 12, marginBottom: 10, backgroundColor: '#fff', fontSize: 14 },
  label: { fontSize: 13, fontWeight: '700', color: T.text, marginBottom: 6 },
  roleWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  roleChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: T.border, backgroundColor: '#fff' },
  roleChipText: { fontSize: 12, fontWeight: '700', color: T.text },
  name: { fontSize: 15, fontWeight: '700', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted, marginTop: 2 },
});
