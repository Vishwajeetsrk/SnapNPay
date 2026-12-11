import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { Card, PrimaryButton } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import { sqliteGetCache, sqliteSetCache } from '../../db/sqlite';
import {
  captureOrPickReceiptImage,
  editReceiptImageCropRotate,
  MAX_BILL_FILES,
  pickReceiptDocumentFile,
  type AttachmentKind,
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

const RECENT_KEY = 'snapnpay_mobile_recent_choices_v1';

function formatDisplayDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number(m) - 1;
  const monthStr = months[monthIdx] || m;
  return `${d}-${monthStr}-${y}`;
}

interface RecentMobileChoices {
  expenseType?: string;
  location?: string;
  cciName?: string;
  modeOfTransport?: string;
  projectAdmin?: string;
  recentValues?: Record<string, string[]>;
}

const STAGES = [
  { id: 1, label: 'Date', title: 'Date of Expense', icon: 'calendar-outline' },
  { id: 2, label: 'Type', title: 'Type of Expense', icon: 'pricetag-outline' },
  { id: 3, label: 'Location', title: 'Location', icon: 'location-outline' },
  { id: 4, label: 'CCI', title: 'CCI / Home Name', icon: 'business-outline' },
  { id: 5, label: 'Transport', title: 'Mode of Transport', icon: 'car-outline' },
  { id: 6, label: 'Project', title: 'Project / Admin', icon: 'briefcase-outline' },
  { id: 7, label: 'Details', title: 'Expense Details', icon: 'document-text-outline' },
  { id: 8, label: 'Amount', title: 'Claim Amount', icon: 'cash-outline' },
  { id: 9, label: 'Receipts', title: 'Receipts (Up to 5)', icon: 'receipt-outline' },
  { id: 10, label: 'Comments', title: 'Comments & Photo', icon: 'chatbubble-ellipses-outline' },
  { id: 11, label: 'Review', title: 'Review & Submit', icon: 'eye-outline' },
] as const;

