import React, { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { Card, EmptyState, PrimaryButton, SkeletonCard, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import type { MainStackParamList } from '../../navigation/types';
import { flushOfflineQueue, loadOfflineQueue, readLocalFileSafe } from './syncHelpers';

const STATUS_FILTERS = ['', 'SYNCED', 'NEEDS_JUSTIFICATION', 'PROCESSING', 'FAILED_RETRYABLE'];

export function SubmissionsScreen() {
  const nav = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const qc = useQueryClient();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [queueCount, setQueueCount] = useState(0);
  const [syncMsg, setSyncMsg] = useState('');
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    loadOfflineQueue().then((q) => setQueueCount(q.length));
  }, []);

  const recordsQuery = useQuery({
    queryKey: ['records', debouncedQuery, statusFilter],
    queryFn: () => mobileApi.listRecords({ query: debouncedQuery, status: statusFilter, page: 1, pageSize: 25 }),
  });

  async function handleSyncOffline() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await flushOfflineQueue(
        async (att) => {
          const base64 = att.base64Content || (await readLocalFileSafe(att.localUri));
          const up = await mobileExtendedApi.uploadDocument({
            filename: att.filename,
            mimeType: att.mimeType,
            base64Content: base64,
            kind: att.kind,
          });
          return { driveFileId: up.document.driveFileId, driveUrl: up.document.driveUrl };
        },
        (payload) => mobileApi.createRecord(payload)
      );
      setQueueCount(res.remaining);
      setSyncMsg(`Synced: ${res.synced} • Pending offline: ${res.remaining}`);
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      await recordsQuery.refetch();
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Offline sync failed.');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <View style={styles.root}>
      <View style={styles.controls}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search ID, category, location…"
          style={styles.input}
        />
        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <Pressable
                key={st || 'ALL'}
                onPress={() => setStatusFilter(st)}
                style={[styles.pill, active && styles.pillActive]}
              >
                <Text style={[styles.pillText, active && { color: '#fff' }]}>
                  {st ? st.replace('_', ' ') : 'All'}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {queueCount > 0 ? (
          <PrimaryButton
            label={`Sync Offline Queue (${queueCount})`}
            iconName="cloud-upload-outline"
            variant="secondary"
            onPress={handleSyncOffline}
            loading={syncing}
          />
        ) : null}
        {syncMsg ? <Text style={styles.meta}>{syncMsg}</Text> : null}
      </View>

      {recordsQuery.isLoading && !recordsQuery.data ? (
        <View style={{ padding: 16 }}>
          <SkeletonCard rows={3} />
          <SkeletonCard rows={3} />
        </View>
      ) : (
        <FlatList
          data={recordsQuery.data?.items || []}
          keyExtractor={(item) => item.reimbursementId}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          contentContainerStyle={{ padding: 16 }}
          refreshControl={<RefreshControl refreshing={recordsQuery.isRefetching} onRefresh={() => recordsQuery.refetch()} />}
          ListEmptyComponent={<EmptyState title="No expenses found" subtitle="Pull to refresh or tap New Expense." />}
          renderItem={({ item }) => (
            <Pressable onPress={() => nav.navigate('SubmissionDetail', { id: item.reimbursementId })}>
              <Card>
                <View style={styles.row}>
                  <Text style={styles.id}>{item.reimbursementId}</Text>
                  <StatusBadge status={item.status} />
                </View>
                <Text style={styles.meta}>
                  {item.name || item.email} • {item.expenseDate} • {item.expenseType} • {item.location}
                  {item.targetRow ? ` • Row ${item.targetRow}` : ''}
                </Text>
                <Text style={styles.amount}>₹{item.enteredAmount.toFixed(2)}</Text>
                {item.errorMessage ? (
                  <Text style={styles.errLine}>
                    {item.errorCode ? `[${item.errorCode}] ` : ''}
                    {item.errorMessage}
                  </Text>
                ) : null}
              </Card>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  controls: { padding: 16, paddingBottom: 6, gap: 8 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: '#fff',
  },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: '#fff',
  },
  pillActive: { backgroundColor: T.primary, borderColor: T.primary },
  pillText: { fontSize: 11.5, fontWeight: '700', color: T.deepGreen },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  id: { fontSize: 15, fontWeight: '700', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted },
  amount: { fontSize: 16, fontWeight: '800', color: T.primary, marginTop: 6 },
  errLine: { fontSize: 12, color: T.danger, marginTop: 6, fontWeight: '600' },
});
