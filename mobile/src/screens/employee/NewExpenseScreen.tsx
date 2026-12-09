import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { mobileApi } from '../../api/client';
import { Card, PrimaryButton } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import {
  captureOrPickReceiptImage,
  editReceiptImageCropRotate,
  MAX_BILL_FILES,
  pickReceiptDocumentFile,
  type SelectedReceiptFile,
  type UploadStage,
} from '../../services/mediaPicker';
import {
  clearFormDraft,
  enqueueOfflineSubmission,
  loadFormDraft,
  saveFormDraft,
  type LocalAttachmentDraft,
} from '../../services/offlineQueue';

const expenseSchema = z.object({
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date'),
  enteredAmount: z.number().positive('Enter a positive amount').max(100000),
  expenseType: z.string().min(1, 'Select Expense Type'),
  location: z.string().min(1, 'Select Location'),
  expenseDetails: z.string().min(3, 'Enter at least 3 characters for Expense Details'),
});

const STAGES = [
  { id: 1, label: 'Date' },
  { id: 2, label: 'Type' },
  { id: 3, label: 'Location' },
  { id: 4, label: 'CCI' },
  { id: 5, label: 'Transport' },
  { id: 6, label: 'Project' },
  { id: 7, label: 'Details' },
  { id: 8, label: 'Amount' },
  { id: 9, label: 'Receipt' },
  { id: 10, label: 'Proof' },
  { id: 11, label: 'Comments' },
  { id: 12, label: 'Review' },
  { id: 13, label: 'Submit' },
] as const;

