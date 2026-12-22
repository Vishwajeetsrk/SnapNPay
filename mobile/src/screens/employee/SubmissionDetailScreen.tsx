import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import {
  DriveAttachmentStrip,
  extractCommentPhotoUrls,
  stripCommentPhotoTag,
} from '../../components/DriveAttachmentStrip';
import {
  buildMobileFieldOptionMap,
  getOptionsForFieldMobile,
  SearchableDropdownField,
} from '../../components/MobileDropdownField';
import { Card, PrimaryButton, SkeletonCard, StatusBadge } from '../../components/UiComponents';
import { GlassCalendarModal } from '../../components/GlassCalendarModal';
import { SuccessPopup } from '../../components/SuccessPopup';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import type { MainStackParamList } from '../../navigation/types';
import { flushOfflineQueue, loadOfflineQueue, type QueuedExpenseSubmission } from '../../services/offlineQueue';
import { getTimelineStepsForLocalQueueItem, humanizeSyncError } from '../../services/submissionState';
import { resolvePreviewImageUri } from '../../services/mediaPicker';
import { formatIsoToDmyNamed, formatIsoToDmyNumeric, parseFlexibleDateToIso } from '../../utils/dateFormat';
import { readLocalFileSafe } from './syncHelpers';

type Props = NativeStackScreenProps<MainStackParamList, 'SubmissionDetail'>;

