import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, FlatList, Image, Pressable, RefreshControl, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { DriveAttachmentStrip, stripCommentPhotoTag } from '../../components/DriveAttachmentStrip';
import { Card, EmptyState, PrimaryButton, SkeletonCard, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import { formatIsoToDmyNumeric } from '../../utils/dateFormat';
import type { MainStackParamList } from '../../navigation/types';
import {
  cacheRecordsData,
  isAutoSyncEnabled,
  loadCachedRecordsData,
  setAutoSyncEnabled,
  type QueuedExpenseSubmission,
} from '../../services/offlineQueue';
import { resolvePreviewImageUri } from '../../services/mediaPicker';
import { getTimelineStepsForLocalQueueItem, humanizeSyncError } from '../../services/submissionState';
import {
  flushOfflineQueue,
  loadOfflineQueue,
  readLocalFileSafe,
  reconcileOfflineQueueWithRecords,
  removeQueuedSubmission,
} from './syncHelpers';

const STATUS_FILTERS = ['', 'APPROVED', 'SYNCED', 'NEEDS_JUSTIFICATION', 'PROCESSING', 'FAILED_RETRYABLE'];

export function SubmissionsScreen() {
  const { width } = useWindowDimensions();
  const isCompact = width < 380;
  const nav = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const qc = useQueryClient();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [localQueue, setLocalQueue] = useState<QueuedExpenseSubmission[]>([]);
  const [syncMsg, setSyncMsg] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [autoSync, setAutoSync] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [cachedRecordsPage, setCachedRecordsPage] = useState<{
    items: import('../../types/models').MobileExpenseRecord[];
    total: number;
    page: number;
    totalPages: number;
  } | null>(null);
  const spinAnim = useRef(new Animated.Value(0)).current;

  const refreshQueue = useCallback(async () => {
    const q = await loadOfflineQueue();
    setLocalQueue(q);
  }, []);

  useEffect(() => {
    void isAutoSyncEnabled().then(setAutoSync);
    void loadCachedRecordsData<{
      items: import('../../types/models').MobileExpenseRecord[];
      total: number;
      page: number;
      totalPages: number;
    }>().then((cached) => {
      if (cached?.items?.length) setCachedRecordsPage(cached);
    });
  }, []);

  async function toggleAutoSyncMode() {
    const next = !autoSync;
    setAutoSync(next);
    await setAutoSyncEnabled(next);
    setSyncMsg(next ? 'Auto Sync enabled — queued expenses upload automatically when online.' : 'Manual Queue enabled — tap Sync Queue Now when ready.');
    if (next && localQueue.length > 0) {
      void handleSyncOffline();
    }
  }

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue]);

  const apiStatusFilter = statusFilter === 'APPROVED' ? '' : statusFilter;
  const recordsQuery = useQuery({
    queryKey: ['records', debouncedQuery, statusFilter],
    queryFn: () => mobileApi.listRecords({ query: debouncedQuery, status: apiStatusFilter, page: 1, pageSize: 100 }),
    placeholderData: !debouncedQuery && !statusFilter && cachedRecordsPage ? cachedRecordsPage : undefined,
    refetchInterval: 90_000,
    staleTime: 30_000,
  });

  const displayedItems = useMemo(() => {
    const items = recordsQuery.data?.items || [];
    if (statusFilter === 'APPROVED') {
      return items.filter((item) => String(item.amountCheck || '').toUpperCase() === 'MATCH');
    }
    return items;
  }, [recordsQuery.data?.items, statusFilter]);

  const refetchRecordsRef = useRef(recordsQuery.refetch);
  refetchRecordsRef.current = recordsQuery.refetch;

  useEffect(() => {
    if (!recordsQuery.data?.items) return;
    setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    if (!debouncedQuery && !statusFilter && recordsQuery.data.items.length) {
      setCachedRecordsPage(recordsQuery.data);
      void cacheRecordsData(recordsQuery.data);
    }
    void reconcileOfflineQueueWithRecords(recordsQuery.data.items).then((pruned) => {
      if (pruned > 0) void refreshQueue();
    });
  }, [recordsQuery.data, debouncedQuery, statusFilter, refreshQueue]);

  useFocusEffect(
    useCallback(() => {
      void refreshQueue().then(async () => {
        if (await isAutoSyncEnabled()) {
          const curQ = await loadOfflineQueue();
          if (curQ.length > 0 && !syncing) {
            void handleSyncOffline();
          }
        }
      });
      void refetchRecordsRef.current();
    }, [refreshQueue])
  );

  const isSpinning = recordsQuery.isFetching || syncing;
  useEffect(() => {
    if (!isSpinning) {
      spinAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 750,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [isSpinning, spinAnim]);

  const spinRotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  async function handleAnimatedRefresh() {
    await refreshQueue();
    try {
      const fresh = await mobileApi.listRecords({ query: debouncedQuery, status: apiStatusFilter, page: 1, pageSize: 100, refresh: 1 });
      qc.setQueryData(['records', debouncedQuery, statusFilter], fresh);
      if (fresh.items) {
        await reconcileOfflineQueueWithRecords(fresh.items);
        await refreshQueue();
      }
      setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch {
      await recordsQuery.refetch();
    }
  }

  async function handleDiscardQueued(clientRequestId: string) {
    await removeQueuedSubmission(clientRequestId);
    await refreshQueue();
    setSyncMsg('Removed local draft.');
  }

  const filteredLocalItems = useMemo(() => {
    const qLower = debouncedQuery.toLowerCase();
    return localQueue.filter((item) => {
      const st = String(item.syncStatus || 'SAVED_OFFLINE').toUpperCase();
      if (statusFilter === 'APPROVED' || statusFilter === 'SYNCED' || statusFilter === 'NEEDS_JUSTIFICATION') return false;
      if (statusFilter === 'FAILED_RETRYABLE' && st !== 'FAILED' && st !== 'RETRYABLE') return false;
      if (!qLower) return true;
      const hay = `${item.clientRequestId} ${String(item.payload.expenseType || '')} ${String(item.payload.location || '')} ${String(item.payload.expenseDetails || '')}`.toLowerCase();
      return hay.includes(qLower);
    });
  }, [localQueue, debouncedQuery, statusFilter]);

  async function handleSyncOffline() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await flushOfflineQueue(
        async (att, clientRequestId) => {
          if (att.driveFileId && att.driveUrl) {
            return { driveFileId: att.driveFileId, driveUrl: att.driveUrl };
          }
          const base64 = att.base64Content || (await readLocalFileSafe(att.localUri));
          const up = await mobileExtendedApi.uploadDocument({
            filename: att.filename,
            mimeType: att.mimeType,
            base64Content: base64,
            kind: att.kind,
            recordId: clientRequestId,
          });
          return { driveFileId: up.document.driveFileId, driveUrl: up.document.driveUrl };
        },
        (payload) => mobileApi.createRecord(payload)
      );
      await refreshQueue();
      setSyncMsg(
        res.synced > 0
          ? `Expense submitted (${res.synced} synced${res.remaining ? `, ${res.remaining} remaining` : ''}).`
          : res.remaining > 0
            ? `Saved on device (${res.remaining} pending connection or retry).`
            : 'All offline claims synced.'
      );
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
      <View style={[styles.controls, { paddingHorizontal: isCompact ? 12 : 16, maxWidth: 920, width: '100%', alignSelf: 'center' }]}>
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
        <View style={styles.refreshBarRow}>
          <Pressable
            onPress={() => void toggleAutoSyncMode()}
            style={[
              styles.livePill,
              !autoSync && { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' },
            ]}
          >
            <View style={[styles.liveDot, !autoSync && { backgroundColor: '#D97706' }]} />
            <Text style={[styles.livePillText, !autoSync && { color: '#92400E' }]}>
              {autoSync ? 'Auto Sync: ON' : 'Manual Queue'}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => void handleAnimatedRefresh()}
            disabled={isSpinning}
            style={styles.refreshBtn}
          >
            <Animated.View style={{ transform: [{ rotate: spinRotate }] }}>
              <Ionicons name="refresh" size={16} color={T.primary} />
            </Animated.View>
            <Text style={styles.refreshBtnText}>{isSpinning ? 'Refreshing…' : lastSyncedAt ? `Synced ${lastSyncedAt}` : 'Refresh'}</Text>
          </Pressable>
        </View>
        {localQueue.length > 0 ? (
          <PrimaryButton
            label={`Sync Queue Now (${localQueue.length})`}
            iconName="cloud-upload-outline"
            variant="secondary"
            onPress={handleSyncOffline}
            loading={syncing}
          />
        ) : null}
        {syncMsg ? <Text style={styles.meta}>{syncMsg}</Text> : null}
      </View>

      {recordsQuery.isLoading && !recordsQuery.data && !filteredLocalItems.length ? (
        <View style={{ padding: 16 }}>
          <SkeletonCard rows={3} />
          <SkeletonCard rows={3} />
        </View>
      ) : (
        <FlatList
          data={displayedItems}
          keyExtractor={(item) => item.reimbursementId}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          contentContainerStyle={{
            padding: isCompact ? 12 : 16,
            paddingBottom: 112,
            maxWidth: 920,
            width: '100%',
            alignSelf: 'center',
          }}
          refreshControl={
            <RefreshControl
              refreshing={recordsQuery.isRefetching}
              onRefresh={() => void handleAnimatedRefresh()}
            />
          }
          ListHeaderComponent={
            filteredLocalItems.length ? (
              <View style={{ marginBottom: 6 }}>
                {filteredLocalItems.map((qItem) => {
                  const p = qItem.payload || {};
                  const timeline = getTimelineStepsForLocalQueueItem(qItem.syncStatus).join(' → ');
                  const amt = Number(p.enteredAmount || 0);
                  return (
                    <Pressable
                      key={qItem.clientRequestId}
                      onPress={() => nav.navigate('SubmissionDetail', { id: qItem.clientRequestId })}
                    >
                      <Card>
                        <View style={styles.row}>
                          <Text style={styles.id}>
                            {qItem.syncStatus === 'FAILED' || qItem.syncStatus === 'RETRYABLE'
                              ? 'Pending Retry'
                              : 'Waiting for connection'}
                          </Text>
                          <StatusBadge status={qItem.syncStatus} />
                        </View>
                        <Text style={styles.meta}>
                          {formatIsoToDmyNumeric(String(p.expenseDate || ''))} • {String(p.expenseType || 'Expense')} •{' '}
                          {String(p.location || '')}
                        </Text>
                        <Text style={styles.amount}>₹{Number.isFinite(amt) ? amt.toFixed(2) : '0.00'}</Text>
                        <Text style={[styles.meta, { marginTop: 4 }]}>{timeline}</Text>
                        <Text style={[styles.meta, { fontSize: 11, marginTop: 2 }]}>
                          Draft ID: {qItem.clientRequestId}
                        </Text>
                        {qItem.attachments && qItem.attachments.length > 0 ? (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8, alignItems: 'center' }}>
                            {qItem.attachments.map((att) => {
                              const thumbUri = resolvePreviewImageUri(att);
                              return (
                                <View key={att.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: 4, paddingRight: 8, borderRadius: 8, borderWidth: 1, borderColor: T.border, backgroundColor: '#F8FAFC', maxWidth: '100%' }}>
                                  <View style={{ width: 40, height: 40, borderRadius: 6, overflow: 'hidden', backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center' }}>
                                    {thumbUri ? (
                                      <Image source={{ uri: thumbUri }} style={{ width: 40, height: 40 }} resizeMode="cover" />
                                    ) : (
                                      <Ionicons name="document-text-outline" size={20} color={T.primary} />
                                    )}
                                  </View>
                                  <View style={{ maxWidth: 140 }}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: T.primary }} numberOfLines={1}>
                                      {att.kind === 'COMMENT' ? 'Comment Photo' : att.kind === 'GPAY' ? 'Payment Proof' : 'Receipt Bill'}
                                    </Text>
                                    <Text style={{ fontSize: 9.5, color: T.muted }} numberOfLines={1}>{att.filename}</Text>
                                    {att.driveUrl ? (
                                      <Text style={{ fontSize: 9, color: '#166534', fontWeight: '700' }}>Uploaded ✓</Text>
                                    ) : null}
                                  </View>
                                </View>
                              );
                            })}
                          </View>
                        ) : null}
                        {qItem.lastError ? (
                          <Text style={styles.errLine}>Why it paused: {humanizeSyncError(qItem.lastError)}</Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                          <Pressable
                            onPress={() => void handleSyncOffline()}
                            style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: T.primary }}
                          >
                            <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 12 }}>Retry Sync</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => void handleDiscardQueued(qItem.clientRequestId)}
                            style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FCA5A5' }}
                          >
                            <Text style={{ color: '#991B1B', fontWeight: '700', fontSize: 12 }}>Discard</Text>
                          </Pressable>
                        </View>
                      </Card>
                    </Pressable>
                  );
                })}
              </View>
            ) : null
          }
          ListEmptyComponent={
            filteredLocalItems.length ? null : (
              <EmptyState title="No expenses found" subtitle="Pull to refresh or tap New Expense." />
            )
          }
          renderItem={({ item }) => {
            const stUpper = String(item.status || '').toUpperCase();
            if (stUpper === 'DUPLICATE_REMOVED' || stUpper === 'DELETED_IN_SHEET') return null;
            const checkUpper = String(item.amountCheck || 'PENDING').toUpperCase();
            const isApproved = checkUpper === 'MATCH';
            const isMismatch = checkUpper === 'MISMATCH';
            const cleanComment = stripCommentPhotoTag(item.comments);
            return (
              <Pressable onPress={() => nav.navigate('SubmissionDetail', { id: item.reimbursementId })}>
                <Card>
                  <View style={styles.row}>
                    <Text style={styles.id}>{item.reimbursementId}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flexShrink: 1, maxWidth: '100%' }}>
                      {isApproved ? (
                        <StatusBadge status="APPROVED" />
                      ) : isMismatch ? (
                        <StatusBadge status="MISMATCH" />
                      ) : stUpper === 'SYNCED' ? (
                        <StatusBadge status="PENDING_CHECK" />
                      ) : null}
                      <StatusBadge status={item.status} />
                    </View>
                  </View>
                  <Text style={styles.meta}>
                    {item.name || item.email} • {formatIsoToDmyNumeric(item.expenseDate)} • {item.expenseType} • {item.location}
                    {item.targetRow ? ` • Row ${item.targetRow}` : ''}
                  </Text>
                  <Text style={styles.amount}>₹{item.enteredAmount.toFixed(2)}</Text>
                  {cleanComment ? (
                    <Text style={styles.meta} numberOfLines={2}>
                      Comment: {cleanComment}
                    </Text>
                  ) : null}
                  <DriveAttachmentStrip
                    driveUrl={item.driveUrl}
                    gpayUrl={item.gpayUrl}
                    commentUrl={item.commentUrl}
                    comments={item.comments}
                    compact
                    maxItems={4}
                  />
                  {item.errorMessage ? (
                    <Text style={styles.errLine}>
                      {item.errorCode ? `[${item.errorCode}] ` : ''}
                      {item.errorMessage}
                    </Text>
                  ) : null}
                </Card>
              </Pressable>
            );
          }}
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
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  id: { fontSize: 15, fontWeight: '700', color: T.deepGreen, flexShrink: 1, marginRight: 6 },
  meta: { fontSize: 13, color: T.muted },
  amount: { fontSize: 16, fontWeight: '800', color: T.primary, marginTop: 6 },
  errLine: { fontSize: 12, color: T.danger, marginTop: 6, fontWeight: '600' },
  refreshBarRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#16A34A' },
  livePillText: { fontSize: 11.5, fontWeight: '700', color: '#166534' },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: '#FFFFFF',
  },
  refreshBtnText: { fontSize: 12.5, fontWeight: '700', color: T.primary },
});