function OptionChips({
  options,
  value,
  onSelect,
}: {
  options: Array<{ value: string; displayLabel: string }>;
  value: string;
  onSelect: (val: string) => void;
}) {
  if (!options.length) {
    return <Text style={styles.muted}>No active dropdown options configured for this field yet.</Text>;
  }
  return (
    <View style={styles.chipWrap}>
      {options.map((o) => {
        const active = value === o.value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onSelect(o.value)}
            style={[styles.chip, active && { backgroundColor: T.primary, borderColor: T.primary }]}
          >
            <Text style={[styles.chipText, active && { color: '#fff' }]}>{o.displayLabel || o.value}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function FileUploadRow({
  file,
  onEdit,
  onRemove,
  onRetry,
  disabled,
}: {
  file: SelectedReceiptFile;
  onEdit?: () => void;
  onRemove: () => void;
  onRetry?: () => void;
  disabled?: boolean;
}) {
  const isImage = file.mimeType.startsWith('image/');
  return (
    <View style={styles.fileCard}>
      <View style={styles.fileTop}>
        {isImage && file.localUri ? (
          <Image source={{ uri: file.localUri }} style={styles.thumb} />
        ) : (
          <View style={styles.pdfThumb}>
            <Ionicons name="document-text-outline" size={22} color={T.primary} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.fileName} numberOfLines={1}>
            {file.filename}
          </Text>
          <Text style={styles.fileMeta}>
            {Math.max(1, Math.round(file.fileSize / 1024))} KB • {file.stage} ({file.progress}%)
          </Text>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${file.progress}%`,
                  backgroundColor:
                    file.stage === 'FAILED' ? T.danger : file.stage === 'COMPLETE' ? T.success : T.primary,
                },
              ]}
            />
          </View>
          {file.errorMessage ? <Text style={styles.fileErr}>{file.errorMessage}</Text> : null}
        </View>
      </View>
      <View style={styles.fileActions}>
        {isImage && onEdit && !disabled && file.stage !== 'COMPLETE' ? (
          <Pressable onPress={onEdit} style={styles.smallBtn}>
            <Text style={styles.smallBtnText}>Crop / Rotate</Text>
          </Pressable>
        ) : null}
        {file.stage === 'FAILED' && onRetry && !disabled ? (
          <Pressable onPress={onRetry} style={styles.smallBtn}>
            <Text style={styles.smallBtnText}>Retry</Text>
          </Pressable>
        ) : null}
        {!disabled ? (
          <Pressable onPress={onRemove} style={[styles.smallBtn, { borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}>
            <Text style={[styles.smallBtnText, { color: T.danger }]}>Remove</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function NewExpenseScreen() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });

  const [step, setStep] = useState<number>(1);
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [expenseType, setExpenseType] = useState('');
  const [location, setLocation] = useState('');
  const [cciName, setCciName] = useState('');
  const [modeOfTransport, setModeOfTransport] = useState('');
  const [projectAdmin, setProjectAdmin] = useState('');
  const [expenseDetails, setExpenseDetails] = useState('');
  const [enteredAmount, setEnteredAmount] = useState('');
  const [comments, setComments] = useState('');
  const [billFiles, setBillFiles] = useState<SelectedReceiptFile[]>([]);
  const [gpayFile, setGpayFile] = useState<SelectedReceiptFile | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const listsByField = useMemo(() => {
    const map: Record<string, Array<{ value: string; displayLabel: string }>> = {};
    (boot.data?.lists || [])
      .filter((x) => x.active)
      .forEach((item) => {
        if (!map[item.field]) map[item.field] = [];
        map[item.field].push({ value: item.value, displayLabel: item.displayLabel || item.value });
      });
    return map;
  }, [boot.data?.lists]);

  useEffect(() => {
    if (boot.data?.user.defaultProject && !projectAdmin) {
      setProjectAdmin(boot.data.user.defaultProject);
    }
  }, [boot.data?.user.defaultProject, projectAdmin]);

  useEffect(() => {
    loadFormDraft().then((saved) => {
      if (!saved) return;
      const d = saved.data;
      if (saved.step) setStep(saved.step);
      if (typeof d.expenseDate === 'string') setExpenseDate(d.expenseDate);
      if (typeof d.expenseType === 'string') setExpenseType(d.expenseType);
      if (typeof d.location === 'string') setLocation(d.location);
      if (typeof d.cciName === 'string') setCciName(d.cciName);
      if (typeof d.modeOfTransport === 'string') setModeOfTransport(d.modeOfTransport);
      if (typeof d.projectAdmin === 'string') setProjectAdmin(d.projectAdmin);
      if (typeof d.expenseDetails === 'string') setExpenseDetails(d.expenseDetails);
      if (typeof d.enteredAmount === 'string') setEnteredAmount(d.enteredAmount);
      if (typeof d.comments === 'string') setComments(d.comments);
    });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void saveFormDraft(
        {
          expenseDate,
          expenseType,
          location,
          cciName,
          modeOfTransport,
          projectAdmin,
          expenseDetails,
          enteredAmount,
          comments,
        },
        step
      );
    }, 250);
    return () => clearTimeout(t);
  }, [
    step,
    expenseDate,
    expenseType,
    location,
    cciName,
    modeOfTransport,
    projectAdmin,
    expenseDetails,
    enteredAmount,
    comments,
  ]);

  const maxBills = Math.min(MAX_BILL_FILES, boot.data?.branding.maxFilesPerSubmission || MAX_BILL_FILES);
  const maxFileMb = boot.data?.branding.maxFileMb || 10;
  const sym = boot.data?.branding.currencySymbol || '₹';

  async function addBillAttachment(mode: 'camera' | 'gallery' | 'doc') {
    if (billFiles.length >= maxBills) {
      Alert.alert('Limit Reached', `Maximum ${maxBills} receipt files per submission.`);
      return;
    }
    try {
      const picked =
        mode === 'doc'
          ? await pickReceiptDocumentFile('BILL', maxFileMb)
          : await captureOrPickReceiptImage(mode, 'BILL');
      if (picked) {
        setBillFiles((prev) => [...prev, picked]);
      }
    } catch (err) {
      Alert.alert('Attachment Error', err instanceof Error ? err.message : String(err));
    }
  }

  async function addGpayAttachment(mode: 'camera' | 'gallery' | 'doc') {
    try {
      const picked =
        mode === 'doc'
          ? await pickReceiptDocumentFile('GPAY', maxFileMb)
          : await captureOrPickReceiptImage(mode, 'GPAY');
      if (picked) {
        setGpayFile(picked);
      }
    } catch (err) {
      Alert.alert('Attachment Error', err instanceof Error ? err.message : String(err));
    }
  }

  async function editFileCrop(target: 'BILL' | 'GPAY', file: SelectedReceiptFile) {
    try {
      const edited = await editReceiptImageCropRotate(file);
      if (!edited) return;
      if (target === 'GPAY') setGpayFile(edited);
      else setBillFiles((prev) => prev.map((x) => (x.id === file.id ? edited : x)));
    } catch (err) {
      Alert.alert('Edit Failed', err instanceof Error ? err.message : String(err));
    }
  }

  function updateFileStage(target: 'BILL' | 'GPAY', fileId: string, stage: UploadStage, progress: number, errorMessage?: string) {
    const updater = (f: SelectedReceiptFile) =>
      f.id === fileId ? { ...f, stage, progress, errorMessage } : f;
    if (target === 'GPAY') {
      setGpayFile((prev) => (prev ? updater(prev) : null));
    } else {
      setBillFiles((prev) => prev.map(updater));
    }
  }

  async function uploadSingleFile(file: SelectedReceiptFile, target: 'BILL' | 'GPAY') {
    updateFileStage(target, file.id, 'COMPRESSING', 25);
    updateFileStage(target, file.id, 'UPLOADING', 60);
    const res = await mobileApi.uploadDocument({
      filename: file.filename,
      mimeType: file.mimeType,
      base64Content: file.base64Content,
      kind: target,
    });
    updateFileStage(target, file.id, 'VERIFYING', 90);
    if (!res.document.driveFileId || !res.document.driveUrl) {
      updateFileStage(target, file.id, 'FAILED', 0, 'Verification missing Drive ID');
      throw new Error('Drive upload verification failed.');
    }
    const doneUpdater = (f: SelectedReceiptFile) =>
      f.id === file.id
        ? {
            ...f,
            stage: 'COMPLETE' as UploadStage,
            progress: 100,
            driveFileId: res.document.driveFileId,
            driveUrl: res.document.driveUrl,
          }
        : f;
    if (target === 'GPAY') setGpayFile((p) => (p ? doneUpdater(p) : null));
    else setBillFiles((p) => p.map(doneUpdater));
    return res.document;
  }

  async function handleSubmit() {
    if (submitting) return;
    if (boot.data?.user.role === 'VIEWER') {
      Alert.alert('Read-Only Account', 'Viewer accounts cannot submit expenses.');
      return;
    }

    const parsed = expenseSchema.safeParse({
      expenseDate,
      enteredAmount: Number(enteredAmount),
      expenseType,
      location,
      expenseDetails,
    });
    if (!parsed.success) {
      Alert.alert('Complete Required Fields', parsed.error.issues.map((i) => i.message).join('\n'));
      return;
    }

    const reqId = `MOB-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const payload: Record<string, unknown> = {
      clientRequestId: reqId,
      ...parsed.data,
      cciName,
      modeOfTransport,
      projectAdmin,
      comments,
    };

    setSubmitting(true);
    try {
      const uploadedBills: Array<{ driveFileId: string; driveUrl: string }> = [];
      for (const file of billFiles) {
        if (file.driveFileId && file.driveUrl) {
          uploadedBills.push({ driveFileId: file.driveFileId, driveUrl: file.driveUrl });
        } else {
          const doc = await uploadSingleFile(file, 'BILL');
          uploadedBills.push({ driveFileId: doc.driveFileId, driveUrl: doc.driveUrl });
        }
      }

      if (uploadedBills.length) {
        payload.driveFileId = uploadedBills.map((b) => b.driveFileId).join('\n');
        payload.driveUrl = uploadedBills.map((b) => b.driveUrl).join('\n');
      }

      if (gpayFile) {
        if (gpayFile.driveFileId && gpayFile.driveUrl) {
          payload.gpayFileId = gpayFile.driveFileId;
          payload.gpayUrl = gpayFile.driveUrl;
        } else {
          const gdoc = await uploadSingleFile(gpayFile, 'GPAY');
          payload.gpayFileId = gdoc.driveFileId;
          payload.gpayUrl = gdoc.driveUrl;
        }
      }

      const res = await mobileApi.createRecord(payload);
      await clearFormDraft();
      setStep(1);
      setEnteredAmount('');
      setExpenseDetails('');
      setComments('');
      setBillFiles([]);
      setGpayFile(null);
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['records'] });
      Alert.alert('Submitted ✓', `Reimbursement ${res.record.reimbursementId} synced cleanly.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const attachments: LocalAttachmentDraft[] = [
        ...billFiles.map((f) => ({
          id: f.id,
          kind: 'BILL' as const,
          filename: f.filename,
          mimeType: f.mimeType,
          fileSize: f.fileSize,
          localUri: f.localUri,
          base64Content: f.base64Content,
        })),
        ...(gpayFile
          ? [
              {
                id: gpayFile.id,
                kind: 'GPAY' as const,
                filename: gpayFile.filename,
                mimeType: gpayFile.mimeType,
                fileSize: gpayFile.fileSize,
                localUri: gpayFile.localUri,
                base64Content: gpayFile.base64Content,
              },
            ]
          : []),
      ];
      await enqueueOfflineSubmission({
        clientRequestId: reqId,
        payload,
        attachments,
        syncStatus: 'QUEUED',
        retryCount: 0,
        lastError: msg,
        createdAt: new Date().toISOString(),
      });
      await clearFormDraft();
      Alert.alert(
        'Waiting for Connection',
        `Saved safely on this device (${reqId}). It will upload and sync automatically without duplicates when online.`
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
        <View style={styles.stepStrip}>
          {STAGES.map((st) => {
            const active = step === st.id;
            return (
              <Pressable
                key={st.id}
                onPress={() => setStep(st.id)}
                style={[styles.stepPill, active && styles.stepPillActive]}
              >
                <Text style={[styles.stepPillText, active && styles.stepPillTextActive]}>
                  {st.id}. {st.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <Card title={`Step ${step} of 13 • ${STAGES[step - 1].label}`}>
        {step === 1 ? (
          <View>
            <Text style={styles.label}>Expense Date (YYYY-MM-DD) *</Text>
            <TextInput value={expenseDate} onChangeText={setExpenseDate} placeholder="YYYY-MM-DD" style={styles.input} />
          </View>
        ) : null}

        {step === 2 ? (
          <View>
            <Text style={styles.label}>Select Expense Type *</Text>
            <OptionChips options={listsByField['Type of expense'] || []} value={expenseType} onSelect={setExpenseType} />
          </View>
        ) : null}

        {step === 3 ? (
          <View>
            <Text style={styles.label}>Select Location *</Text>
            <OptionChips options={listsByField['Location'] || []} value={location} onSelect={setLocation} />
          </View>
        ) : null}

        {step === 4 ? (
          <View>
            <Text style={styles.label}>Select CCI Name</Text>
            <OptionChips options={listsByField['CCI Name'] || []} value={cciName} onSelect={setCciName} />
          </View>
        ) : null}

        {step === 5 ? (
          <View>
            <Text style={styles.label}>Mode of Transport</Text>
            <OptionChips
              options={listsByField['Mode of transport'] || []}
              value={modeOfTransport}
              onSelect={setModeOfTransport}
            />
          </View>
        ) : null}

        {step === 6 ? (
          <View>
            <Text style={styles.label}>Project / Admin</Text>
            <OptionChips
              options={listsByField['Project/Admin'] || []}
              value={projectAdmin}
              onSelect={setProjectAdmin}
            />
          </View>
        ) : null}

        {step === 7 ? (
          <View>
            <Text style={styles.label}>Expense Details *</Text>
            <TextInput
              value={expenseDetails}
              onChangeText={setExpenseDetails}
              multiline
              placeholder="Example: Auto from Office to CCI visit"
              style={[styles.input, { minHeight: 110, textAlignVertical: 'top' }]}
            />
          </View>
        ) : null}

        {step === 8 ? (
          <View>
            <Text style={styles.label}>Claim Amount ({sym}) *</Text>
            <TextInput
              value={enteredAmount}
              onChangeText={setEnteredAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
              style={styles.input}
            />
          </View>
        ) : null}

        {step === 9 ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.label}>
              Receipts & Bills ({billFiles.length}/{maxBills} • JPEG, PNG, WEBP, PDF)
            </Text>
            <PrimaryButton label="Take Receipt Photo" iconName="camera-outline" onPress={() => addBillAttachment('camera')} />
            <PrimaryButton
              label="Choose Photo from Gallery"
              iconName="image-outline"
              variant="secondary"
              onPress={() => addBillAttachment('gallery')}
            />
            <PrimaryButton
              label="Choose PDF / File"
              iconName="document-attach-outline"
              variant="secondary"
              onPress={() => addBillAttachment('doc')}
            />
            {billFiles.map((f) => (
              <FileUploadRow
                key={f.id}
                file={f}
                disabled={submitting}
                onEdit={() => editFileCrop('BILL', f)}
                onRemove={() => setBillFiles((prev) => prev.filter((x) => x.id !== f.id))}
                onRetry={() => void uploadSingleFile(f, 'BILL')}
              />
            ))}
          </View>
        ) : null}

        {step === 10 ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.label}>Payment Proof (Optional • Max 1 file)</Text>
            <PrimaryButton label="Capture Proof Photo" iconName="camera-outline" onPress={() => addGpayAttachment('camera')} />
            <PrimaryButton
              label="Choose Proof Screenshot"
              iconName="image-outline"
              variant="secondary"
              onPress={() => addGpayAttachment('gallery')}
            />
            <PrimaryButton
              label="Choose PDF Proof"
              iconName="document-attach-outline"
              variant="secondary"
              onPress={() => addGpayAttachment('doc')}
            />
            {gpayFile ? (
              <FileUploadRow
                file={gpayFile}
                disabled={submitting}
                onEdit={() => editFileCrop('GPAY', gpayFile)}
                onRemove={() => setGpayFile(null)}
                onRetry={() => void uploadSingleFile(gpayFile, 'GPAY')}
              />
            ) : null}
          </View>
        ) : null}

        {step === 11 ? (
          <View>
            <Text style={styles.label}>Comments (Optional)</Text>
            <TextInput
              value={comments}
              onChangeText={setComments}
              multiline
              placeholder="Optional note saved to Excel Comments column"
              style={[styles.input, { minHeight: 96, textAlignVertical: 'top' }]}
            />
          </View>
        ) : null}

        {step === 12 || step === 13 ? (
          <View style={{ gap: 6 }}>
            <Text style={styles.revRow}>Date: {expenseDate}</Text>
            <Text style={styles.revRow}>Type: {expenseType || '—'}</Text>
            <Text style={styles.revRow}>Location: {location || '—'}</Text>
            <Text style={styles.revRow}>CCI / Transport / Project: {[cciName, modeOfTransport, projectAdmin].filter(Boolean).join(' • ') || '—'}</Text>
            <Text style={styles.revRow}>Details: {expenseDetails || '—'}</Text>
            <Text style={[styles.revRow, { color: T.primary, fontWeight: '800', fontSize: 16 }]}>
              Amount: {sym}
              {Number.isFinite(Number(enteredAmount)) ? Number(enteredAmount).toFixed(2) : '0.00'}
            </Text>
            <Text style={styles.revRow}>Bill Receipts: {billFiles.length} attached</Text>
            <Text style={styles.revRow}>Payment Proof: {gpayFile ? gpayFile.filename : 'None'}</Text>
            <Text style={styles.revRow}>Comments: {comments || 'None'}</Text>
          </View>
        ) : null}

        <View style={styles.navRow}>
          {step > 1 ? (
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Back" variant="secondary" onPress={() => setStep(step - 1)} disabled={submitting} />
            </View>
          ) : null}
          {step < 13 ? (
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Next Step" iconName="arrow-forward-outline" onPress={() => setStep(step + 1)} />
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Submit Expense" iconName="checkmark-circle-outline" onPress={handleSubmit} loading={submitting} />
            </View>
          )}
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  content: { padding: 16, paddingBottom: 36 },
  stepStrip: { flexDirection: 'row', gap: 6, paddingBottom: 4 },
  stepPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: '#fff',
  },
  stepPillActive: { backgroundColor: T.primary, borderColor: T.primary },
  stepPillText: { fontSize: 12, fontWeight: '700', color: T.deepGreen },
  stepPillTextActive: { color: '#fff' },
  label: { fontSize: 13.5, fontWeight: '700', color: T.secondary, marginBottom: 8 },
  muted: { fontSize: 13, color: T.muted },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#fff',
    fontSize: 15,
    color: T.text,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  chipText: { fontSize: 13.5, fontWeight: '600', color: T.deepGreen },
  fileCard: {
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    padding: 10,
    backgroundColor: T.warmSurface,
  },
  fileTop: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  thumb: { width: 52, height: 52, borderRadius: 8, backgroundColor: '#E5EDE6' },
  pdfThumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: '#ECFDF3',
    borderWidth: 1,
    borderColor: T.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: { fontSize: 13.5, fontWeight: '700', color: T.deepGreen },
  fileMeta: { fontSize: 12, color: T.muted, marginTop: 2 },
  progressTrack: { height: 5, borderRadius: 3, backgroundColor: '#E2E8F0', marginTop: 6, overflow: 'hidden' },
  progressFill: { height: '100%' },
  fileErr: { fontSize: 11.5, color: T.danger, marginTop: 4, fontWeight: '600' },
  fileActions: { flexDirection: 'row', gap: 8, marginTop: 8, justifyContent: 'flex-end' },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: '#fff',
  },
  smallBtnText: { fontSize: 12, fontWeight: '700', color: T.primary },
  revRow: { fontSize: 14, color: T.text, paddingVertical: 2 },
  navRow: { flexDirection: 'row', gap: 10, marginTop: 18 },
});
