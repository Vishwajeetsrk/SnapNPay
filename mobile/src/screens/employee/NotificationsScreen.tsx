import React, { useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { Card, EmptyState, PrimaryButton, SkeletonCard, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';

export function NotificationsScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => mobileApi.listNotifications() });
  const [busyId, setBusyId] = useState<string | null>(null);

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
      {q.isLoading && !q.data ? (
        <View style={{ padding: 16 }}>
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </View>
      ) : (
        <FlatList
          data={q.data?.items || []}
          keyExtractor={(n) => n.notificationId}
          contentContainerStyle={{ padding: 16, paddingBottom: 108, maxWidth: 880, width: '100%', alignSelf: 'center' }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
          ListEmptyComponent={<EmptyState title="All caught up" subtitle="No notifications yet." />}
          renderItem={({ item }) => (
            <Card>
              <View style={styles.head}>
                <Text style={styles.title}>{item.title}</Text>
                <StatusBadge status={item.type} />
              </View>
              <Text style={styles.msg}>{item.message}</Text>
              {!item.read ? (
                <View style={{ marginTop: 10 }}>
                  <PrimaryButton
                    label="Mark as Read"
                    variant="secondary"
                    loading={busyId === item.notificationId}
                    disabled={Boolean(busyId)}
                    onPress={() => markRead(item.notificationId)}
                  />
                </View>
              ) : null}
            </Card>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', marginBottom: 6, gap: 8 },
  title: { fontSize: 15, fontWeight: '700', color: T.deepGreen, flex: 1 },
  msg: { fontSize: 13.5, color: T.text, lineHeight: 19 },
});