export function SubmissionDetailScreen({ route, navigation }: Props) {
  const { id } = route.params;
  const isLocalDraft = id.startsWith('MOB-') || id.startsWith('WEB-');
  const qc = useQueryClient();

  const cachedFallbackRecord = (() => {
    if (!id || isLocalDraft) return undefined;
    const direct = qc.getQueryData<{ record?: import('../../types/models').MobileExpenseRecord }>(['record', id])?.record;
    if (direct) return direct;
    const listQueries = qc.getQueriesData<{ items?: import('../../types/models').MobileExpenseRecord[] }>({ queryKey: ['records'] });
    for (const [, data] of listQueries) {
      const hit = data?.items?.find((item) => item.reimbursementId === id);
      if (hit) return hit;
    }
    const dash = qc.getQueryData<{ summary?: { recentRecords?: import('../../types/models').MobileExpenseRecord[] } }>(['dashboard']);
    return dash?.summary?.recentRecords?.find((item) => item.reimbursementId === id);
  })();

  const q = useQuery({
    queryKey: ['record', id],
    queryFn: () => mobileApi.getRecord(id),
    enabled: Boolean(id) && !isLocalDraft,
    placeholderData: cachedFallbackRecord ? { record: cachedFallbackRecord } : undefined,
    retry: 1,
  });
  const [localItem, setLocalItem] = useState<QueuedExpenseSubmission | null>(null);
  const [note, setNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionElapsedSec, setActionElapsedSec] = useState(0);
  const [editing, setEditing] = useState(false);
  const [showEditCal, setShowEditCal] = useState(false);
  const [editDate, setEditDate] = useState('');
  const [editType, setEditType] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editCci, setEditCci] = useState('');
  const [editTransport, setEditTransport] = useState('');
  const [editProject, setEditProject] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDetails, setEditDetails] = useState('');
  const [editComments, setEditComments] = useState('');
  const [previewModal, setPreviewModal] = useState<{ uri: string; name: string } | null>(null);
  const [popup, setPopup] = useState<{ visible: boolean; title: string; message?: string }>({ visible: false, title: '' });
  const r = q.data?.record ?? cachedFallbackRecord;

  const bootstrapQuery = useQuery({
    queryKey: ['bootstrap'],
    queryFn: () => mobileApi.getBootstrap(),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const boot = bootstrapQuery.data ?? qc.getQueryData<{
    user?: { role?: string };
    branding?: { allowFutureDates?: boolean; maxAmountInr?: number; currencySymbol?: string };
    lists?: Array<{ field: string; value: string; displayLabel?: string; active?: boolean }>;
  }>(['bootstrap']);
  const isAdminOrFinance = boot?.user?.role === 'ADMIN' || boot?.user?.role === 'FINANCE';

  const byFieldMap = useMemo(() => buildMobileFieldOptionMap(boot?.lists || []), [boot?.lists]);
  const typeOptions = useMemo(() => getOptionsForFieldMobile(byFieldMap, 'Type of expense'), [byFieldMap]);
  const locationOptions = useMemo(() => getOptionsForFieldMobile(byFieldMap, 'Location'), [byFieldMap]);
  const cciOptions = useMemo(() => getOptionsForFieldMobile(byFieldMap, 'CCI Name'), [byFieldMap]);
  const transportOptions = useMemo(() => getOptionsForFieldMobile(byFieldMap, 'Mode of transport'), [byFieldMap]);
  const projectOptions = useMemo(() => getOptionsForFieldMobile(byFieldMap, 'Project/Admin'), [byFieldMap]);

  useEffect(() => {
    if (!busyAction) {
      setActionElapsedSec(0);
      return;
    }
    const started = Date.now();
    setActionElapsedSec(1);
    const iv = setInterval(() => {
      setActionElapsedSec(Math.max(1, Math.round((Date.now() - started) / 1000)));
    }, 1000);
    return () => clearInterval(iv);
  }, [busyAction]);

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

  async function handleAdminReview(decision: 'APPROVE' | 'MISMATCH') {
    if (!r) return;
    if (decision === 'MISMATCH' && !note.trim()) {
      Alert.alert('Issue Note Required', 'Enter what is wrong in the note box so the employee receives it.');
      return;
    }
    await runAction(`review-${decision}`, async () => {
      if (decision === 'APPROVE') setEditing(false);
      const res = await mobileApi.adminReviewRecord(r.reimbursementId, {
        decision,
        issueNote: decision === 'MISMATCH' ? note.trim() : undefined,
      });
      const updatedRec = res?.record || {
        ...r,
        amountCheck: decision === 'APPROVE' ? 'MATCH' : 'MISMATCH',
        status: decision === 'APPROVE' ? 'SYNCED' : 'NEEDS_JUSTIFICATION',
      };
      qc.setQueryData(['record', id], { record: updatedRec });
      qc.setQueriesData<{ items?: import('../../types/models').MobileExpenseRecord[]; total?: number; page?: number; totalPages?: number }>(
        { queryKey: ['records'] },
        (old) =>
          old?.items
            ? { ...old, items: old.items.map((item) => (item.reimbursementId === updatedRec.reimbursementId ? { ...item, ...updatedRec } : item)) }
            : old
      );
      qc.invalidateQueries({ queryKey: ['record', id] });
      qc.invalidateQueries({ queryKey: ['records'] });
      void qc.refetchQueries({ queryKey: ['records'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setPopup({
        visible: true,
        title: decision === 'APPROVE' ? 'Approved (Matched)' : 'Mismatch Flagged',
        message: decision === 'APPROVE' ? 'Expense marked Approved in Submissions & Google Sheet.' : 'Issue flagged and sent to employee via email.',
      });
    });
  }

  async function handleAdminDelete() {
    if (busyAction) return;
    Alert.alert(
      'Delete Expense Claim',
      `Permanently remove claim ${id} from its Google Sheet row and trash only its linked bills, payment proof, and comment photo? The audit log is retained.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusyAction('delete');
            try {
              await mobileExtendedApi.deleteRecord(id);
              qc.invalidateQueries({ queryKey: ['records'] });
              qc.invalidateQueries({ queryKey: ['dashboard'] });
              setPopup({
                visible: true,
                title: 'Expense Deleted',
                message: `Claim ${id} and its linked Drive uploads were deleted.`,
              });
              setTimeout(() => {
                navigation.goBack();
              }, 1200);
            } catch (err) {
              Alert.alert('Delete Error', err instanceof Error ? err.message : String(err));
            } finally {
              setBusyAction(null);
            }
          },
        },
      ]
    );
  }

  async function handleSaveEdit() {
    if (!r) return;
    const amt = Number(editAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      Alert.alert('Invalid Amount', 'Enter a valid expense amount greater than 0.');
      return;
    }
    if (!editType.trim() || !editLocation.trim()) {
      Alert.alert('Required Fields', 'Select both Type of Expense and Location.');
      return;
    }
    const parsedIsoDate = parseFlexibleDateToIso(editDate) || r.expenseDate;
    if (editDate.trim() && !parseFlexibleDateToIso(editDate)) {
      Alert.alert('Invalid Date', 'Enter date as DD-MM-YYYY (e.g. 22-12-2026).');
      return;
    }
    await runAction('save-edit', async () => {
      const started = Date.now();
      const photoTags = extractCommentPhotoUrls(r.comments);
      const preservedCommentText =
        editComments.trim() +
        (!(r as { commentUrl?: string }).commentUrl && photoTags.length
          ? `${editComments.trim() ? '\n' : ''}[Photo: ${photoTags[0]}]`
          : '');
      const res = await mobileApi.updateRecord(r.reimbursementId, {
        expenseDate: parsedIsoDate,
        expenseType: editType.trim() || r.expenseType,
        location: editLocation.trim() || r.location,
        cciName: editCci.trim(),
        modeOfTransport: editTransport.trim(),
        projectAdmin: editProject.trim(),
        enteredAmount: amt,
        expenseDetails: editDetails.trim() || r.expenseDetails,
        comments: preservedCommentText,
      });
      const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
      const updatedRec = res?.record || {
        ...r,
        expenseDate: parsedIsoDate,
        expenseType: editType.trim() || r.expenseType,
        location: editLocation.trim() || r.location,
        cciName: editCci.trim(),
        modeOfTransport: editTransport.trim(),
        projectAdmin: editProject.trim(),
        enteredAmount: amt,
        expenseDetails: editDetails.trim() || r.expenseDetails,
        comments: editComments.trim(),
      };
      qc.setQueryData(['record', id], { record: updatedRec });
      qc.setQueriesData<{ items?: import('../../types/models').MobileExpenseRecord[]; total?: number; page?: number; totalPages?: number }>(
        { queryKey: ['records'] },
        (old) =>
          old?.items
            ? { ...old, items: old.items.map((item) => (item.reimbursementId === updatedRec.reimbursementId ? { ...item, ...updatedRec } : item)) }
            : old
      );
      setEditing(false);
      qc.invalidateQueries({ queryKey: ['record', id] });
      qc.invalidateQueries({ queryKey: ['records'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setPopup({
        visible: true,
        title: 'Expense Updated & Sheet Synced!',
        message: `Saved directly to Google Sheet${updatedRec.targetRow ? ` (Row ${updatedRec.targetRow})` : ''} in ${elapsedSec}s.`,
      });
    });
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ padding: 16, paddingBottom: 48, maxWidth: 880, width: '100%', alignSelf: 'center' }}
    >
      {isLocalDraft ? (
        localItem ? (
          <Card title="Local Device Submission">
            <StatusBadge status={localItem.syncStatus} />
            <Text style={styles.line}>
              Timeline: {getTimelineStepsForLocalQueueItem(localItem.syncStatus).join(' → ')}
            </Text>
            <Text style={styles.line}>Draft ID: {localItem.clientRequestId}</Text>
            <Text style={styles.line}>Date: {formatIsoToDmyNamed(String(localItem.payload.expenseDate || ''))} ({formatIsoToDmyNumeric(String(localItem.payload.expenseDate || ''))})</Text>
            <Text style={styles.line}>
              Type: {String(localItem.payload.expenseType || '—')} • {String(localItem.payload.location || '—')}
            </Text>
            <Text style={styles.line}>
              Amount: ₹{Number(localItem.payload.enteredAmount || 0).toFixed(2)}
            </Text>
            <Text style={styles.line}>Details: {String(localItem.payload.expenseDetails || '—')}</Text>
            <Text style={styles.line}>Attachments Saved: {localItem.attachments.length} file(s)</Text>
            {localItem.attachments.length > 0 ? (
              <View style={{ marginTop: 10, gap: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: T.primary }}>Draft Bills &amp; Comment Files ({localItem.attachments.length}):</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  {localItem.attachments.map((att) => {
                    const thumbUri = resolvePreviewImageUri(att);
                    return (
                      <Pressable
                        key={att.id}
                        onPress={() => {
                          if (att.driveUrl && !thumbUri) {
                            void Linking.openURL(att.driveUrl);
                          } else if (thumbUri) {
                            setPreviewModal({ uri: thumbUri, name: att.filename });
                          } else if (att.driveUrl) {
                            void Linking.openURL(att.driveUrl);
                          }
                        }}
                        style={{ width: 112, borderRadius: 10, borderWidth: 1, borderColor: T.border, overflow: 'hidden', backgroundColor: '#FFF' }}
                      >
                        {thumbUri ? (
                          <Image source={{ uri: thumbUri }} style={{ width: 112, height: 100 }} resizeMode="cover" />
                        ) : (
                          <View style={{ width: 112, height: 100, backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center' }}>
                            <Ionicons name="document-text-outline" size={32} color={T.primary} />
                          </View>
                        )}
                        <View style={{ padding: 6 }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: T.primary }} numberOfLines={1}>
                            {att.kind === 'BILL' ? 'Receipt Bill' : att.kind === 'GPAY' ? 'Payment Proof' : 'Comment Photo'}
                          </Text>
                          <Text style={{ fontSize: 9, color: T.muted }} numberOfLines={1}>{att.filename}</Text>
                          <Text style={{ fontSize: 8.5, color: att.driveUrl ? '#166534' : T.success, fontWeight: '700', marginTop: 2 }}>
                            {att.driveUrl ? 'Uploaded to Drive ✓' : `${Math.max(1, Math.round(att.fileSize / 1024))} KB • Tap preview`}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
            <Modal visible={Boolean(previewModal)} transparent animationType="fade" onRequestClose={() => setPreviewModal(null)}>
              <Pressable
                style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', alignItems: 'center', padding: 16 }}
                onPress={() => setPreviewModal(null)}
              >
                {previewModal ? (
                  <View style={{ width: '100%', alignItems: 'center' }}>
                    <Image source={{ uri: previewModal.uri }} style={{ width: '100%', height: 460, borderRadius: 12 }} resizeMode="contain" />
                    <Text style={{ color: '#fff', fontWeight: '700', marginTop: 10 }}>{previewModal.name}</Text>
                  </View>
                ) : null}
              </Pressable>
            </Modal>
            {localItem.lastError ? (
              <View style={styles.errBox}>
                <Text style={styles.errText}>Why it paused: {humanizeSyncError(localItem.lastError)}</Text>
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
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
            <StatusBadge status={r.status} />
            <StatusBadge
              status={
                String(r.amountCheck || '').toUpperCase() === 'MATCH'
                  ? 'APPROVED'
                  : String(r.amountCheck || '').toUpperCase() === 'MISMATCH'
                    ? 'MISMATCH'
                    : 'PENDING_CHECK'
              }
            />
          </View>
          <Text style={styles.line}>Date: {formatIsoToDmyNamed(r.expenseDate)} ({formatIsoToDmyNumeric(r.expenseDate)})</Text>
          <Text style={styles.line}>Type: {r.expenseType} • {r.location}</Text>
          <Text style={styles.line}>Amount: ₹{r.enteredAmount.toFixed(2)} ({r.amountCheck})</Text>
          <Text style={styles.line}>Details: {r.expenseDetails}</Text>
          {stripCommentPhotoTag(r.comments) ? (
            <Text style={styles.line}>Comment: {stripCommentPhotoTag(r.comments)}</Text>
          ) : null}
          <Text style={styles.line}>Sheet Row: {r.targetRow ?? 'Pending'}</Text>
          <DriveAttachmentStrip
            driveUrl={r.driveUrl}
            gpayUrl={r.gpayUrl}
            commentUrl={(r as { commentUrl?: string }).commentUrl}
            comments={r.comments}
          />
          {r.errorMessage ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>
                {r.errorCode ? `[${r.errorCode}] ` : ''}
                {r.errorMessage}
              </Text>
            </View>
          ) : null}
          {r.driveUrl || r.gpayUrl || (r as { commentUrl?: string }).commentUrl || extractCommentPhotoUrls(r.comments).length || r.sheetUrl || r.driveFolderUrl ? (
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
              {(r as { commentUrl?: string }).commentUrl || extractCommentPhotoUrls(r.comments).length ? (
                <PrimaryButton
                  label="Open Comment Photo in Drive"
                  variant="secondary"
                  onPress={() => Linking.openURL((r as { commentUrl?: string }).commentUrl || extractCommentPhotoUrls(r.comments)[0])}
                />
              ) : null}
            </View>
          ) : null}
          {String(r.amountCheck || 'PENDING').toUpperCase() !== 'MATCH' ? (
            <>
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
                <PrimaryButton
                  label={editing ? 'Cancel Edit' : 'Edit & Resubmit Expense'}
                  variant="secondary"
                  iconName="create-outline"
                  onPress={() => {
                    if (!editing) {
                      setEditDate(formatIsoToDmyNumeric(r.expenseDate || ''));
                      setEditType(r.expenseType || '');
                      setEditLocation(r.location || '');
                      setEditCci(r.cciName || '');
                      setEditTransport(r.modeOfTransport || '');
                      setEditProject(r.projectAdmin || '');
                      setEditAmount(String(r.enteredAmount ?? ''));
                      setEditDetails(r.expenseDetails || '');
                      setEditComments(stripCommentPhotoTag(r.comments));
                    }
                    setEditing((v) => !v);
                  }}
                />
              </View>
            </>
          ) : (
            <View style={{ marginBottom: 8, padding: 10, borderRadius: 10, backgroundColor: '#DCFCE7', borderWidth: 1, borderColor: '#86EFAC' }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#166534' }}>
                Approved (Matched) — Editing is locked
              </Text>
            </View>
          )}
            {editing && String(r.amountCheck || 'PENDING').toUpperCase() !== 'MATCH' ? (
              <View style={styles.editCard}>
                <Text style={styles.editSectionTitle}>Edit Full Expense Details</Text>

                <View>
                  <Text style={styles.editFieldLabel}>Date of Expense *</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TextInput
                      value={editDate}
                      onChangeText={setEditDate}
                      placeholder="DD-MM-YYYY"
                      style={[styles.editInput, { flex: 1, minWidth: 0 }]}
                    />
                    <Pressable
                      onPress={() => setShowEditCal(true)}
                      style={styles.editCalBtn}
                      accessibilityLabel="Open glass calendar"
                    >
                      <Ionicons name="calendar-outline" size={20} color="#46C8D7" />
                    </Pressable>
                  </View>
                </View>

                <GlassCalendarModal
                  visible={showEditCal}
                  value={parseFlexibleDateToIso(editDate) || (r.expenseDate || '')}
                  allowFutureDates={Boolean(boot?.branding?.allowFutureDates)}
                  onSelect={(iso) => {
                    setEditDate(formatIsoToDmyNumeric(iso));
                    setShowEditCal(false);
                  }}
                  onClose={() => setShowEditCal(false)}
                />

                <SearchableDropdownField
                  label="Type of Expense"
                  options={typeOptions}
                  value={editType}
                  placeholder="Select expense type"
                  required
                  compact
                  onSelect={setEditType}
                />

                <SearchableDropdownField
                  label="Location"
                  options={locationOptions}
                  value={editLocation}
                  placeholder="Select city / location"
                  required
                  compact
                  onSelect={setEditLocation}
                />

                <SearchableDropdownField
                  label="CCI Name"
                  options={cciOptions}
                  value={editCci}
                  placeholder="Select CCI (optional)"
                  compact
                  onSelect={setEditCci}
                />

                <SearchableDropdownField
                  label="Mode of Transport"
                  options={transportOptions}
                  value={editTransport}
                  placeholder="Select transport mode"
                  compact
                  onSelect={setEditTransport}
                />

                <SearchableDropdownField
                  label="Project / Admin"
                  options={projectOptions}
                  value={editProject}
                  placeholder="Select project / admin"
                  compact
                  onSelect={setEditProject}
                />

                <View>
                  <Text style={styles.editFieldLabel}>Amount (INR) *</Text>
                  <TextInput
                    value={editAmount}
                    onChangeText={setEditAmount}
                    keyboardType="decimal-pad"
                    placeholder="Amount in INR"
                    style={styles.editInput}
                  />
                </View>

                <View>
                  <Text style={styles.editFieldLabel}>Expense Details *</Text>
                  <TextInput
                    value={editDetails}
                    onChangeText={setEditDetails}
                    placeholder="Purpose / description"
                    style={[styles.editInput, { minHeight: 62, textAlignVertical: 'top' }]}
                    multiline
                  />
                </View>

                <View>
                  <Text style={styles.editFieldLabel}>Comments</Text>
                  <TextInput
                    value={editComments}
                    onChangeText={setEditComments}
                    placeholder="Optional comment for Finance"
                    style={styles.editInput}
                  />
                </View>

                {busyAction === 'save-edit' ? (
                  <View style={styles.syncTimerBox}>
                    <ActivityIndicator size="small" color={T.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.syncTimerTitle}>
                        Updating Registry &amp; Google Sheet… ({actionElapsedSec}s)
                      </Text>
                      <Text style={styles.syncTimerSub}>
                        {actionElapsedSec >= 15
                          ? 'Google Workspace is taking slightly longer — still syncing safely…'
                          : 'Typical update takes 4–12s depending on Google Sheets response.'}
                      </Text>
                    </View>
                  </View>
                ) : null}

                <PrimaryButton
                  label={busyAction === 'save-edit' ? `Saving to Sheet (${actionElapsedSec}s)…` : 'Save & Resubmit'}
                  iconName="checkmark-circle-outline"
                  onPress={() => void handleSaveEdit()}
                  loading={busyAction === 'save-edit'}
                  disabled={Boolean(busyAction)}
                />
              </View>
            ) : null}
            {isAdminOrFinance ? (
              <View style={{ gap: 8, marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: T.border }}>
                <Text style={{ fontWeight: '700', fontSize: 12.5, color: T.deepGreen }}>Admin Quick Review</Text>
                {String(r.amountCheck || '').toUpperCase() === 'MATCH' ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: '#DCFCE7', borderWidth: 1, borderColor: '#86EFAC' }}>
                    <Ionicons name="checkmark-done-circle" size={18} color="#166534" />
                    <Text style={{ color: '#166534', fontWeight: '700', fontSize: 12.5 }}>
                      Expense Approved (Checked &amp; Matched)
                    </Text>
                  </View>
                ) : null}
                <PrimaryButton
                  label={String(r.amountCheck || '').toUpperCase() === 'MATCH' ? 'Approved (Matched) ✓' : 'Approve (Mark Matched)'}
                  iconName="checkmark-done-outline"
                  onPress={() => void handleAdminReview('APPROVE')}
                  loading={busyAction === 'review-APPROVE'}
                  disabled={Boolean(busyAction)}
                />
                <PrimaryButton
                  label="Flag Mismatch & Email User"
                  variant="secondary"
                  iconName="alert-circle-outline"
                  onPress={() => void handleAdminReview('MISMATCH')}
                  loading={busyAction === 'review-MISMATCH'}
                  disabled={Boolean(busyAction)}
                />
                <PrimaryButton
                  label="Delete Claim (Sheet & Drive)"
                  variant="danger"
                  iconName="trash-outline"
                  onPress={() => void handleAdminDelete()}
                  loading={busyAction === 'delete'}
                  disabled={Boolean(busyAction)}
                />
              </View>
            ) : null}
        </Card>
      ) : q.isError ? (
        <Card title="Could Not Load Details">
          <Text style={styles.line}>
            {q.error instanceof Error ? q.error.message : `Unable to load ${id} right now. Check connection and retry.`}
          </Text>
          <View style={{ marginTop: 12 }}>
            <PrimaryButton label="Retry Now" iconName="refresh-outline" onPress={() => void q.refetch()} />
          </View>
        </Card>
      ) : (
        <Card title="Record Not Found">
          <Text style={styles.line}>Could not load details for {id}.</Text>
        </Card>
      )}
      <SuccessPopup
        visible={popup.visible}
        title={popup.title}
        message={popup.message}
        onClose={() => setPopup({ visible: false, title: '' })}
      />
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
  editCard: {
    gap: 10,
    marginTop: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: T.border,
  },
  editSectionTitle: { fontWeight: '800', fontSize: 13.5, color: T.deepGreen },
  editFieldLabel: { fontSize: 12, fontWeight: '700', color: T.deepGreen, marginBottom: 4 },
  editInput: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#fff',
    fontSize: 14,
    color: T.text,
  },
  editCalBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#07080A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncTimerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  syncTimerTitle: { fontSize: 12.5, fontWeight: '700', color: '#1E3A8A' },
  syncTimerSub: { fontSize: 11.5, color: '#1D4ED8', marginTop: 2 },
});
