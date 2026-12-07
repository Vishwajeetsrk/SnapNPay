import React from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, PrimaryButton, ProfileBadge, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';
import { signOutNativeGoogleSafely } from '../../src/services/authService';
import { clearSessionToken } from '../../src/services/secureSession';

export default function DashboardScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => mobileApi.getDashboard() });

  const sum = dash.data?.summary;
  const user = boot.data?.user;
  const sym = boot.data?.branding.currencySymbol || '₹';

  async function handleLogout() {
    await signOutNativeGoogleSafely();
    await clearSessionToken();
    qc.clear();
    router.replace('/(auth)/login');
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={dash.isRefetching || boot.isRefetching}
          onRefresh={() => {
            void Promise.all([boot.refetch(), dash.refetch()]);
          }}
        />
      }
    >
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.welcome}>Welcome, {user?.name || 'Employee'}</Text>
            <Text style={styles.meta}>{user?.email} • Role: {user?.role}</Text>
          </View>
          <ProfileBadge name={user?.name} email={user?.email} avatarUrl={user?.avatarUrl} />
        </View>
        <View style={styles.kpiRow}>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiNum}>{sum?.totalCount ?? 0}</Text>
            <Text style={styles.kpiLbl}>Total</Text>
          </View>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiNum}>{sym}{(sum?.totalAmount ?? 0).toFixed(0)}</Text>
            <Text style={styles.kpiLbl}>Claimed</Text>
          </View>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiNum}>{sum?.syncedCount ?? 0}</Text>
            <Text style={styles.kpiLbl}>Synced</Text>
          </View>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiNum}>{sum?.mismatchCount ?? 0}</Text>
            <Text style={styles.kpiLbl}>Mismatch</Text>
          </View>
        </View>
      </Card>

      <Card title="Quick Actions">
        <View style={{ gap: 10 }}>
          <PrimaryButton label="New Reimbursement" iconName="add-circle-outline" onPress={() => router.push('/(tabs)/create')} />
          <PrimaryButton label="View My Expenses" iconName="receipt-outline" variant="secondary" onPress={() => router.push('/(tabs)/records')} />
          <PrimaryButton label="Upload / View Documents" iconName="folder-open-outline" variant="secondary" onPress={() => router.push('/(tabs)/documents')} />
          {user?.sheetUrl ? (
            <PrimaryButton label="Open My Excel / Sheet" iconName="grid-outline" variant="secondary" onPress={() => Linking.openURL(user.sheetUrl!)} />
          ) : null}
          {user?.driveFolderUrl || user?.driveFolderId ? (
            <PrimaryButton
              label="Open My Drive Folder"
              iconName="cloud-outline"
              variant="secondary"
              onPress={() => Linking.openURL(user.driveFolderUrl || `https://drive.google.com/drive/folders/${user.driveFolderId}`)}
            />
          ) : null}
          <PrimaryButton label="Sign Out" iconName="log-out-outline" variant="danger" onPress={handleLogout} />
        </View>
      </Card>

      <Card title="Recent Submissions">
        {(sum?.recentRecords || []).map((r) => (
          <View key={r.reimbursementId} style={styles.recItem}>
            <View style={{ flex: 1 }}>
              <Text style={styles.recTitle}>{r.reimbursementId}</Text>
              <Text style={styles.meta}>{r.expenseDate} • {r.expenseType} ({r.location}) • {sym}{r.enteredAmount}</Text>
            </View>
            <StatusBadge status={r.status} />
          </View>
        ))}
        {!sum?.recentRecords?.length ? <Text style={styles.meta}>No submissions yet.</Text> : null}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  content: { padding: 16, paddingBottom: 32 },
  welcome: { fontSize: 20, fontWeight: '800', color: T.deepGreen },
  meta: { fontSize: 13, color: T.muted, marginTop: 3 },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  kpiBox: { flex: 1, minWidth: '45%', backgroundColor: '#F6FAF6', borderRadius: 10, borderWidth: 1, borderColor: T.border, padding: 10, alignItems: 'center' },
  kpiNum: { fontSize: 18, fontWeight: '800', color: T.primary },
  kpiLbl: { fontSize: 12, color: T.muted, marginTop: 2 },
  recItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#EFF4EF' },
  recTitle: { fontSize: 14, fontWeight: '700', color: T.deepGreen },
});