function SearchableDropdownField({
  label,
  options,
  value,
  recentValues,
  placeholder,
  required,
  onSelect,
}: {
  label: string;
  options: Array<{ value: string; displayLabel: string }>;
  value: string;
  recentValues: string[];
  placeholder: string;
  required?: boolean;
  onSelect: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.value} ${o.displayLabel}`.toLowerCase().includes(q));
  }, [options, search]);

  const suggested = useMemo(() => {
    const optSet = new Set(options.map((o) => o.value));
    const recs = recentValues.filter((v) => optSet.has(v));
    if (recs.length >= 4) return recs.slice(0, 6);
    const extras = options.map((o) => o.value).filter((v) => !recs.includes(v));
    return [...recs, ...extras].slice(0, 6);
  }, [options, recentValues]);

  const activeObj = options.find((o) => o.value === value);

  return (
    <View>
      <Text style={styles.label}>
        {label} {required ? '*' : '(Optional)'}
      </Text>

      <Pressable onPress={() => setOpen(true)} style={styles.dropdownTrigger}>
        <Text style={[styles.dropdownText, !value && { color: T.muted }]} numberOfLines={1}>
          {activeObj?.displayLabel || value || placeholder}
        </Text>
        <Ionicons name="chevron-down-outline" size={18} color={T.primary} />
      </Pressable>

      {!required && value ? (
        <View style={{ flexDirection: 'row', marginTop: 8 }}>
          <Pressable onPress={() => onSelect('')} style={styles.chip}>
            <Text style={styles.chipText}>Clear Selection</Text>
          </Pressable>
        </View>
      ) : null}

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select {label}</Text>
              <Pressable onPress={() => setOpen(false)} style={styles.smallBtn}>
                <Text style={styles.smallBtnText}>Done</Text>
              </Pressable>
            </View>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={`Search ${options.length} options…`}
              style={[styles.input, { marginBottom: 10 }]}
            />
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.value}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              style={{ maxHeight: 360 }}
              renderItem={({ item }) => {
                const selected = value === item.value;
                return (
                  <Pressable
                    onPress={() => {
                      onSelect(item.value);
                      setSearch('');
                      setOpen(false);
                    }}
                    style={[styles.modalRow, selected && { backgroundColor: '#EDF7ED' }]}
                  >
                    <Text style={[styles.modalRowText, selected && { color: T.primary, fontWeight: '800' }]}>
                      {item.displayLabel || item.value}
                    </Text>
                    {selected ? <Ionicons name="checkmark-circle" size={18} color={T.primary} /> : null}
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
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

function CalendarPickerModal({
  visible,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: string;
  onSelect: (dateStr: string) => void;
  onClose: () => void;
}) {
  const [viewDate, setViewDate] = useState(() => {
    const d = new Date(value || Date.now());
    return isNaN(d.getTime()) ? new Date() : d;
  });

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dayNames = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayIndex = new Date(year, month, 1).getDay();

  const cells: Array<{ day: number | null; dateStr: string }> = [];
  for (let i = 0; i < firstDayIndex; i++) {
    cells.push({ day: null, dateStr: '' });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const mm = String(month + 1).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    cells.push({ day: d, dateStr: `${year}-${mm}-${dd}` });
  }

  function changeMonth(delta: number) {
    const next = new Date(viewDate);
    next.setMonth(next.getMonth() + delta);
    setViewDate(next);
  }

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.calendarCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.calHeader}>
            <Pressable onPress={() => changeMonth(-1)} style={styles.calNavBtn}>
              <Ionicons name="chevron-back-outline" size={20} color={T.primary} />
            </Pressable>
            <Text style={styles.calTitle}>
              {monthNames[month]} {year}
            </Text>
            <Pressable onPress={() => changeMonth(1)} style={styles.calNavBtn}>
              <Ionicons name="chevron-forward-outline" size={20} color={T.primary} />
            </Pressable>
          </View>

          <View style={styles.calDayNameRow}>
            {dayNames.map((d) => (
              <Text key={d} style={styles.calDayNameText}>{d}</Text>
            ))}
          </View>

          <View style={styles.calGrid}>
            {cells.map((c, idx) => {
              if (!c.day) {
                return <View key={`blank-${idx}`} style={styles.calCell} />;
              }
              const active = value === c.dateStr;
              return (
                <Pressable
                  key={c.dateStr}
                  onPress={() => {
                    onSelect(c.dateStr);
                    onClose();
                  }}
                  style={[styles.calCell, active && { backgroundColor: T.primary, borderRadius: 999 }]}
                >
                  <Text style={[styles.calCellText, active && { color: '#fff', fontWeight: '800' }]}>{c.day}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 }}>
            <Pressable
              onPress={() => {
                const today = new Date().toISOString().slice(0, 10);
                onSelect(today);
                onClose();
              }}
              style={styles.chip}
            >
              <Text style={styles.chipText}>Select Today</Text>
            </Pressable>
            <Pressable onPress={onClose} style={[styles.chip, { backgroundColor: T.primary, borderColor: T.primary }]}>
              <Text style={[styles.chipText, { color: '#fff' }]}>Done</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function NewExpenseScreen() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });

  const [step, setStep] = useState<number>(1);
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [showCal, setShowCal] = useState(false);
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
  const [commentFile, setCommentFile] = useState<SelectedReceiptFile | null>(null);
  const [recentChoices, setRecentChoices] = useState<RecentMobileChoices>({});
  const [submitting, setSubmitting] = useState(false);

  const maxAmount = boot.data?.branding.maxAmountInr || 100000;
  const maxBills = Math.min(MAX_BILL_FILES, boot.data?.branding.maxFilesPerSubmission || MAX_BILL_FILES);
  const maxFileMb = boot.data?.branding.maxFileMb || 10;
  const sym = boot.data?.branding.currencySymbol || '₹';

  const expenseSchema = useMemo(
    () =>
      z.object({
        expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date'),
        enteredAmount: z.number().positive('Enter a positive amount').max(maxAmount),
        expenseType: z.string().min(1, 'Select Expense Type'),
        location: z.string().min(1, 'Select Location'),
        expenseDetails: z.string().min(3, 'Enter at least 3 characters for Expense Details'),
      }),
    [maxAmount]
  );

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
    sqliteGetCache<RecentMobileChoices>(RECENT_KEY).then((cached) => {
      if (cached?.value) setRecentChoices(cached.value);
    });
  }, []);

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
    }, 220);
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

  function applyLastChoices() {
    if (recentChoices.expenseType) setExpenseType(recentChoices.expenseType);
    if (recentChoices.location) setLocation(recentChoices.location);
    if (recentChoices.cciName) setCciName(recentChoices.cciName);
    if (recentChoices.modeOfTransport) setModeOfTransport(recentChoices.modeOfTransport);
    if (recentChoices.projectAdmin) setProjectAdmin(recentChoices.projectAdmin);
    Alert.alert('Autofilled', 'Applied your last used Expense Type, Location, CCI, Transport, and Project.');
  }

  async function addAttachment(mode: 'camera' | 'gallery' | 'doc', target: AttachmentKind) {
    if (target === 'BILL' && billFiles.length >= maxBills) {
      Alert.alert('Limit Reached', `Maximum ${maxBills} receipt files per submission.`);
      return;
    }
    try {
      const picked =
        mode === 'doc'
          ? await pickReceiptDocumentFile(target, maxFileMb)
          : await captureOrPickReceiptImage(mode, target);
      if (!picked) return;
      if (target === 'GPAY') setGpayFile(picked);
      else if (target === 'COMMENT') setCommentFile(picked);
      else setBillFiles((prev) => [...prev, picked]);

      // Trigger instant background upload to Drive so Submit is instant
      void uploadSingleFile(picked, target);
    } catch (err) {
      Alert.alert('Attachment Error', err instanceof Error ? err.message : String(err));
    }
  }

  async function editFileCrop(target: AttachmentKind, file: SelectedReceiptFile) {
    try {
      const edited = await editReceiptImageCropRotate(file);
      if (!edited) return;
      if (target === 'GPAY') setGpayFile(edited);
      else if (target === 'COMMENT') setCommentFile(edited);
      else setBillFiles((prev) => prev.map((x) => (x.id === file.id ? edited : x)));
    } catch (err) {
      Alert.alert('Edit Failed', err instanceof Error ? err.message : String(err));
    }
  }

  function updateFileStage(target: AttachmentKind, fileId: string, stage: UploadStage, progress: number, errorMessage?: string) {
    const updater = (f: SelectedReceiptFile) =>
      f.id === fileId ? { ...f, stage, progress, errorMessage } : f;
    if (target === 'GPAY') {
      setGpayFile((prev) => (prev ? updater(prev) : null));
    } else if (target === 'COMMENT') {
      setCommentFile((prev) => (prev ? updater(prev) : null));
    } else {
      setBillFiles((prev) => prev.map(updater));
    }
  }

  async function uploadSingleFile(file: SelectedReceiptFile, target: AttachmentKind) {
    updateFileStage(target, file.id, 'UPLOADING', 60);
    const res =
      target === 'COMMENT'
        ? await mobileExtendedApi.uploadDocument({
            filename: file.filename,
            mimeType: file.mimeType,
            base64Content: file.base64Content,
            kind: 'COMMENT',
          })
        : await mobileApi.uploadDocument({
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
    else if (target === 'COMMENT') setCommentFile((p) => (p ? doneUpdater(p) : null));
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
    if (boot.data?.branding.requireProjectAdmin && !projectAdmin.trim()) {
      Alert.alert('Project Required', 'Select a Project / Admin in Step 2.');
      return;
    }
    if (boot.data?.branding.requireCciForTravel && /travel|intercity|intracity/i.test(expenseType) && !cciName.trim()) {
      Alert.alert('CCI Required', 'Select a CCI Name for travel claims in Step 2.');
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
      const uploadedBills = await Promise.all(
        billFiles.map((file) =>
          file.driveFileId && file.driveUrl
            ? Promise.resolve({ driveFileId: file.driveFileId, driveUrl: file.driveUrl })
            : uploadSingleFile(file, 'BILL')
        )
      );

      if (uploadedBills.length) {
        payload.driveFileId = uploadedBills.map((b) => b.driveFileId).join('\n');
        payload.driveUrl = uploadedBills.map((b) => b.driveUrl).join('\n');
      }

      if (gpayFile) {
        const gdoc =
          gpayFile.driveFileId && gpayFile.driveUrl ? gpayFile : await uploadSingleFile(gpayFile, 'GPAY');
        payload.gpayFileId = gdoc.driveFileId;
        payload.gpayUrl = gdoc.driveUrl;
      }

      if (commentFile) {
        const cdoc =
          commentFile.driveFileId && commentFile.driveUrl
            ? commentFile
            : await uploadSingleFile(commentFile, 'COMMENT');
        payload.commentFileId = cdoc.driveFileId;
        payload.commentUrl = cdoc.driveUrl;
      }

      const res = await mobileApi.createRecord(payload);

      const prev = recentChoices.recentValues || {};
      const pushRecent = (key: string, val: string) =>
        val ? [val, ...(prev[key] || []).filter((x) => x !== val)].slice(0, 6) : prev[key] || [];
      const nextRecent: RecentMobileChoices = {
        expenseType,
        location,
        cciName,
        modeOfTransport,
        projectAdmin,
        recentValues: {
          'Type of expense': pushRecent('Type of expense', expenseType),
          Location: pushRecent('Location', location),
          'CCI Name': pushRecent('CCI Name', cciName),
          'Mode of transport': pushRecent('Mode of transport', modeOfTransport),
          'Project/Admin': pushRecent('Project/Admin', projectAdmin),
        },
      };
      setRecentChoices(nextRecent);
      void sqliteSetCache(RECENT_KEY, nextRecent);

      await clearFormDraft();
      setStep(1);
      setEnteredAmount('');
      setExpenseDetails('');
      setComments('');
      setBillFiles([]);
      setGpayFile(null);
      setCommentFile(null);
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
        ...(commentFile
          ? [
              {
                id: commentFile.id,
                kind: 'COMMENT' as const,
                filename: commentFile.filename,
                mimeType: commentFile.mimeType,
                fileSize: commentFile.fileSize,
                localUri: commentFile.localUri,
                base64Content: commentFile.base64Content,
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
        'Saved Locally',
        `Saved safely on this device (${reqId}). On workspace errors, both you and Admin receive an email alert, and you can retry safely anytime.`
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.topUtilityRow}>
        <View style={styles.autosavePill}>
          <Ionicons name="checkmark-circle" size={14} color={T.success} />
          <Text style={styles.autosaveText}>Draft Autosaved</Text>
        </View>
        {recentChoices.location || recentChoices.expenseType ? (
          <Pressable onPress={applyLastChoices} style={styles.quickFillBtn}>
            <Ionicons name="sparkles-outline" size={14} color={T.primary} />
            <Text style={styles.quickFillText}>Fill Last Choices</Text>
          </Pressable>
        ) : null}
      </View>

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
                <Ionicons name={st.icon} size={13} color={active ? '#fff' : T.primary} />
                <Text style={[styles.stepPillText, active && styles.stepPillTextActive]}>
                  {st.id}. {st.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <Card title={`Step ${step} of 11 • ${STAGES[step - 1].title}`}>
        {step === 1 ? (
          <View>
            <Text style={styles.label}>Expense Date *</Text>
            <Pressable onPress={() => setShowCal(true)} style={styles.dateInputRow}>
              <Ionicons name="calendar-outline" size={20} color={T.primary} style={{ marginRight: 8 }} />
              <TextInput
                value={expenseDate}
                onChangeText={setExpenseDate}
                placeholder="YYYY-MM-DD"
                style={[styles.input, { flex: 1, borderWidth: 0, paddingHorizontal: 0 }]}
              />
              <Ionicons name="calendar" size={18} color={T.primary} />
            </Pressable>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Pressable
                onPress={() => setExpenseDate(new Date().toISOString().slice(0, 10))}
                style={[styles.chip, expenseDate === new Date().toISOString().slice(0, 10) && { backgroundColor: T.primary, borderColor: T.primary }]}
              >
                <Text style={[styles.chipText, expenseDate === new Date().toISOString().slice(0, 10) && { color: '#fff' }]}>Today</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const y = new Date();
                  y.setDate(y.getDate() - 1);
                  setExpenseDate(y.toISOString().slice(0, 10));
                }}
                style={styles.chip}
              >
                <Text style={styles.chipText}>Yesterday</Text>
              </Pressable>
              <Pressable onPress={() => setShowCal(true)} style={[styles.chip, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}>
                <Ionicons name="calendar-outline" size={15} color={T.deepGreen} />
                <Text style={styles.chipText}>Open Calendar</Text>
              </Pressable>
            </View>
            <Text style={[styles.muted, { marginTop: 8 }]}>
              Formatted Date: {formatDisplayDate(expenseDate)}
            </Text>
            <CalendarPickerModal
              visible={showCal}
              value={expenseDate}
              onSelect={setExpenseDate}
              onClose={() => setShowCal(false)}
            />
          </View>
        ) : null}

        {step === 2 ? (
          <SearchableDropdownField
            label="Type of Expense"
            options={(listsByField['Type of expense'] || []).filter(
              (o) => o.value !== 'Intercity' && o.value !== 'Intracity'
            )}
            value={expenseType}
            recentValues={recentChoices.recentValues?.['Type of expense'] || []}
            placeholder="Tap to choose expense type…"
            required
            onSelect={setExpenseType}
          />
        ) : null}

        {step === 3 ? (
          <SearchableDropdownField
            label="Location"
            options={listsByField['Location'] || []}
            value={location}
            recentValues={recentChoices.recentValues?.['Location'] || []}
            placeholder="Tap to choose location…"
            required
            onSelect={setLocation}
          />
        ) : null}

        {step === 4 ? (
          <SearchableDropdownField
            label="CCI Name"
            options={listsByField['CCI Name'] || []}
            value={cciName}
            recentValues={recentChoices.recentValues?.['CCI Name'] || []}
            placeholder="Tap to search 40+ CCI / Home names…"
            required={Boolean(boot.data?.branding.requireCciForTravel)}
            onSelect={setCciName}
          />
        ) : null}

        {step === 5 ? (
          <SearchableDropdownField
            label="Mode of Transport"
            options={listsByField['Mode of transport'] || []}
            value={modeOfTransport}
            recentValues={recentChoices.recentValues?.['Mode of transport'] || []}
            placeholder="Tap to choose transport mode…"
            onSelect={setModeOfTransport}
          />
        ) : null}

        {step === 6 ? (
          <SearchableDropdownField
            label="Project / Admin"
            options={listsByField['Project/Admin'] || []}
            value={projectAdmin}
            recentValues={recentChoices.recentValues?.['Project/Admin'] || []}
            placeholder="Tap to choose Project / Admin…"
            required={Boolean(boot.data?.branding.requireProjectAdmin)}
            onSelect={setProjectAdmin}
          />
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
              Receipts &amp; Bills ({billFiles.length}/{maxBills} files max) *
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton label="Camera" iconName="camera-outline" onPress={() => addAttachment('camera', 'BILL')} />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton label="Gallery / PDF" iconName="image-outline" variant="secondary" onPress={() => addAttachment('doc', 'BILL')} />
              </View>
            </View>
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
            <Text style={styles.label}>Comments &amp; Note Photo / File (Optional)</Text>
            <TextInput
              value={comments}
              onChangeText={setComments}
              multiline
              placeholder="Write any explanation or note..."
              style={[styles.input, { minHeight: 90, textAlignVertical: 'top' }]}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton label="Camera" iconName="camera-outline" variant="secondary" onPress={() => addAttachment('camera', 'COMMENT')} />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton label="Gallery / File" iconName="image-outline" variant="secondary" onPress={() => addAttachment('doc', 'COMMENT')} />
              </View>
            </View>
            {commentFile ? (
              <FileUploadRow
                file={commentFile}
                disabled={submitting}
                onEdit={() => editFileCrop('COMMENT', commentFile)}
                onRemove={() => setCommentFile(null)}
                onRetry={() => void uploadSingleFile(commentFile, 'COMMENT')}
              />
            ) : null}
          </View>
        ) : null}

        {step === 11 ? (
          <View style={{ gap: 6 }}>
            <Text style={styles.revRow}>Date: {expenseDate}</Text>
            <Text style={styles.revRow}>Type: {expenseType || '—'}</Text>
            <Text style={styles.revRow}>Location: {location || '—'}</Text>
            <Text style={styles.revRow}>CCI: {cciName}</Text>
            <Text style={styles.revRow}>Transport: {modeOfTransport}</Text>
            <Text style={styles.revRow}>Project: {projectAdmin}</Text>
            <Text style={styles.revRow}>Details: {expenseDetails || '—'}</Text>
            <Text style={[styles.revRow, { color: T.primary, fontWeight: '800', fontSize: 16 }]}>
              Amount: {sym}
              {Number.isFinite(Number(enteredAmount)) ? Number(enteredAmount).toFixed(2) : '0.00'}
            </Text>
            <Text style={styles.revRow}>Receipts: {billFiles.length} file(s)</Text>
            <Text style={styles.revRow}>
              Comments: {comments || 'None'}{commentFile ? ` • Photo: ${commentFile.filename}` : ''}
            </Text>
            <Text style={[styles.muted, { marginTop: 6 }]}>
              Uploads securely to Google Drive and records in your Sheet tab. Missing Sheet tabs are auto-created cleanly.
            </Text>
          </View>
        ) : null}

        <View style={styles.navRow}>
          {step > 1 ? (
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Back" variant="secondary" onPress={() => setStep(step - 1)} disabled={submitting} />
            </View>
          ) : null}
          {step < 11 ? (
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Next Step" iconName="arrow-forward-outline" onPress={() => setStep(step + 1)} />
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Submit" iconName="checkmark-circle-outline" onPress={handleSubmit} loading={submitting} />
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
  topUtilityRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  autosavePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  autosaveText: { fontSize: 12, fontWeight: '700', color: '#166534' },
  quickFillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: T.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  quickFillText: { fontSize: 12, fontWeight: '700', color: T.primary },
  stepStrip: { flexDirection: 'row', gap: 6, paddingBottom: 4 },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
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
  suggestHeading: { fontSize: 12, fontWeight: '700', color: T.muted, marginBottom: 6 },
  muted: { fontSize: 13, color: T.muted },
  calendarCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 18,
    marginHorizontal: 16,
    width: '90%',
    alignSelf: 'center',
  },
  calHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  calTitle: { fontSize: 16, fontWeight: '800', color: T.deepGreen },
  calNavBtn: { padding: 6 },
  calDayNameRow: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: 8 },
  calDayNameText: { width: 34, textAlign: 'center', fontSize: 12, fontWeight: '700', color: T.muted },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, justifyContent: 'space-around' },
  calCell: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  calCellText: { fontSize: 14, fontWeight: '600', color: T.text },
  dropdownTrigger: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownText: { fontSize: 15, fontWeight: '600', color: T.text, flex: 1 },
  dateInputRow: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
  },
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
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: T.deepGreen },
  modalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  modalRowText: { fontSize: 15, color: T.text },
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
