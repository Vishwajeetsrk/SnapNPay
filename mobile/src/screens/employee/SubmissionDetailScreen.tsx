import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { Card, PrimaryButton, SkeletonCard, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import type { MainStackParamList } from '../../navigation/types';
import { flushOfflineQueue, loadOfflineQueue, type QueuedExpenseSubmission } from '../../services/offlineQueue';
import { getTimelineStepsForLocalQueueItem } from '../../services/submissionState';
import { readLocalFileSafe } from './syncHelpers';

type Props = NativeStackScreenProps<MainStackParamList, 'SubmissionDetail'>;

export function SubmissionDetailScreen({ route, navigation }: Props) {
  const { id } = route.params;
  const isLocalDraft = id.startsWith('MOB-') || id.startsWith('WEB-');
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['record', id],
    queryFn: () => mobileApi.getRecord(id),
    enabled: Boolean(id) && !isLocalDraft,
  });
  const [localItem, setLocalItem] = useState<QueuedExpenseSubmission | null>(null);
  const [note, setNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const r = q.data?.record;

  useEffect(() => {
    if (!isLocalDraft) return;
    void loadOfflineQueue().then((items) => {
      setLocalItem(items.find((x) => x.clientRequestId === id) || null);
    });
  }, [id, isLocalDraft]);

  async function handleRetryLocal() {
    if (!localItem || busyAction) return;
    setBusyAction('retry-local');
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
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['records'] });
      if (res.synced > 0 && res.syncedIds[0]) {
        navigation.replace('SubmissionDetail', { id: res.syncedIds[0] });
      } else {
        const refreshed = await loadOfflineQueue();
        setLocalItem(refreshed.find((x) => x.clientRequestId === id) || null);
        Alert.alert('Saved on device', 'Could not complete sync yet. Check internet connection and retry.');
      }
    } catch (err) {
      Alert.alert('Retry Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function runAction(actionKey: string, task: () => Promise<void>) {
    if (busyAction) return;
    setBusyAction(actionKey);
    try {
      await task();
    } catch (err) {
      Alert.alert('Action Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveComment() {
    if (!r) return;
    await runAction('comment', async () => {
      await mobileApi.updateRecord(r.reimbursementId, { comments: note || r.comments });
      qc.invalidateQueries({ queryKey: ['record', id] });
      Alert.alert('Updated', 'Record comments saved.');
    });
  }

  async function handleJustify() {
    if (!r) return;
    if (!note.trim()) {
      Alert.alert('Justification Required', 'Enter an explanation before submitting.');
      return;
    }
    await runAction('justify', async () => {
      await mobileApi.justifyRecord(r.reimbursementId, { comments: note.trim() });
      qc.invalidateQueries({ queryKey: ['record', id] });
      qc.invalidateQueries({ queryKey: ['records'] });
      Alert.alert('Submitted ✓', 'Mismatch justification recorded.');
    });
  }

  async function handleRetry() {
    if (!r) return;
    await runAction('retry', async () => {
      await mobileApi.retryRecord(r.reimbursementId);
      qc.invalidateQueries({ queryKey: ['record', id] });
      qc.invalidateQueries({ queryKey: ['records'] });
      Alert.alert('Retried', 'Submission retried safely.');
    });
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      {isLocalDraft ? (
        localItem ? (
          <Card title="Local Device Submission">
            <StatusBadge status={localItem.syncStatus} />
            <Text style={styles.line}>
              Timeline: {getTimelineStepsForLocalQueueItem(localItem.syncStatus).join(' → ')}
            </Text>
            <Text style={styles.line}>Draft ID: {localItem.clientRequestId}</Text>
            <Text style={styles.line}>Date: {String(localItem.payload.expenseDate || '—')}</Text>
            <Text style={styles.line}>
              Type: {String(localItem.payload.expenseType || '—')} • {String(localItem.payload.location || '—')}
            </Text>
            <Text style={styles.line}>
              Amount: ₹{Number(localItem.payload.enteredAmount || 0).toFixed(2)}
            </Text>
            <Text style={styles.line}>Details: {String(localItem.payload.expenseDetails || '—')}</Text>
            <Text style={styles.line}>Attachments Saved: {localItem.attachments.length} file(s)</Text>
            {localItem.lastError ? (
              <View style={styles.errBox}>
                <Text style={styles.errText}>[SNP-SUBMIT-001] {localItem.lastError}</Text>
              </View>
            ) : null}
            <View style={{ marginTop: 12 }}>
              <PrimaryButton
                label="Retry Now"
                iconName="refresh-outline"
                onPress={() => void handleRetryLocal()}
                loading={busyAction === 'retry-local'}
                disabled={Boolean(busyAction)}
              />
            </View>
          </Card>
        ) : (
          <Card title="Already Synced">
            <Text style={styles.line}>This offline draft was synced or removed from the local queue.</Text>
          </Card>
        )
      ) : q.isLoading ? (
        <SkeletonCard rows={5} />
      ) : r ? (
        <Card title={r.reimbursementId}>
          <StatusBadge status={r.status} />
          <Text style={styles.line}>Date: {r.expenseDate}</Text>
          <Text style={styles.line}>Type: {r.expenseType} • {r.location}</Text>
          <Text style={styles.line}>Amount: ₹{r.enteredAmount.toFixed(2)} ({r.amountCheck})</Text>
          <Text style={styles.line}>Details: {r.expenseDetails}</Text>
          <Text style={styles.line}>Sheet Row: {r.targetRow ?? 'Pending'}</Text>
          {(() => {
            const urls = [r.driveUrl, r.gpayUrl, (r as { commentUrl?: string }).commentUrl]
              .flatMap((u) => String(u || '').split('\n'))
              .map((u) => u.trim())
              .filter(Boolean);
            const thumbs = urls
              .map((u) => {
                const m = u.match(/[?&]id=([a-zA-Z0-9_-]+)|\/d\/([a-zA-Z0-9_-]+)/);
                return m ? { url: u, id: m[1] || m[2] } : null;
              })
              .filter((x): x is { url: string; id: string } => Boolean(x))
              .slice(0, 4);
            if (!thumbs.length) return null;
            return (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {thumbs.map((t, idx) => (
                    <TouchableOpacity key={`${t.id}-${idx}`} onPress={() => Linking.openURL(t.url)}>
                      <Image
                        source={{ uri: `https://drive.google.com/thumbnail?id=${encodeURIComponent(t.id)}&sz=w320` }}
                        style={{ width: 88, height: 88, borderRadius: 10, borderWidth: 1, borderColor: T.border, backgroundColor: '#fff' }}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            );
          })()}
          {r.errorMessage ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>
                {r.errorCode ? `[${r.errorCode}] ` : ''}
                {r.errorMessage}
              </Text>
            </View>
          ) : null}
          {r.driveUrl || r.gpayUrl || r.sheetUrl || r.driveFolderUrl ? (
            <View style={{ gap: 8, marginTop: 12 }}>
              {r.sheetUrl ? (
                <PrimaryButton
                  label={r.targetRow ? `Open Sheet (Row ${r.targetRow})` : 'Open Sheet Tab'}
                  variant="secondary"
                  onPress={() => Linking.openURL(r.sheetUrl!)}
                />
              ) : null}
              {r.driveFolderUrl ? (
                <PrimaryButton
                  label="Open Drive Folder"
                  variant="secondary"
                  onPress={() => Linking.openURL(r.driveFolderUrl!)}
                />
              ) : null}
              {r.driveUrl ? (
                <PrimaryButton
                  label="Open Bill in Drive"
                  variant="secondary"
                  onPress={() => Linking.openURL(r.driveUrl.split('\n')[0])}
                />
              ) : null}
              {r.gpayUrl ? (
                <PrimaryButton
                  label="Open Payment Proof in Drive"
                  variant="secondary"
                  onPress={() => Linking.openURL(r.gpayUrl.split('\n')[0])}
                />
              ) : null}
            </View>
          ) : null}
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Add justification or note…"
            style={styles.input}
            multiline
          />
          <View style={{ gap: 10 }}>
            {r.status === 'NEEDS_JUSTIFICATION' ? (
              <PrimaryButton
                label="Submit Mismatch Justification"
                onPress={handleJustify}
                loading={busyAction === 'justify'}
                disabled={Boolean(busyAction)}
              />
            ) : null}
            {r.status === 'FAILED_RETRYABLE' || r.status === 'SYNCED_NOTIFICATION_FAILED' ? (
              <PrimaryButton
                label="Retry Sync Now"
                onPress={handleRetry}
                loading={busyAction === 'retry'}
                disabled={Boolean(busyAction)}
              />
            ) : null}
            <PrimaryButton
              label="Save Comment"
              variant="secondary"
              onPress={handleSaveComment}
              loading={busyAction === 'comment'}
              disabled={Boolean(busyAction)}
            />
          </View>
        </Card>
      ) : (
        <Card title="Record Not Found">
          <Text style={styles.line}>Could not load details for {id}.</Text>
        </Card>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  line: { fontSize: 14, color: T.text, marginTop: 6 },
  errBox: {
    marginTop: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
  },
  errText: { fontSize: 12.5, color: T.danger, fontWeight: '600' },
  input: {
    minHeight: 80,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 10,
    padding: 10,
    marginTop: 12,
    marginBottom: 12,
    backgroundColor: '#fff',
    textAlignVertical: 'top',
  },
});
