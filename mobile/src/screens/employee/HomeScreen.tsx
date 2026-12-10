import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { Card, PrimaryButton, ProfileBadge, SkeletonCard, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import type { EmployeeTabParamList, MainStackParamList } from '../../navigation/types';
import { loadOfflineQueue, flushOfflineQueue, readLocalFileSafe } from './syncHelpers';

export function HomeScreen() {
  const tabNav = useNavigation<BottomTabNavigationProp<EmployeeTabParamList>>();
  const stackNav = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const qc = useQueryClient();

  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => mobileApi.getDashboard() });
  const reports = useQuery({ queryKey: ['reports'], queryFn: () => mobileApi.getReports() });

  const [queuedCount, setQueuedCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);

  async function refreshQueueCount() {
    const q = await loadOfflineQueue();
    setQueuedCount(q.length);
  }

  useEffect(() => {
    void refreshQueueCount();
  }, [dash.data]);

  async function handleFlushQueue() {
    if (syncingQueue) return;
    setSyncingQueue(true);
    try {
      await flushOfflineQueue(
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
      await refreshQueueCount();
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['records'] });
    } finally {
      setSyncingQueue(false);
    }
  }

  const sum = dash.data?.summary;
  const user = boot.data?.user;
  const sym = boot.data?.branding.currencySymbol || '₹';
  const totalCount = sum?.totalCount ?? 0;

  const categoryBars = useMemo(() => {
    const entries = Object.entries(reports.data?.report.byCategory || {})
      .sort((a, b) => b[1].amount - a[1].amount)
      .slice(0, 5);
    const maxAmt = entries.reduce((m, [, v]) => Math.max(m, v.amount), 1);
    return entries.map(([name, val]) => ({
      name,
      count: val.count,
      amount: val.amount,
      pct: Math.max(8, Math.round((val.amount / maxAmt) * 100)),
    }));
  }, [reports.data?.report.byCategory]);

  const statusDistribution = useMemo(() => {
    const synced = sum?.syncedCount ?? 0;
    const pending = sum?.pendingCount ?? 0;
    const mismatch = sum?.mismatchCount ?? 0;
    const failed = sum?.failedCount ?? 0;
    const denom = Math.max(1, synced + pending + mismatch + failed);
    return [
      { label: 'Matched / Synced', count: synced, pct: Math.round((synced / denom) * 100), color: T.success },
      { label: 'Pending', count: pending, pct: Math.round((pending / denom) * 100), color: T.warning },
      { label: 'Mismatch', count: mismatch, pct: Math.round((mismatch / denom) * 100), color: '#EA580C' },
      { label: 'Retry Needed', count: failed, pct: Math.round((failed / denom) * 100), color: T.danger },
    ];
  }, [sum]);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={dash.isRefetching || boot.isRefetching}
          onRefresh={() => {
            void Promise.all([boot.refetch(), dash.refetch(), reports.refetch(), refreshQueueCount()]);
          }}
        />
      }
    >
      {boot.isError || dash.isError ? (
        <Card title="Connection Issue">
          <Text style={styles.meta}>
            {(boot.error as Error)?.message || (dash.error as Error)?.message || 'Unable to sync latest data.'}
          </Text>
          <View style={{ marginTop: 10 }}>
            <PrimaryButton
              label="Retry Sync"
              iconName="refresh-outline"
              variant="secondary"
              onPress={() => void Promise.all([boot.refetch(), dash.refetch(), reports.refetch()])}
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
              <Text style={styles.meta}>
                {user?.email || 'Loading…'} • Role: {user?.role || 'EMPLOYEE'}
              </Text>
            </View>
            <ProfileBadge name={user?.name} email={user?.email} avatarUrl={user?.avatarUrl} />
          </View>

          <View style={styles.kpiGrid}>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiNum}>{totalCount}</Text>
              <Text style={styles.kpiLbl}>Submitted</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiNum}>{sum?.pendingCount ?? 0}</Text>
              <Text style={styles.kpiLbl}>Pending</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={[styles.kpiNum, { color: T.success }]}>{sum?.syncedCount ?? 0}</Text>
              <Text style={styles.kpiLbl}>Matched</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={[styles.kpiNum, { color: '#EA580C' }]}>{sum?.mismatchCount ?? 0}</Text>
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
        {totalCount === 0 ? (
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
        {categoryBars.length === 0 ? (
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
        {(sum?.recentRecords || []).map((r) => (
          <Pressable
            key={r.reimbursementId}
            onPress={() => stackNav.navigate('SubmissionDetail', { id: r.reimbursementId })}
            style={styles.recItem}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.recTitle}>{r.reimbursementId}</Text>
              <Text style={styles.meta}>
                {r.expenseDate} • {r.expenseType} • {sym}
                {r.enteredAmount.toFixed(2)}
              </Text>
            </View>
            <StatusBadge status={r.status} />
          </Pressable>
        ))}
        {!sum?.recentRecords?.length ? <Text style={styles.meta}>No submissions yet.</Text> : null}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  content: { padding: 16, paddingBottom: 32 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  welcome: { fontSize: 19, fontWeight: '800', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted, marginTop: 2 },
  kpiGrid: { flexDirection: 'row', gap: 8, marginTop: 14 },
  kpiBox: {
    flex: 1,
    backgroundColor: T.warmSurface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: T.border,
    padding: 10,
    alignItems: 'center',
  },
  kpiNum: { fontSize: 18, fontWeight: '800', color: T.primary },
  kpiLbl: { fontSize: 11, fontWeight: '600', color: T.muted, marginTop: 2 },
  queueText: { fontSize: 13.5, fontWeight: '600', color: T.warning },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  barLabel: { fontSize: 13, fontWeight: '600', color: T.deepGreen },
  barVal: { fontSize: 12.5, fontWeight: '700', color: T.secondary },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: '#ECF2ED', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  recItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  recTitle: { fontSize: 14, fontWeight: '700', color: T.deepGreen },
});
