import React from 'react';
import { FlatList, Linking, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, EmptyState, PrimaryButton, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';

export default function DocumentsScreen() {
  const docs = useQuery({ queryKey: ['documents'], queryFn: () => mobileApi.listDocuments() });

  return (
    <View style={styles.root}>
      <FlatList
        data={docs.data?.items || []}
        keyExtractor={(d) => d.documentId}
        contentContainerStyle={{ padding: 16 }}
        ListEmptyComponent={<EmptyState title="No uploaded documents" subtitle="Attach receipts when creating an expense." />}
        renderItem={({ item }) => (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={styles.name}>{item.originalFilename}</Text>
              <StatusBadge status={item.status} />
            </View>
            <Text style={styles.meta}>{item.kind} • {Math.round(item.fileSize / 1024)} KB • Record: {item.recordId}</Text>
            <View style={{ marginTop: 10 }}>
              <PrimaryButton label="Open in Google Drive" variant="secondary" onPress={() => Linking.openURL(item.driveUrl)} />
            </View>
          </Card>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  name: { fontSize: 15, fontWeight: '700', color: T.deepGreen, flex: 1 },
  meta: { fontSize: 13, color: T.muted },
});
