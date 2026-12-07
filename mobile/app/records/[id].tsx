import React, { useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../src/api/client';
import { Card, PrimaryButton, StatusBadge } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';

export default function RecordDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['record', id], queryFn: () => mobileApi.getRecord(String(id)), enabled: Boolean(id) });
  const [note, setNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const r = q.data?.record;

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
      Alert.alert('Submitted', 'Mismatch justification recorded.');
    });
  }

  async function handleRetry() {
    if (!r) return;
    await runAction('retry', async () => {
      await mobileApi.retryRecord(r.reimbursementId);
      qc.invalidateQueries({ queryKey: ['record', id] });
      Alert.alert('Retried', 'Submission retried safely.');
    });
  }

  async function handleFixAutomatically() {
    if (!r) return;
    await runAction('autofix', async () => {
      await mobileApi.adminFixDuplicates();
      if (r.status === 'FAILED_RETRYABLE' || r.status === 'SYNCED_NOTIFICATION_FAILED') {
        await mobileApi.retryRecord(r.reimbursementId);
      }
      qc.invalidateQueries({ queryKey: ['record', id] });
      qc.invalidateQueries({ queryKey: ['records'] });
      Alert.alert('Fixed Automatically', 'Duplicate row conflict repaired and pending entry synced.');
    });
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      {r ? (
        <Card title={r.reimbursementId}>
          <StatusBadge status={r.status} />
          <Text style={styles.line}>Date: {r.expenseDate}</Text>
          <Text style={styles.line}>Type: {r.expenseType} • {r.location}</Text>
          <Text style={styles.line}>Amount: ₹{r.enteredAmount.toFixed(2)} ({r.amountCheck})</Text>
          <Text style={styles.line}>Details: {r.expenseDetails}</Text>
          <Text style={styles.line}>Sheet Row: {r.targetRow ?? 'Pending'}</Text>
          {r.errorMessage ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>
                {r.errorCode ? `[${r.errorCode}] ` : ''}{r.errorMessage}
              </Text>
            </View>
          ) : null}
          {r.driveUrl || r.gpayUrl || r.sheetUrl || r.driveFolderUrl ? (
            <View style={{ gap: 8, marginTop: 12 }}>
              {r.sheetUrl ? (
                <PrimaryButton label={r.targetRow ? `Open Excel / Sheet (Row ${r.targetRow})` : 'Open Excel / Sheet Tab'} variant="secondary" onPress={() => Linking.openURL(r.sheetUrl!)} />
              ) : null}
              {r.driveFolderUrl ? (
                <PrimaryButton label="Open Drive Folder" variant="secondary" onPress={() => Linking.openURL(r.driveFolderUrl!)} />
              ) : null}
              {r.driveUrl ? (
                <PrimaryButton label="Open Bill in Drive" variant="secondary" onPress={() => Linking.openURL(r.driveUrl.split('\n')[0])} />
              ) : null}
              {r.gpayUrl ? (
                <PrimaryButton label="Open Comment Attachment [Attached]" variant="secondary" onPress={() => Linking.openURL(r.gpayUrl)} />
              ) : null}
            </View>
          ) : null}
          <Text style={styles.label}>Comments / Mismatch Justification</Text>
          <TextInput value={note} onChangeText={setNote} placeholder={r.comments || 'Enter comment or mismatch explanation'} style={styles.input} />
          <View style={{ gap: 10 }}>
            <PrimaryButton label="Save Comment" onPress={handleSaveComment} loading={busyAction === 'comment'} disabled={Boolean(busyAction)} />
            {r.status === 'NEEDS_JUSTIFICATION' ? (
              <PrimaryButton label="Submit Mismatch Justification" variant="secondary" onPress={handleJustify} loading={busyAction === 'justify'} disabled={Boolean(busyAction)} />
            ) : null}
            {r.duplicateRowConflict ? (
              <PrimaryButton label="Fix Duplicate Automatically" onPress={handleFixAutomatically} loading={busyAction === 'autofix'} disabled={Boolean(busyAction)} />
            ) : null}
            {r.status === 'FAILED_RETRYABLE' || r.status === 'SYNCED_NOTIFICATION_FAILED' ? (
              <PrimaryButton label="Retry Submission" variant="secondary" onPress={handleRetry} loading={busyAction === 'retry'} disabled={Boolean(busyAction)} />
            ) : null}
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  line: { fontSize: 14, color: T.text, marginTop: 8 },
  label: { fontSize: 13, fontWeight: '700', color: T.secondary, marginTop: 14, marginBottom: 6 },
  input: { minHeight: 46, borderWidth: 1, borderColor: T.border, borderRadius: 10, padding: 10, marginBottom: 12, backgroundColor: '#fff' },
  errBox: { marginTop: 10, padding: 10, borderRadius: 8, backgroundColor: '#FFF1F2', borderWidth: 1, borderColor: '#FECACA' },
  errText: { fontSize: 12.5, color: T.danger, lineHeight: 18, fontWeight: '600' },
});
