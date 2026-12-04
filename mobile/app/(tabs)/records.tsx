import React, { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, EmptyState, PrimaryButton, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';
import { flushOfflineQueue } from '../../src/services/offlineQueue';

export default function RecordsScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const recordsQuery = useQuery({
    queryKey: ['records', query],
    queryFn: () => mobileApi.listRecords({ query, page: 1, pageSize: 20 }),
  });

  async function handleSyncOffline() {
    const res = await flushOfflineQueue((payload) => mobileApi.createRecord(payload));
    setSyncMsg(`Synced: ${res.synced} • Pending: ${res.remaining}`);
    recordsQuery.refetch();
  }

  return (
    <View style={styles.root}>
      <View style={styles.searchBar}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search ID, category, location…"
          style={styles.input}
        />
        <PrimaryButton label="Sync Offline Queue" variant="secondary" onPress={handleSyncOffline} />
        {syncMsg ? <Text style={styles.meta}>{syncMsg}</Text> : null}
      </View>

      <FlatList
        data={recordsQuery.data?.items || []}
        keyExtractor={(item) => item.reimbursementId}
        contentContainerStyle={{ padding: 16 }}
        refreshControl={<RefreshControl refreshing={recordsQuery.isRefetching} onRefresh={() => recordsQuery.refetch()} />}
        ListEmptyComponent={<EmptyState title="No expenses found" subtitle="Pull to refresh or submit a new expense." />}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/records/${item.reimbursementId}`)}>
            <Card>
              <View style={styles.row}>
                <Text style={styles.id}>{item.reimbursementId}</Text>
                <StatusBadge status={item.status} />
              </View>
              <Text style={styles.meta}>{item.expenseDate} • {item.expenseType} • {item.location}{item.targetRow ? ` • Row ${item.targetRow}` : ''}</Text>
              <Text style={styles.amount}>₹{item.enteredAmount.toFixed(2)}</Text>
              {item.errorMessage ? (
                <Text style={styles.errLine}>{item.errorCode ? `[${item.errorCode}] ` : ''}{item.errorMessage}</Text>
              ) : null}
            </Card>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  searchBar: { padding: 16, paddingBottom: 4, gap: 8 },
  input: { minHeight: 46, borderWidth: 1, borderColor: T.border, borderRadius: 10, paddingHorizontal: 12, backgroundColor: '#fff' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  id: { fontSize: 15, fontWeight: '700', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted },
  amount: { fontSize: 16, fontWeight: '800', color: T.primary, marginTop: 6 },
  errLine: { fontSize: 12, color: T.danger, marginTop: 6, fontWeight: '600' },
});
