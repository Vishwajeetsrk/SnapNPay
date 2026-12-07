import React, { useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, PrimaryButton, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';

export default function AdminDropdownsScreen() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const [field, setField] = useState('Type of expense');
  const [value, setValue] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  async function runMut(id: string, fn: () => Promise<unknown>) {
    if (busyId) return;
    setBusyId(id);
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdd() {
    if (!value.trim()) {
      Alert.alert('Validation', 'Option value is required.');
      return;
    }
    try {
      await mobileApi.adminSaveDropdown({ field: field.trim(), value: value.trim(), active: true });
      setValue('');
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
      Alert.alert('Saved', 'Dropdown option added.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={boot.data?.lists || []}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ padding: 16 }}
        ListHeaderComponent={
          <Card title="Add Dropdown Option">
            <TextInput value={field} onChangeText={setField} placeholder="Field (e.g. Type of expense)" style={styles.input} />
            <TextInput value={value} onChangeText={setValue} placeholder="New Option Value" style={styles.input} />
            <PrimaryButton label="Add Option" onPress={handleAdd} />
          </Card>
        }
        renderItem={({ item }) => (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={styles.name}>{item.displayLabel || item.value}</Text>
              <StatusBadge status={item.active ? 'SYNCED' : 'PENDING'} />
            </View>
            <Text style={styles.meta}>{item.field} • Used: {item.usageCount} • Order: {item.sortOrder}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <PrimaryButton
                label="Up"
                iconName="arrow-up-outline"
                variant="secondary"
                disabled={Boolean(busyId)}
                onPress={() => runMut(item.id, () => mobileApi.adminReorderDropdown(item.id, 'UP'))}
              />
              <PrimaryButton
                label="Down"
                iconName="arrow-down-outline"
                variant="secondary"
                disabled={Boolean(busyId)}
                onPress={() => runMut(item.id, () => mobileApi.adminReorderDropdown(item.id, 'DOWN'))}
              />
              <PrimaryButton
                label={item.active ? 'Disable' : 'Enable'}
                iconName={item.active ? 'pause-circle-outline' : 'checkmark-circle-outline'}
                variant={item.active ? 'danger' : 'secondary'}
                loading={busyId === item.id}
                disabled={Boolean(busyId)}
                onPress={() => runMut(item.id, () => mobileApi.adminEditDropdown(item.id, { active: !item.active }))}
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
  input: { minHeight: 46, borderWidth: 1, borderColor: T.border, borderRadius: 10, paddingHorizontal: 12, marginBottom: 10, backgroundColor: '#fff' },
  name: { fontSize: 15, fontWeight: '700', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted, marginTop: 2 },
});
