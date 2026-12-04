import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, PrimaryButton, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';

export default function ReportsAndAdminScreen() {
  const router = useRouter();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const reports = useQuery({ queryKey: ['reports'], queryFn: () => mobileApi.getReports() });
  const isPrivileged = boot.data?.user.role === 'ADMIN' || boot.data?.user.role === 'FINANCE';
  const health = useQuery({
    queryKey: ['adminHealth'],
    queryFn: () => mobileApi.adminGetHealth(),
    enabled: Boolean(isPrivileged),
  });
  const [dupStatus, setDupStatus] = useState('');
  const [busyDup, setBusyDup] = useState(false);

  async function handleVerifyDuplicates() {
    setBusyDup(true);
    try {
      const res = await mobileApi.adminVerifyDuplicates();
      const dups = res.verification.duplicates?.length || 0;
      const miss = res.verification.missingInSheet?.length || 0;
      setDupStatus(
        !dups && !miss
          ? `Verified ${res.verification.checkedSyncedCount} row(s): Web & Excel match.`
          : `Found ${dups} duplicate row conflict(s) and ${miss} missing Excel row(s).`
      );
    } catch (e) {
      Alert.alert('Verify Failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusyDup(false);
    }
  }

  async function handleFixDuplicates() {
    setBusyDup(true);
    try {
      const res = await mobileApi.adminFixDuplicates();
      setDupStatus(`Fixed: detached ${res.result.detachedCount}, re-synced ${res.result.reSyncedCount}, failed ${res.result.failedCount}.`);
      Alert.alert('Done', 'Duplicate row check and re-sync complete.');
    } catch (e) {
      Alert.alert('Fix Failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusyDup(false);
    }
  }

  const rep = reports.data?.report;

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      <Card title="Notifications & Account">
        <View style={{ gap: 10 }}>
          <PrimaryButton label="Notifications Inbox" iconName="notifications-outline" variant="secondary" onPress={() => router.push('/notifications')} />
          <PrimaryButton label="Profile & Settings" iconName="settings-outline" variant="secondary" onPress={() => router.push('/settings')} />
        </View>
      </Card>

      <Card title="Expense Summary Report">
        <Text style={styles.meta}>Total Claims: {rep?.totalRecords ?? 0} • Total Amount: ₹{(rep?.totalAmount ?? 0).toFixed(2)}</Text>
        {Object.entries(rep?.byCategory || {}).map(([cat, stats]) => (
          <View key={cat} style={styles.row}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="document-text-outline" size={16} color={T.primary} />
              <Text style={styles.cat}>{cat}</Text>
            </View>
            <Text style={styles.meta}>{stats.count} claims • ₹{stats.amount.toFixed(2)}</Text>
          </View>
        ))}
      </Card>

      {isPrivileged ? (
        <Card title="Admin Management & Health">
          <View style={{ gap: 10, marginBottom: 12 }}>
            <PrimaryButton label="Manage Users & Sheet/Drive Mappings" iconName="people-outline" onPress={() => router.push('/admin/users')} />
            <PrimaryButton label="Manage Dropdown Options" iconName="list-outline" variant="secondary" onPress={() => router.push('/admin/dropdowns')} />
            <PrimaryButton label="Verify Web vs Excel Duplicates" iconName="git-compare-outline" variant="secondary" loading={busyDup} onPress={handleVerifyDuplicates} />
            <PrimaryButton label="Fix & Re-sync Duplicates" iconName="build-outline" variant="secondary" loading={busyDup} onPress={handleFixDuplicates} />
            {dupStatus ? <Text style={styles.meta}>{dupStatus}</Text> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <Ionicons name="pulse-outline" size={16} color={T.primary} />
            <Text style={styles.meta}>Driver: {health.data?.health.driver || '—'}</Text>
          </View>
          {(health.data?.health.categories || []).map((c) => (
            <View key={c.name} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cat}>{c.name}</Text>
                <Text style={styles.meta}>{c.detail}</Text>
              </View>
              <StatusBadge status={c.status} />
            </View>
          ))}
        </Card>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  meta: { fontSize: 13, color: T.muted, marginTop: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#EFF4EF' },
  cat: { fontSize: 14, fontWeight: '700', color: T.deepGreen },
});
