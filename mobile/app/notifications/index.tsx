import React from 'react';
import { Alert, FlatList, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, EmptyState, PrimaryButton, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';

export default function NotificationsScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => mobileApi.listNotifications() });
  const [busyId, setBusyId] = React.useState<string | null>(null);

  async function markRead(id: string) {
    if (busyId) return;
    setBusyId(id);
    try {
      await mobileApi.markNotificationRead(id);
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={q.data?.items || []}
        keyExtractor={(n) => n.notificationId}
        contentContainerStyle={{ padding: 16 }}
        ListEmptyComponent={<EmptyState title="All caught up" subtitle="No notifications yet." />}
        renderItem={({ item }) => (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={styles.title}>{item.title}</Text>
              <StatusBadge status={item.type} />
            </View>
            <Text style={styles.msg}>{item.message}</Text>
            {!item.read ? (
              <View style={{ marginTop: 10 }}>
                <PrimaryButton label="Mark as Read" variant="secondary" loading={busyId === item.notificationId} disabled={Boolean(busyId)} onPress={() => markRead(item.notificationId)} />
              </View>
            ) : null}
          </Card>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  title: { fontSize: 15, fontWeight: '700', color: T.deepGreen, flex: 1 },
  msg: { fontSize: 13.5, color: T.text },
});
