import React, { useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, PrimaryButton, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';

export default function AdminUsersScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['adminUsers'], queryFn: () => mobileApi.adminListUsers() });
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('EMPLOYEE');

  async function handleSave() {
    if (!email.trim() || !name.trim()) {
      Alert.alert('Validation', 'Work Email and Full Name are required.');
      return;
    }
    try {
      await mobileApi.adminSaveUser({ email: email.trim(), name: name.trim(), role: role.trim(), active: true });
      setEmail('');
      setName('');
      qc.invalidateQueries({ queryKey: ['adminUsers'] });
      Alert.alert('Saved', 'User mapping updated.');
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={q.data?.items || []}
        keyExtractor={(u) => u.userId}
        contentContainerStyle={{ padding: 16 }}
        ListHeaderComponent={
          <Card title="Add / Update User">
            <TextInput value={email} onChangeText={setEmail} placeholder="Work Email *" autoCapitalize="none" style={styles.input} />
            <TextInput value={name} onChangeText={setName} placeholder="Full Name *" style={styles.input} />
            <TextInput value={role} onChangeText={setRole} placeholder="EMPLOYEE / FINANCE / ADMIN" style={styles.input} />
            <PrimaryButton label="Save User" onPress={handleSave} />
          </Card>
        }
        renderItem={({ item }) => (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={styles.name}>{item.name}</Text>
              <StatusBadge status={item.active ? 'SYNCED' : 'FAILED'} />
            </View>
            <Text style={styles.meta}>{item.email} • {item.role}</Text>
            <Text style={styles.meta}>Sheet: {item.sheetName || '—'}</Text>
          </Card>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  input: { minHeight: 46, borderWidth: 1, borderColor: T.border, borderRadius: 10, paddingHorizontal: 12, marginBottom: 10, backgroundColor: '#fff' },
  name: { fontSize: 15, fontWeight: '700', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted, marginTop: 2 },
});
