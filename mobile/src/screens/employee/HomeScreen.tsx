import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { Card, PrimaryButton, ProfileBadge, SkeletonCard, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import type { EmployeeTabParamList, MainStackParamList } from '../../navigation/types';
import { loadOfflineQueue, flushOfflineQueue, readLocalFileSafe, reconcileOfflineQueueWithRecords } from './syncHelpers';
import {
  cacheBootstrapConfig,
  cacheDashboardData,
  isAutoSyncEnabled,
  isDeviceOnlineNow,
  loadCachedDashboardData,
} from '../../services/offlineQueue';
import type { MobileExpenseRecord } from '../../types/models';
import { formatIsoToDmyNumeric } from '../../utils/dateFormat';

type CachedDashboardSummary = {
  totalCount: number;
  totalAmount: number;
  syncedCount: number;
  matchedCount?: number;
  pendingCount: number;
  mismatchCount: number;
  failedCount: number;
  unreadNotifications: number;
  recentRecords: MobileExpenseRecord[];
  byCategory?: Record<string, { count: number; amount: number }>;
};

export function HomeScreen() {
  const { width } = useWindowDimensions();
  const isCompact = width < 380;
  const kpiCardWidth = width < 680 ? '48.4%' : '23.8%';
  const tabNav = useNavigation<BottomTabNavigationProp<EmployeeTabParamList>>();
  const stackNav = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const qc = useQueryClient();

  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => mobileApi.getDashboard() });

  const [queuedCount, setQueuedCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [cachedSummary, setCachedSummary] = useState<CachedDashboardSummary | null>(null);

  async function refreshQueueCount() {
    const q = await loadOfflineQueue();
    setQueuedCount(q.length);
    if (q.length > 0 && !syncingQueue) {
      const [online, auto] = await Promise.all([isDeviceOnlineNow(), isAutoSyncEnabled()]);
      if (online && auto) void handleFlushQueue();
    }
  }

  useEffect(() => {
    void refreshQueueCount();
  }, [dash.data]);

  useEffect(() => {
    void loadCachedDashboardData<CachedDashboardSummary>().then((cached) => {
      if (cached) setCachedSummary(cached);
    });
  }, []);

  useEffect(() => {
    if (dash.data?.summary) {
      setCachedSummary(dash.data.summary);
      void cacheDashboardData(dash.data.summary);
      if (Array.isArray(dash.data.summary.recentRecords) && dash.data.summary.recentRecords.length) {
        void reconcileOfflineQueueWithRecords(dash.data.summary.recentRecords).then(() => refreshQueueCount());
      }
    }
  }, [dash.data]);

  async function retrySync() {
    if (retrying) return;
    setRetrying(true);
    try {
      const [freshBoot, freshDash, freshRecs] = await Promise.all([
        mobileApi.getBootstrap(35000, true).catch(() => null),
        mobileApi.getDashboard(true).catch(() => null),
        mobileApi.listRecords({ page: 1, pageSize: 50, refresh: 1 }).catch(() => null),
      ]);
      if (freshBoot?.branding) {
        qc.setQueryData(['bootstrap'], freshBoot);
        const sig = `${freshBoot.branding.configVersion || '1'}:${freshBoot.branding.workspaceSpreadsheetId || ''}:${freshBoot.branding.workspaceDriveFolderId || ''}`;
        void cacheBootstrapConfig(freshBoot, sig);
      } else {
        await boot.refetch();
      }
      if (freshDash?.summary) {
        qc.setQueryData(['dashboard'], freshDash);
        setCachedSummary(freshDash.summary);
        void cacheDashboardData(freshDash.summary);
      }
      if (freshRecs?.items?.length) {
        await reconcileOfflineQueueWithRecords(freshRecs.items);
      } else if (freshDash?.summary?.recentRecords?.length) {
        await reconcileOfflineQueueWithRecords(freshDash.summary.recentRecords);
      }
      await refreshQueueCount();
    } finally {
      setRetrying(false);
    }
  }

  async function handleFlushQueue() {
    if (syncingQueue) return;
    setSyncingQueue(true);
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
      await refreshQueueCount();
      await qc.invalidateQueries({ queryKey: ['dashboard'] });
      await qc.invalidateQueries({ queryKey: ['records'] });
      if (res.synced > 0) {
        Alert.alert('Sync Complete ✓', `Synced ${res.synced} claim(s) cleanly to Google Sheets.`);
      } else if (res.remaining > 0) {
        Alert.alert('Sync Attempted', `${res.remaining} claim(s) could not be synced yet. Check network and try again.`);
      } else {
        Alert.alert('Queue Empty ✓', 'All claims are already synced to Google Sheets.');
      }
    } catch (err) {
      Alert.alert('Sync Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingQueue(false);
    }
  }

  const sum = dash.data?.summary || cachedSummary;
  const user = boot.data?.user;
  const sym = boot.data?.branding.currencySymbol || '₹';
  const totalCount = sum?.totalCount ?? 0;

  const categoryBars = useMemo(() => {
    const entries = Object.entries(sum?.byCategory || {})
      .sort((a, b) => b[1].amount - a[1].amount)
      .slice(0, 5);
    const maxAmt = entries.reduce((m, [, v]) => Math.max(m, v.amount), 1);
    return entries.map(([name, val]) => ({
      name,
      count: val.count,
      amount: val.amount,
      pct: Math.max(8, Math.round((val.amount / maxAmt) * 100)),
    }));
  }, [sum?.byCategory]);

  const statusDistribution = useMemo(() => {
    const matched = sum?.matchedCount ?? 0;
    const pending = sum?.pendingCount ?? 0;
    const mismatch = sum?.mismatchCount ?? 0;
    const failed = sum?.failedCount ?? 0;
    const denom = Math.max(1, matched + pending + mismatch + failed);
    return [
      { label: 'Matched', count: matched, pct: Math.round((matched / denom) * 100), color: T.success },
      { label: 'Pending OCR', count: pending, pct: Math.round((pending / denom) * 100), color: T.warning },
      { label: 'Mismatch', count: mismatch, pct: Math.round((mismatch / denom) * 100), color: '#EA580C' },
      { label: 'Retry Needed', count: failed, pct: Math.round((failed / denom) * 100), color: T.danger },
    ];
  }, [sum]);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[
        styles.content,
        { padding: isCompact ? 12 : 16, paddingBottom: 108, maxWidth: 920, width: '100%', alignSelf: 'center' },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={retrying || dash.isRefetching || boot.isRefetching}
          onRefresh={() => {
            void retrySync();
          }}
        />
      }
    >
      {boot.isError && !boot.data ? (
        <Card title="Workspace sync delayed">
          <Text style={styles.meta}>
            {boot.error instanceof Error ? boot.error.message : 'Your profile could not be verified yet.'}
          </Text>
          <View style={{ marginTop: 10 }}>
            <PrimaryButton
              label={retrying ? 'Retrying…' : 'Retry Sync'}
              iconName="refresh-outline"
              variant="secondary"
              loading={retrying}
              onPress={() => void retrySync()}
            />
          </View>
        </Card>
      ) : dash.isError && !dash.data ? (
        <Card title={cachedSummary ? 'Showing saved dashboard data' : 'Dashboard temporarily unavailable'}>
          <Text style={styles.meta}>
            {cachedSummary
              ? 'The latest dashboard could not be reached. Counts below are cached and may be stale.'
              : 'Authenticated successfully, but live dashboard data is unavailable. No zero values are being shown as current.'}
          </Text>
          <View style={{ marginTop: 10 }}>
            <PrimaryButton
              label={retrying ? 'Retrying…' : 'Retry Sync'}
              iconName="refresh-outline"
              variant="secondary"
              loading={retrying}
              onPress={() => void retrySync()}
            />
          </View>
        </Card>
      ) : null}

      {boot.isLoading && !boot.data ? (
        <SkeletonCard rows={3} />
      ) : (
        <Card>
          <View style={styles.topRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.welcome}>Welcome, {user?.name || 'Team Member'}</Text>
              {sum ? (
                <Text style={[styles.meta, { marginTop: 4 }]}>
                  {sum.syncedCount} of {totalCount} synced to Google Sheet
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.kpiGrid}>
            <View style={[styles.kpiBox, { width: kpiCardWidth }]}>
              <Text style={styles.kpiNum}>{sum ? totalCount : '—'}</Text>
              <Text style={styles.kpiLbl}>Submitted</Text>
            </View>
            <View style={[styles.kpiBox, { width: kpiCardWidth }]}>
              <Text style={styles.kpiNum}>{sum ? sum.pendingCount : '—'}</Text>
              <Text style={styles.kpiLbl}>Pending</Text>
            </View>
            <View style={[styles.kpiBox, { width: kpiCardWidth }]}>
              <Text style={[styles.kpiNum, { color: T.success }]}>{sum ? (sum.matchedCount ?? 0) : '—'}</Text>
              <Text style={styles.kpiLbl}>Matched</Text>
            </View>
            <View style={[styles.kpiBox, { width: kpiCardWidth }]}>
              <Text style={[styles.kpiNum, { color: '#EA580C' }]}>{sum ? sum.mismatchCount : '—'}</Text>
              <Text style={styles.kpiLbl}>Mismatch</Text>
            </View>
          </View>
        </Card>
      )}

      {queuedCount > 0 ? (
        <Card title="Offline Sync Queue">
          <Text style={styles.queueText}>
            {queuedCount} expense claim(s) saved locally waiting for sync.
          </Text>
          <View style={{ marginTop: 10 }}>
            <PrimaryButton
              label={`Sync ${queuedCount} Queued Claim(s) Now`}
              iconName="cloud-upload-outline"
              onPress={handleFlushQueue}
              loading={syncingQueue}
            />
          </View>
        </Card>
      ) : null}

      <Card title="Quick Actions">
        <View style={{ gap: 10 }}>
          <PrimaryButton
            label="New Expense"
            iconName="add-circle-outline"
            onPress={() => tabNav.navigate('NewExpense')}
          />
          <PrimaryButton
            label="My Submissions"
            iconName="receipt-outline"
            variant="secondary"
            onPress={() => tabNav.navigate('Submissions')}
          />
          {user?.sheetUrl ? (
            <PrimaryButton
              label="Open My Sheet Tab"
              iconName="grid-outline"
              variant="secondary"
              onPress={() => Linking.openURL(user.sheetUrl!)}
            />
          ) : null}
          {user?.driveFolderUrl || user?.driveFolderId ? (
            <PrimaryButton
              label="Open My Drive Folder"
              iconName="folder-open-outline"
              variant="secondary"
              onPress={() =>
                Linking.openURL(user.driveFolderUrl || `https://drive.google.com/drive/folders/${user.driveFolderId}`)
              }
            />
          ) : null}
        </View>
      </Card>

      <Card title="Status Distribution">
        {!sum ? (
          <Text style={styles.meta}>Live status unavailable. Retry sync to refresh server-confirmed counts.</Text>
        ) : totalCount === 0 ? (
          <Text style={styles.meta}>Submit your first expense to see status metrics.</Text>
        ) : (
          <View style={{ gap: 10 }}>
            {statusDistribution.map((item) => (
              <View key={item.label}>
                <View style={styles.barHead}>
                  <Text style={styles.barLabel}>{item.label}</Text>
                  <Text style={styles.barVal}>
                    {item.count} ({item.pct}%)
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${Math.max(item.count > 0 ? 4 : 0, item.pct)}%`, backgroundColor: item.color }]} />
                </View>
              </View>
            ))}
          </View>
        )}
      </Card>

      <Card title={`Category Breakdown (${sym}${(sum?.totalAmount ?? 0).toFixed(0)} Total)`}>
        {!sum ? (
          <Text style={styles.meta}>Live category totals unavailable.</Text>
        ) : categoryBars.length === 0 ? (
          <Text style={styles.meta}>No categorized expenses recorded yet.</Text>
        ) : (
          <View style={{ gap: 10 }}>
            {categoryBars.map((bar) => (
              <View key={bar.name}>
                <View style={styles.barHead}>
                  <Text style={styles.barLabel}>{bar.name}</Text>
                  <Text style={styles.barVal}>
                    {bar.count} • {sym}
                    {bar.amount.toFixed(0)}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${bar.pct}%`, backgroundColor: T.primary }]} />
                </View>
              </View>
            ))}
          </View>
        )}
      </Card>

      <Card title="Recent Submissions">
        {!sum ? (
          <Text style={styles.meta}>Live recent submissions unavailable.</Text>
        ) : (sum.recentRecords || []).map((r) => (
          <Pressable
            key={r.reimbursementId}
            onPress={() => stackNav.navigate('SubmissionDetail', { id: r.reimbursementId })}
            style={styles.recItem}
          >
            <View style={{ flex: 1, minWidth: 160 }}>
              <Text style={styles.recTitle}>{r.reimbursementId}</Text>
              <Text style={styles.meta}>
                {formatIsoToDmyNumeric(r.expenseDate)} • {r.expenseType} • {sym}
                {r.enteredAmount.toFixed(2)}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {String(r.amountCheck || '').toUpperCase() === 'MATCH' ? <StatusBadge status="APPROVED" /> : null}
              <StatusBadge status={r.status} />
            </View>
          </Pressable>
        ))}
        {sum && !sum.recentRecords?.length ? <Text style={styles.meta}>No submissions yet.</Text> : null}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  content: { padding: 16, paddingBottom: 104 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 },
  welcome: { fontSize: 19, fontWeight: '800', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted, marginTop: 2 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginTop: 14 },
  kpiBox: {
    flexGrow: 1,
    backgroundColor: T.warmSurface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: T.border,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiNum: { fontSize: 19, fontWeight: '800', color: T.primary },
  kpiLbl: { fontSize: 11.5, lineHeight: 14, fontWeight: '700', color: T.muted, marginTop: 2, textAlign: 'center' },
  queueText: { fontSize: 13.5, fontWeight: '600', color: T.warning },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  barLabel: { fontSize: 13, fontWeight: '600', color: T.deepGreen, flexShrink: 1 },
  barVal: { fontSize: 12.5, fontWeight: '700', color: T.secondary },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: '#EAEFF6', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  recItem: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  recTitle: { fontSize: 14, fontWeight: '700', color: T.deepGreen },
});
