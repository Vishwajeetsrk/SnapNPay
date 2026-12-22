import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import NetInfo from '@react-native-community/netinfo';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
import { Card, PrimaryButton } from '../../components/UiComponents';
import { LoadingProgress } from '../../components/LoadingProgress';
import { runWithConcurrency } from '../../services/loadingManager';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import { sqliteGetCache, sqliteSetCache } from '../../db/sqlite';
import type { EmployeeTabParamList, MainStackParamList } from '../../navigation/types';
import {
  captureOrPickReceiptImages,
  editReceiptImageCropRotate,
  MAX_BILL_FILES,
  pickReceiptDocumentFiles,
  type AttachmentKind,
  type SelectedReceiptFile,
  type UploadStage,
} from '../../services/mediaPicker';
import {
  clearFormDraft,
  enqueueOfflineSubmission,
  isDeviceOnlineNow,
  loadFormDraft,
  removeQueuedSubmission,
  saveFormDraft,
  updateQueuedSubmissionState,
  type LocalAttachmentDraft,
} from '../../services/offlineQueue';
import { readLocalFileSafe } from './syncHelpers';
import { SuccessPopup } from '../../components/SuccessPopup';
import {
  formatIsoToDmyNamed,
  formatIsoToDmyNumeric,
  getLocalTodayIso,
  parseFlexibleDateToIso,
} from '../../utils/dateFormat';
import {
  buildFailureOutcome,
  buildOfflineOutcome,
  buildOnlineSuccessOutcome,
  getSubmitButtonConfig,
  type SubmissionOutcomeState,
  type SubmitButtonPhase,
} from '../../services/submissionState';

const RECENT_KEY = 'snapnpay_mobile_recent_choices_v1';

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
  { id: 4, label: 'CCI', title: 'CCI Name', icon: 'business-outline' },
  { id: 5, label: 'Transport', title: 'Mode of Transport', icon: 'car-outline' },
  { id: 6, label: 'Details', title: 'Expense Details', icon: 'document-text-outline' },
  { id: 7, label: 'Bills', title: 'Bills (Max 5)', icon: 'receipt-outline' },
  { id: 8, label: 'Amount', title: 'Amount (INR)', icon: 'cash-outline' },
  { id: 9, label: 'Comments', title: 'Comments (Optional)', icon: 'chatbubble-ellipses-outline' },
  { id: 10, label: 'Project/Admin', title: 'Project / Admin', icon: 'briefcase-outline' },
  { id: 11, label: 'Review', title: 'Review & Submit', icon: 'eye-outline' },
] as const;

function splitMultiValuesMobile(raw: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      const t = buf.trim();
      if (t) parts.push(t);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const last = buf.trim();
  if (last) parts.push(last);
  return parts;
}

function resolveCanonicalMobileProject(raw: string, opts: Array<{ value: string }>): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (!opts || opts.length === 0) return clean;
  const exact = opts.find((o) => o.value === clean);
  if (exact) return exact.value;
  const lower = clean.toLowerCase();
  const ci = opts.find((o) => o.value.toLowerCase() === lower);
  if (ci) return ci.value;
  const pref = opts.filter((o) => o.value.toLowerCase().startsWith(`${lower} (`));
  if (pref.length === 1) return pref[0].value;
  return '';
}

function getOptionsForFieldMobile(
  byFieldMap: Record<string, Array<{ value: string; displayLabel: string }>>,
  fieldName: string
): Array<{ value: string; displayLabel: string }> {
  const target = String(fieldName || '').trim().toLowerCase();

  if (byFieldMap) {
    if (Array.isArray(byFieldMap[fieldName]) && byFieldMap[fieldName].length > 0) {
      return byFieldMap[fieldName];
    }
    const norm = (s: string) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
    const targetNorm = norm(fieldName);
    const aliasGroup =
      targetNorm.includes('cci')
        ? ['cciname', 'nameofcci', 'cci', 'ccis']
        : targetNorm.includes('type') || targetNorm.includes('expense')
          ? ['typeofexpense', 'expensetype', 'type']
          : targetNorm.includes('transport')
            ? ['modeoftransport', 'transport', 'transportmode']
            : targetNorm.includes('project')
              ? ['projectadmin', 'project']
              : [targetNorm];
    for (const k of Object.keys(byFieldMap)) {
      if ((k.trim().toLowerCase() === target || aliasGroup.includes(norm(k))) && Array.isArray(byFieldMap[k]) && byFieldMap[k].length > 0) {
        return byFieldMap[k];
      }
    }
  }

  if (target.includes('type') || target.includes('expense')) {
    return [
      { value: 'Accommodation', displayLabel: 'Accommodation' },
      { value: 'Food Allowance', displayLabel: 'Food Allowance' },
      { value: 'Intercity Travel', displayLabel: 'Intercity Travel' },
      { value: 'Intracity Travel', displayLabel: 'Intracity Travel' },
      { value: 'Worshop / Trainings', displayLabel: 'Worshop / Trainings' },
    ];
  }

  if (target.includes('project')) {
    return [
      { value: 'CAP (all direct & indirect CAP expenses)', displayLabel: 'CAP (all direct & indirect CAP expenses)' },
      { value: 'Project Ops (Scholastic, Financial Aid, Ops Lite)', displayLabel: 'Project Ops (Scholastic, Financial Aid, Ops Lite)' },
      { value: 'COO\'s Office (Office Admin, Finance, Facilities)', displayLabel: 'COO\'s Office (Office Admin, Finance, Facilities)' },
      { value: 'Fundraising & Partnerships', displayLabel: 'Fundraising & Partnerships' },
    ];
  }
  if (target.includes('location')) {
    return [
      { value: 'BLR', displayLabel: 'BLR' },
      { value: 'CHN', displayLabel: 'CHN' },
      { value: 'COK', displayLabel: 'COK' },
      { value: 'DEL', displayLabel: 'DEL' },
      { value: 'HYD', displayLabel: 'HYD' },
      { value: 'KOL', displayLabel: 'KOL' },
      { value: 'MUM', displayLabel: 'MUM' },
    ];
  }
  if (target.includes('transport')) {
    return [
      { value: 'App-based', displayLabel: 'App-based' },
      { value: 'Local', displayLabel: 'Local' },
      { value: 'Scooter', displayLabel: 'Scooter' },
    ];
  }
  if (target.includes('cci')) {
    const defaultCcis = [
      'Aarons Nest',
      'Ashwasa Bhavan',
      'Auxillium Navajeevana Society',
      'BETHEL MISSION TRUST',
      'BLR Office',
      'Beth Abi',
      'CARMIT Childrens Home',
      'CHILD',
      'Children of Deccan Foundation',
      'DBAI Bosco Illam',
      'DBAI Bosco Illam Boys',
      'Day Spring Centre',
      'Don Bosco Anbu Illam',
      'Don Bosco Girls',
      'Don Bosco Sneha Bhavan',
      'Don Bosco Welfare Centre Society',
      'Home of Faith Charitable Trust',
      'Jeevidham Trust',
      'MS ADHARANE CHARITABLE TRUST CHILDRENS HOME',
      'Makkala Jeevodhaya',
      'Megha Foundation',
      'Pragathi Balabhavan',
      'Preshithalaya Boys Home',
      'RIVER OF LIFE CHARITABLE TRUST',
      'Refuge Foundation',
      'SEVA CHAKKARA SAMAJAM BOYS',
      'SEVA CHAKKARA SAMAJAM GIRLS',
      'Shaun care foundation',
      'Sri Adharsha Foundation',
      'St Annes prem Nivas home for the street',
      'Surabhi Samruddi Girls Home',
      'Udhayavasal Boys Home',
    ];
    return defaultCcis.map((name) => ({ value: name, displayLabel: name }));
  }
  return [];
}

function SearchableDropdownField({
  label,
  options,
  value,
  placeholder,
  required,
  multiSelect,
  onSelect,
}: {
  label: string;
  options: Array<{ value: string; displayLabel: string }>;
  value: string;
  recentValues?: string[];
  placeholder: string;
  required?: boolean;
  multiSelect?: boolean;
  onSelect: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.value} ${o.displayLabel}`.toLowerCase().includes(q));
  }, [options, search]);

  const selectedList = useMemo(() => {
    const clean = value.trim();
    if (!clean) return [];
    if (!multiSelect) return [clean];
    if (options.some((o) => o.value === clean)) return [clean];
    return splitMultiValuesMobile(clean);
  }, [value, multiSelect, options]);

  const selectedSet = useMemo(() => new Set(selectedList.map((s) => s.toLowerCase())), [selectedList]);

  function handleOptionTap(optVal: string) {
    if (!multiSelect) {
      onSelect(optVal);
      setSearch('');
      setOpen(false);
      return;
    }
    const lower = optVal.toLowerCase();
    const exists = selectedList.some((x) => x.toLowerCase() === lower);
    const next = exists ? selectedList.filter((x) => x.toLowerCase() !== lower) : [...selectedList, optVal];
    onSelect(next.join(', '));
  }

  const activeObj = !multiSelect ? options.find((o) => o.value === value) : undefined;

  return (
    <View>
      <Text style={styles.label}>
        {label} {required ? '*' : '(Optional)'}
        {multiSelect ? ' • Multiple allowed' : ''}
      </Text>

      <Pressable onPress={() => setOpen(true)} style={styles.dropdownTrigger}>
        <Text style={[styles.dropdownText, !value && { color: T.muted }]} numberOfLines={2}>
          {activeObj?.displayLabel || value || placeholder}
        </Text>
        <Ionicons name="chevron-down-outline" size={18} color={T.primary} />
      </Pressable>

      {value && (!required || multiSelect) ? (
        <View style={{ flexDirection: 'row', marginTop: 8 }}>
          <Pressable onPress={() => onSelect('')} style={styles.chip}>
            <Text style={styles.chipText}>{multiSelect ? 'Clear All' : 'Clear Selection'}</Text>
          </Pressable>
        </View>
      ) : null}

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select {label}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {multiSelect && value ? (
                  <Pressable onPress={() => onSelect('')} style={[styles.smallBtn, { backgroundColor: '#fff', borderWidth: 1, borderColor: T.border }]}>
                    <Text style={[styles.smallBtnText, { color: T.deepGreen }]}>Clear</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => setOpen(false)} style={styles.smallBtn}>
                  <Text style={styles.smallBtnText}>Done</Text>
                </Pressable>
              </View>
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
                const selected = selectedSet.has(item.value.toLowerCase());
                return (
                  <Pressable
                    onPress={() => handleOptionTap(item.value)}
                    style={[styles.modalRow, selected && { backgroundColor: '#EAEFF6' }]}
                  >
                    <Text style={[styles.modalRowText, selected && { color: T.primary, fontWeight: '800' }]}>
                      {item.displayLabel || item.value}
                    </Text>
                    {multiSelect ? (
                      <Ionicons
                        name={selected ? 'checkbox' : 'square-outline'}
                        size={20}
                        color={selected ? T.primary : T.muted}
                      />
                    ) : selected ? (
                      <Ionicons name="checkmark-circle" size={18} color={T.primary} />
                    ) : null}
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
          {file.errorMessage ? (
            <Text style={[styles.fileErr, file.stage !== 'FAILED' && { color: '#166534' }]}>
              {file.errorMessage}
            </Text>
          ) : null}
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
  allowFutureDates,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: string;
  allowFutureDates?: boolean;
  onSelect: (dateStr: string) => void;
  onClose: () => void;
}) {
  const [viewDate, setViewDate] = useState(() => {
    const d = new Date(value || Date.now());
    return isNaN(d.getTime()) ? new Date() : d;
  });
  const todayIso = getLocalTodayIso();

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
              const isFutureBlocked = !allowFutureDates && c.dateStr > todayIso;
              return (
                <Pressable
                  key={c.dateStr}
                  disabled={isFutureBlocked}
                  onPress={() => {
                    onSelect(c.dateStr);
                    onClose();
                  }}
                  style={[
                    styles.calCell,
                    active && { backgroundColor: T.primary, borderRadius: 999 },
                    isFutureBlocked && { opacity: 0.35 },
                  ]}
                >
                  <Text style={[styles.calCellText, active && { color: '#fff', fontWeight: '800' }]}>{c.day}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 }}>
            <Pressable
              onPress={() => {
                onSelect(todayIso);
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
  const tabNav = useNavigation<BottomTabNavigationProp<EmployeeTabParamList>>();
  const stackNav = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });

  const [step, setStep] = useState<number>(1);
  const [expenseDate, setExpenseDate] = useState(() => getLocalTodayIso());
  const [dateInputText, setDateInputText] = useState(() => formatIsoToDmyNumeric(getLocalTodayIso()));
  const [showCal, setShowCal] = useState(false);

  const applyCanonicalDate = (iso: string) => {
    const clean = String(iso || '').trim();
    setExpenseDate(clean);
    setDateInputText(formatIsoToDmyNumeric(clean));
  };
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
  const [isOnline, setIsOnline] = useState(true);
  const [submitPhase, setSubmitPhase] = useState<SubmitButtonPhase>('READY');
  const [outcome, setOutcome] = useState<SubmissionOutcomeState | null>(null);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const activeClientRequestIdRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);
  const submitting =
    submitPhase === 'VALIDATING' ||
    submitPhase === 'SAVING' ||
    submitPhase === 'UPLOADING' ||
    submitPhase === 'SYNCING' ||
    submitPhase === 'RETRYING';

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
    void isDeviceOnlineNow().then((online) => {
      setIsOnline(online);
      setSubmitPhase((prev) => (prev === 'READY' || prev === 'OFFLINE' ? (online ? 'READY' : 'OFFLINE') : prev));
    });
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(online);
      setSubmitPhase((prev) => {
        if (prev === 'READY' || prev === 'OFFLINE') return online ? 'READY' : 'OFFLINE';
        return prev;
      });
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    sqliteGetCache<RecentMobileChoices>(RECENT_KEY).then((cached) => {
      if (cached?.value) setRecentChoices(cached.value);
    });
  }, []);

  useEffect(() => {
    const projOpts = listsByField['Project/Admin'] || [];
    if (boot.data?.user.defaultProject && !projectAdmin) {
      setProjectAdmin(resolveCanonicalMobileProject(boot.data.user.defaultProject, projOpts));
    } else if (projectAdmin && projOpts.length) {
      const canonical = resolveCanonicalMobileProject(projectAdmin, projOpts);
      if (canonical !== projectAdmin) setProjectAdmin(canonical);
    }
  }, [boot.data?.user.defaultProject, listsByField, projectAdmin]);

  useEffect(() => {
    if (step >= 10 && isOnline) {
      void mobileApi.getConfigVersion().catch(() => undefined);
    }
  }, [step, isOnline]);

  const [submitElapsedSec, setSubmitElapsedSec] = useState(0);
  useEffect(() => {
    if (!submitting) {
      setSubmitElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setSubmitElapsedSec(Math.max(1, Math.floor((Date.now() - start) / 1000)));
    }, 500);
    return () => clearInterval(timer);
  }, [submitting]);

  useEffect(() => {
    loadFormDraft().then((saved) => {
      if (!saved) return;
      const d = saved.data;
      if (saved.step) setStep(saved.step);
      if (typeof d.expenseDate === 'string') applyCanonicalDate(d.expenseDate);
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
    const remaining = target === 'BILL' ? Math.max(0, maxBills - billFiles.length) : 1;
    if (target === 'BILL' && remaining <= 0) {
      Alert.alert('Limit Reached', `Maximum ${maxBills} receipt files per submission.`);
      return;
    }
    try {
      const pickedList =
        mode === 'doc'
          ? await pickReceiptDocumentFiles(target, maxFileMb, remaining)
          : await captureOrPickReceiptImages(mode, target, remaining);
      if (!pickedList.length) return;

      const readyList: SelectedReceiptFile[] = pickedList.map((picked) => ({
        ...picked,
        stage: 'PREPARING',
        progress: 100,
        errorMessage: 'Ready to upload on Submit.',
      }));

      if (target === 'GPAY') setGpayFile(readyList[0]);
      else if (target === 'COMMENT') setCommentFile(readyList[0]);
      else setBillFiles((prev) => [...prev, ...readyList].slice(0, maxBills));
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

  async function uploadSingleFile(
    file: SelectedReceiptFile,
    target: AttachmentKind,
    recordId?: string,
    billNumber?: number
  ) {
    updateFileStage(target, file.id, 'UPLOADING', 5);
    try {
      let b64 = file.base64Content || '';
      if (!b64 && file.localUri) {
        try {
          b64 = await readLocalFileSafe(file.localUri);
        } catch (fsErr) {
          console.warn('[Upload] Failed reading base64 from disk:', fsErr);
        }
      }
      if (!b64) {
        throw new Error('Receipt file content is unreadable or empty. Please re-attach bill photo.');
      }
      const res = await mobileExtendedApi.uploadDocument(
        {
          filename: file.filename,
          mimeType: file.mimeType,
          base64Content: b64,
          kind: target === 'COMMENT' ? 'COMMENT' : target,
          recordId,
          billNumber: target === 'COMMENT' ? undefined : billNumber,
        },
        (pct) =>
          updateFileStage(
            target,
            file.id,
            pct >= 95 ? 'VERIFYING' : 'UPLOADING',
            pct
          )
      );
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
            base64Content: b64,
            driveFileId: res.document.driveFileId,
            driveUrl: res.document.driveUrl,
          }
          : f;
      if (target === 'GPAY') setGpayFile((p) => (p ? doneUpdater(p) : null));
      else if (target === 'COMMENT') setCommentFile((p) => (p ? doneUpdater(p) : null));
      else setBillFiles((p) => p.map(doneUpdater));
      return res.document;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      updateFileStage(target, file.id, 'FAILED', 0, msg);
      throw err;
    }
  }

  function toAttachmentDrafts(): LocalAttachmentDraft[] {
    return [
      ...billFiles.map((f) => ({
        id: f.id,
        kind: 'BILL' as const,
        filename: f.filename,
        mimeType: f.mimeType,
        fileSize: f.fileSize,
        localUri: f.localUri,
        base64Content: f.base64Content,
        driveFileId: f.driveFileId,
        driveUrl: f.driveUrl,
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
            driveFileId: gpayFile.driveFileId,
            driveUrl: gpayFile.driveUrl,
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
            driveFileId: commentFile.driveFileId,
            driveUrl: commentFile.driveUrl,
          },
        ]
        : []),
    ];
  }

  async function resetDraftForm() {
    activeClientRequestIdRef.current = null;
    setStep(1);
    applyCanonicalDate(getLocalTodayIso());
    setExpenseType('');
    setLocation('');
    setCciName('');
    setModeOfTransport('');
    setProjectAdmin('');
    setEnteredAmount('');
    setExpenseDetails('');
    setComments('');
    setBillFiles([]);
    setGpayFile(null);
    setCommentFile(null);
    setOutcome(null);
    setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
    await clearFormDraft();
  }

  async function handleSubmit(isRetry = false) {
    if (submitLockRef.current || submitting) return;
    if (boot.data?.user.role === 'VIEWER') {
      Alert.alert('Read-Only Account', 'Viewer accounts cannot submit expenses.');
      return;
    }

    const submitStartMs = Date.now();
    let billsUploadedOk = billFiles.length === 0 || billFiles.every((f) => Boolean(f.driveFileId && f.driveUrl));
    submitLockRef.current = true;
    setSubmitPhase(isRetry ? 'RETRYING' : 'VALIDATING');

    try {
      const parsed = expenseSchema.safeParse({
        expenseDate,
        enteredAmount: Number(enteredAmount),
        expenseType,
        location,
        expenseDetails,
      });
      if (!parsed.success) {
        setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
        Alert.alert('Complete Required Fields', parsed.error.issues.map((i) => i.message).join('\n'));
        return;
      }
      if (boot.data?.branding.requireProjectAdmin && !projectAdmin.trim()) {
        setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
        Alert.alert('Project Required', 'Select a Project / Admin in Step 10.');
        return;
      }
      if (boot.data?.branding.requireCciForTravel && /travel|intercity|intracity/i.test(expenseType) && !cciName.trim()) {
        setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
        Alert.alert('CCI Required', 'Select a CCI Name for travel claims in Step 4.');
        return;
      }
      if (billFiles.length > maxBills) {
        setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
        Alert.alert('Too Many Bills', `Maximum ${maxBills} bills allowed per expense.`);
        return;
      }
      if (billFiles.some((f) => f.stage === 'UPLOADING') || commentFile?.stage === 'UPLOADING') {
        setSubmitPhase(isOnline ? 'READY' : 'OFFLINE');
        Alert.alert('Upload In Progress', 'Please wait for your bill upload to finish before submitting.');
        return;
      }
      if (billFiles.some((f) => f.stage === 'FAILED') || commentFile?.stage === 'FAILED') {
        setSubmitPhase('FAILED');
        Alert.alert(
          'Bill Upload Failed',
          'One or more bills failed to upload. Tap Retry or Remove the failed file before submitting so your claim is not submitted without receipts.'
        );
        return;
      }

      const reqId = activeClientRequestIdRef.current || `EXP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      activeClientRequestIdRef.current = reqId;
      const payload: Record<string, unknown> = {
        clientRequestId: reqId,
        ...parsed.data,
        cciName,
        modeOfTransport,
        projectAdmin: resolveCanonicalMobileProject(projectAdmin, listsByField['Project/Admin'] || []),
        comments,
      };
      const attachments = toAttachmentDrafts();

      setSubmitPhase('SAVING');
      const onlineNow = await isDeviceOnlineNow();
      setIsOnline(onlineNow);

      // Persist durable local record BEFORE server submission or offline save
      await enqueueOfflineSubmission({
        clientRequestId: reqId,
        payload,
        attachments,
        syncStatus: onlineNow ? 'UPLOADING' : 'SAVED_OFFLINE',
        retryCount: isRetry ? 1 : 0,
        lastError: '',
        createdAt: new Date().toISOString(),
      });

      if (!onlineNow) {
        await clearFormDraft();
        qc.invalidateQueries({ queryKey: ['records'] });
        setSubmitPhase('OFFLINE');
        setOutcome(buildOfflineOutcome(reqId));
        return;
      }

      if (!isRetry) setSubmitPhase('UPLOADING');
      const uploadTasks: Array<() => Promise<{ kind: 'BILL' | 'COMMENT'; index?: number; doc: { driveFileId: string; driveUrl: string } }>> = [
        ...billFiles.map((file, idx) => async () => {
          if (file.driveFileId && file.driveUrl) {
            return { kind: 'BILL' as const, index: idx, doc: { driveFileId: file.driveFileId, driveUrl: file.driveUrl } };
          }
          const doc = await uploadSingleFile(file, 'BILL', reqId, idx + 1);
          return { kind: 'BILL' as const, index: idx, doc };
        }),
        ...(commentFile
          ? [
              async () => {
                if (commentFile.driveFileId && commentFile.driveUrl) {
                  return {
                    kind: 'COMMENT' as const,
                    doc: { driveFileId: commentFile.driveFileId, driveUrl: commentFile.driveUrl },
                  };
                }
                const doc = await uploadSingleFile(commentFile, 'COMMENT', reqId);
                return { kind: 'COMMENT' as const, doc };
              },
            ]
          : []),
      ];
      const taskResults = await runWithConcurrency(uploadTasks, 2);
      const uploadedBills = taskResults
        .filter((r): r is { kind: 'BILL'; index: number; doc: { driveFileId: string; driveUrl: string } } => r.kind === 'BILL')
        .sort((a, b) => a.index - b.index)
        .map((r) => r.doc);
      const cdoc = taskResults.find((r) => r.kind === 'COMMENT')?.doc || null;
      billsUploadedOk = true;

      if (uploadedBills.length) {
        payload.driveFileId = uploadedBills.map((b) => b.driveFileId).join('\n');
        payload.driveUrl = uploadedBills.map((b) => b.driveUrl).join('\n');
      }

      if (cdoc) {
        payload.commentFileId = cdoc.driveFileId;
        payload.commentUrl = cdoc.driveUrl;
      }

      await updateQueuedSubmissionState(reqId, {
        syncStatus: 'PROCESSING',
        payload,
        attachments: toAttachmentDrafts(),
      });

      if (!isRetry) setSubmitPhase('SYNCING');
      const res = await mobileApi.createRecord(payload);

      if (!res?.record?.reimbursementId) {
        throw new Error('Server did not return a confirmed reimbursement reference ID.');
      }

      const durationSec = Math.max(0.1, (Date.now() - submitStartMs) / 1000);
      const submittedAt = new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });

      // Remove durable queue item ONLY after Drive + Sheet server verification succeeded
      await removeQueuedSubmission(reqId);
      await resetDraftForm();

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

      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['records'] });

      setSubmitPhase('SUCCESS');
      setShowSuccessToast(true);
      setOutcome(
        buildOnlineSuccessOutcome({
          reimbursementId: res.record.reimbursementId,
          serverStatus: res.record.status || 'SYNCED',
          targetRow: res.record.targetRow,
          sheetName: boot.data?.user.sheetName || boot.data?.user.name,
          billsCount: billFiles.length,
          amount: Number(parsed.data.enteredAmount || 0),
          durationSec,
          submittedAt,
          emailNotificationStatus: res.emailNotificationStatus || res.record.emailNotificationStatus,
        })
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const reqId = activeClientRequestIdRef.current || `MOB-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      activeClientRequestIdRef.current = reqId;
      // Idempotent auto-recovery: if the request timed out right as Apps Script finished writing the Sheet row,
      // verify against /api/records before reporting a failure.
      if (/longer than usual|timeout|aborted|SNP-NET-002|SNP-BRIDGE-TIMEOUT|504/i.test(msg)) {
        try {
          const check = await mobileApi.listRecords({ query: reqId, page: 1, pageSize: 5, refresh: 1 });
          const matched = (check.items || []).find(
            (r) =>
              r.clientRequestId === reqId &&
              ['SYNCED', 'SYNCED_NOTIFICATION_FAILED', 'NEEDS_JUSTIFICATION'].includes(String(r.status || '').toUpperCase())
          );
          if (matched) {
            await removeQueuedSubmission(reqId);
            await resetDraftForm();
            qc.invalidateQueries({ queryKey: ['dashboard'] });
            qc.invalidateQueries({ queryKey: ['records'] });
            setSubmitPhase('SUCCESS');
            setOutcome(
              buildOnlineSuccessOutcome({
                reimbursementId: matched.reimbursementId,
                serverStatus: matched.status || 'SYNCED',
                targetRow: matched.targetRow,
                sheetName: boot.data?.user.sheetName || boot.data?.user.name,
                billsCount: billFiles.length,
                amount: Number(enteredAmount || 0),
                durationSec: Math.max(0.1, (Date.now() - submitStartMs) / 1000),
                submittedAt: new Date().toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true,
                }),
                emailNotificationStatus: matched.emailNotificationStatus,
              })
            );
            return;
          }
        } catch {
          // Proceed to failure outcome card cleanly
        }
      }
      const billsAlreadyUploaded = billFiles.length > 0 && (billsUploadedOk || billFiles.every((f) => Boolean(f.driveFileId && f.driveUrl)));
      await updateQueuedSubmissionState(reqId, {
        syncStatus: 'FAILED',
        lastError: msg,
        attachments: toAttachmentDrafts(),
      });
      qc.invalidateQueries({ queryKey: ['records'] });
      setSubmitPhase('FAILED');
      setOutcome(buildFailureOutcome(reqId, msg, billsAlreadyUploaded));
    } finally {
      submitLockRef.current = false;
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
            <Text style={styles.label}>Date of Expense *</Text>
            <View style={styles.dateInputRow}>
              <Pressable onPress={() => setShowCal(true)} style={{ paddingVertical: 6, paddingRight: 8 }}>
                <Ionicons name="calendar-outline" size={20} color={T.primary} />
              </Pressable>
              <TextInput
                value={dateInputText}
                onChangeText={(txt) => {
                  setDateInputText(txt);
                  const parsedIso = parseFlexibleDateToIso(txt);
                  if (parsedIso) {
                    setExpenseDate(parsedIso);
                  }
                }}
                onBlur={() => {
                  const parsedIso = parseFlexibleDateToIso(dateInputText);
                  if (parsedIso) {
                    applyCanonicalDate(parsedIso);
                  } else {
                    setDateInputText(formatIsoToDmyNumeric(expenseDate));
                  }
                }}
                placeholder="DD-MM-YYYY"
                keyboardType="numbers-and-punctuation"
                style={[styles.input, { flex: 1, borderWidth: 0, paddingHorizontal: 0 }]}
              />
              <Pressable onPress={() => setShowCal(true)} style={{ paddingVertical: 6, paddingLeft: 8 }}>
                <Ionicons name="calendar" size={18} color={T.primary} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => applyCanonicalDate(getLocalTodayIso())}
                  style={[styles.chip, expenseDate === getLocalTodayIso() && { backgroundColor: T.primary, borderColor: T.primary }]}
                >
                  <Text style={[styles.chipText, expenseDate === getLocalTodayIso() && { color: '#fff' }]}>Today</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    const y = new Date();
                    y.setDate(y.getDate() - 1);
                    applyCanonicalDate(getLocalTodayIso(y));
                  }}
                  style={styles.chip}
                >
                  <Text style={styles.chipText}>Yesterday</Text>
                </Pressable>
              </View>
              <Text style={[styles.muted, { fontWeight: '700', color: T.deepGreen }]}>
                {formatIsoToDmyNamed(expenseDate)}
              </Text>
            </View>
            <Text style={[styles.muted, { marginTop: 8 }]}>
              {boot.data?.branding.allowFutureDates
                ? 'Future dates are allowed by organization policy.'
                : 'Defaults to today. Future dates are restricted unless allowed by Admin.'}
            </Text>
            <CalendarPickerModal
              visible={showCal}
              value={expenseDate}
              allowFutureDates={Boolean(boot.data?.branding.allowFutureDates)}
              onSelect={applyCanonicalDate}
              onClose={() => setShowCal(false)}
            />
          </View>
        ) : null}

        {step === 2 ? (
          <SearchableDropdownField
            label="Type of Expense"
            options={getOptionsForFieldMobile(listsByField, 'Type of expense')}
            value={expenseType}
            placeholder="Tap to choose expense type…"
            required
            onSelect={setExpenseType}
          />
        ) : null}

        {step === 3 ? (
          <SearchableDropdownField
            label="Location"
            options={getOptionsForFieldMobile(listsByField, 'Location')}
            value={location}
            placeholder="Tap to choose location…"
            required
            onSelect={setLocation}
          />
        ) : null}

        {step === 4 ? (
          <SearchableDropdownField
            label="CCI Name"
            options={getOptionsForFieldMobile(listsByField, 'CCI Name')}
            value={cciName}
            placeholder="Tap to search 40+ CCI / Home names…"
            required={Boolean(boot.data?.branding.requireCciForTravel)}
            onSelect={setCciName}
          />
        ) : null}

        {step === 5 ? (
          <SearchableDropdownField
            label="Mode of Transport"
            options={getOptionsForFieldMobile(listsByField, 'Mode of transport')}
            value={modeOfTransport}
            placeholder="Search Mode of Transport (Optional)…"
            onSelect={setModeOfTransport}
          />
        ) : null}

        {step === 6 ? (
          <View>
            <Text style={styles.label}>Expense Details *</Text>
            <TextInput
              value={expenseDetails}
              onChangeText={setExpenseDetails}
              multiline
              placeholder="Example: Cab from office to CCI"
              style={[styles.input, { minHeight: 110, textAlignVertical: 'top' }]}
            />
          </View>
        ) : null}

        {step === 7 ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.label}>
              Bills ({billFiles.length}/{maxBills} max • JPG, PNG, WebP, PDF)
            </Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Camera"
                  iconName="camera-outline"
                  disabled={billFiles.length >= maxBills}
                  onPress={() => addAttachment('camera', 'BILL')}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Gallery"
                  iconName="images-outline"
                  variant="secondary"
                  disabled={billFiles.length >= maxBills}
                  onPress={() => addAttachment('gallery', 'BILL')}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Files / PDF"
                  iconName="document-text-outline"
                  variant="secondary"
                  disabled={billFiles.length >= maxBills}
                  onPress={() => addAttachment('doc', 'BILL')}
                />
              </View>
            </View>
            {billFiles.map((f) => (
              <FileUploadRow
                key={f.id}
                file={f}
                disabled={submitting}
                onEdit={() => editFileCrop('BILL', f)}
                onRemove={() => setBillFiles((prev) => prev.filter((x) => x.id !== f.id))}
                onRetry={() =>
                  void uploadSingleFile(f, 'BILL').catch((e) =>
                    updateFileStage('BILL', f.id, 'FAILED', 0, e instanceof Error ? e.message : 'Retry failed')
                  )
                }
              />
            ))}
          </View>
        ) : null}

        {step === 8 ? (
          <View>
            <Text style={styles.label}>Amount (INR {sym}) *</Text>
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
            <Text style={styles.label}>Comments (Optional)</Text>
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
                onRetry={() =>
                  void uploadSingleFile(commentFile, 'COMMENT').catch((e) =>
                    updateFileStage('COMMENT', commentFile.id, 'FAILED', 0, e instanceof Error ? e.message : 'Retry failed')
                  )
                }
              />
            ) : null}
          </View>
        ) : null}

        {step === 10 ? (
          <SearchableDropdownField
            label="Project / Admin"
            options={getOptionsForFieldMobile(listsByField, 'Project/Admin')}
            value={projectAdmin}
            recentValues={recentChoices.recentValues?.['Project/Admin'] || []}
            placeholder="Tap to choose Project / Admin…"
            required={Boolean(boot.data?.branding.requireProjectAdmin)}
            onSelect={setProjectAdmin}
          />
        ) : null}

        {step === 11 ? (
          <View style={{ gap: 10 }}>
            <View style={[styles.statusBanner, isOnline ? styles.statusBannerOnline : styles.statusBannerOffline]}>
              <Ionicons
                name={isOnline ? 'cloud-done-outline' : 'cloud-offline-outline'}
                size={16}
                color={isOnline ? T.primary : '#92400E'}
              />
              <Text style={[styles.statusBannerText, { color: isOnline ? T.primary : '#92400E' }]}>
                {isOnline
                  ? 'Connected • Ready to upload and submit'
                  : 'Offline • Will save on device and wait for connection'}
              </Text>
            </View>

            <View style={styles.revSection}>
              <Text style={styles.revSectionTitle}>Expense</Text>
              <Text style={styles.revRow}>Date: {formatIsoToDmyNamed(expenseDate)} ({formatIsoToDmyNumeric(expenseDate)})</Text>
              <Text style={styles.revRow}>Category: {expenseType || '—'} • {location || '—'}</Text>
              {cciName ? <Text style={styles.revRow}>CCI Name: {cciName}</Text> : null}
              {modeOfTransport ? <Text style={styles.revRow}>Transport: {modeOfTransport}</Text> : null}
              {projectAdmin ? <Text style={styles.revRow}>Project: {projectAdmin}</Text> : null}
              <Text style={styles.revRow}>Details: {expenseDetails || '—'}</Text>
              <Text style={[styles.revRow, { color: T.primary, fontWeight: '800', fontSize: 16, marginTop: 4 }]}>
                Amount: {sym}
                {Number.isFinite(Number(enteredAmount)) ? Number(enteredAmount).toFixed(2) : '0.00'}
              </Text>
            </View>

            <View style={styles.revSection}>
              <Text style={styles.revSectionTitle}>Bills</Text>
              <Text style={styles.revRow}>
                {billFiles.length
                  ? `${billFiles.length} file(s) attached`
                  : 'No bills attached'}
              </Text>
              {billFiles.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {billFiles.map((f) => {
                    const thumbUri =
                      f.localUri ||
                      (f.base64Content && f.mimeType.startsWith('image/')
                        ? `data:${f.mimeType};base64,${f.base64Content}`
                        : undefined);
                    return (
                      <View key={f.id} style={styles.reviewThumbBox}>
                        {thumbUri && f.mimeType.startsWith('image/') ? (
                          <Image source={{ uri: thumbUri }} style={styles.reviewThumbImg} />
                        ) : (
                          <Ionicons name="document-text-outline" size={24} color={T.primary} />
                        )}
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>

            <View style={styles.revSection}>
              <Text style={styles.revSectionTitle}>Comments</Text>
              <Text style={styles.revRow}>
                {comments || 'None'}
                {commentFile ? ` • Note file: ${commentFile.filename}` : ''}
              </Text>
              {commentFile && (commentFile.localUri || commentFile.base64Content) ? (
                <View style={[styles.reviewThumbBox, { marginTop: 6 }]}>
                  {commentFile.mimeType.startsWith('image/') ? (
                    <Image
                      source={{ uri: commentFile.localUri || `data:${commentFile.mimeType};base64,${commentFile.base64Content}` }}
                      style={styles.reviewThumbImg}
                    />
                  ) : (
                    <Ionicons name="document-text-outline" size={24} color={T.primary} />
                  )}
                </View>
              ) : null}
            </View>

            {submitting ? (() => {
              const allFiles = [...billFiles, ...(commentFile ? [commentFile] : [])];
              const doneCount = allFiles.filter((f) => Boolean(f.driveFileId)).length;
              const avgPct = allFiles.length
                ? Math.round(
                    allFiles.reduce((acc, f) => acc + (f.driveFileId ? 100 : f.progress || 0), 0) /
                      allFiles.length
                  )
                : 100;
              const anyVerifying = allFiles.some((f) => f.stage === 'VERIFYING');
              const realPct =
                submitPhase === 'VALIDATING'
                  ? 12
                  : submitPhase === 'SAVING'
                    ? 22
                    : submitPhase === 'UPLOADING'
                      ? Math.max(24, Math.min(82, 24 + Math.round(avgPct * 0.58)))
                      : 92;
              const stageSub =
                submitPhase === 'UPLOADING'
                  ? anyVerifying
                    ? 'Verifying Google Drive...'
                    : `Uploading receipts (${doneCount} of ${Math.max(1, allFiles.length)})...`
                  : submitPhase === 'SYNCING'
                    ? 'Syncing Google Workspace...'
                    : 'Validating expense details...';
              return (
                <View style={styles.revSection}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.revSectionTitle}>{stageSub}</Text>
                    <Text style={[styles.revRow, { fontSize: 12, color: T.muted }]}>
                      {submitElapsedSec}s elapsed
                    </Text>
                  </View>
                  <LoadingProgress
                    compact
                    progress={realPct}
                    label=""
                    subtitle={stageSub}
                  />
                </View>
              );
            })() : null}
          </View>
        ) : null}

        {!outcome ? (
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
                {(() => {
                  const btn = getSubmitButtonConfig(submitPhase);
                  return (
                    <PrimaryButton
                      label={btn.label}
                      iconName={isOnline ? 'checkmark-circle-outline' : 'save-outline'}
                      onPress={() => void handleSubmit(submitPhase === 'FAILED')}
                      loading={submitting}
                      disabled={btn.disabled}
                    />
                  );
                })()}
              </View>
            )}
          </View>
        ) : null}
      </Card>

      {outcome?.kind === 'ONLINE_SUCCESS' ? (
        <Card>
          <View style={styles.outcomeCenter}>
            <View
              style={[
                styles.outcomeIcon,
                { backgroundColor: (outcome.billsCount ?? 0) > 0 ? '#ECFDF5' : '#FEF3C7' },
              ]}
            >
              <Ionicons
                name={(outcome.billsCount ?? 0) > 0 ? 'checkmark-circle' : 'alert-circle'}
                size={32}
                color={(outcome.billsCount ?? 0) > 0 ? '#047857' : '#D97706'}
              />
            </View>
            <Text style={styles.outcomeTitle}>
              {(outcome.billsCount ?? 0) > 0
                ? 'Expense submitted successfully'
                : 'Expense recorded — no receipts attached'}
            </Text>
            <View style={styles.outcomeMetaBox}>
              <Text style={styles.outcomeMetaLine}>Expense ID: {outcome.reimbursementId}</Text>
              {typeof outcome.amount === 'number' ? (
                <Text style={styles.outcomeMetaLine}>Amount: {sym}{outcome.amount.toFixed(2)}</Text>
              ) : null}
              {typeof outcome.billsCount === 'number' ? (
                <Text style={styles.outcomeMetaLine}>
                  Bills: {outcome.billsCount} uploaded{outcome.billsCount === 0 ? ' (no receipts attached)' : ''}
                </Text>
              ) : null}
              {outcome.sheetName ? (
                <Text style={styles.outcomeMetaLine}>
                  Saved to: {outcome.sheetName} reimbursement sheet{outcome.targetRow ? ` (Row ${outcome.targetRow})` : ''}
                </Text>
              ) : null}
              {outcome.submittedAt ? (
                <Text style={styles.outcomeMetaLine}>Submitted: {outcome.submittedAt}</Text>
              ) : null}
              {typeof outcome.durationSec === 'number' ? (
                <Text style={styles.outcomeMetaLine}>Time taken: {outcome.durationSec.toFixed(1)} seconds</Text>
              ) : null}
              <Text style={styles.outcomeMetaLine}>
                Status: {outcome.serverStatus === 'SYNCED' ? 'Submitted' : outcome.serverStatus}
              </Text>
              {outcome.emailMessage ? (
                <Text style={[styles.outcomeMetaSub, { color: '#047857' }]}>{outcome.emailMessage}</Text>
              ) : null}
            </View>
            <View style={styles.outcomeActions}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="View Expense"
                  variant="secondary"
                  iconName="receipt-outline"
                  onPress={() => {
                    const id = outcome.reimbursementId;
                    resetDraftForm();
                    stackNav.navigate('SubmissionDetail', { id });
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Submit Another Expense"
                  iconName="add-circle-outline"
                  onPress={() => resetDraftForm()}
                />
              </View>
            </View>
          </View>
        </Card>
      ) : null}

      {outcome?.kind === 'SAVED_OFFLINE' ? (
        <Card>
          <View style={styles.outcomeCenter}>
            <View style={[styles.outcomeIcon, { backgroundColor: '#FEF3C7' }]}>
              <Ionicons name="cloud-offline" size={28} color="#92400E" />
            </View>
            <Text style={styles.outcomeTitle}>{outcome.title}</Text>
            <Text style={styles.outcomeBody}>{outcome.message}</Text>
            <View style={styles.outcomeMetaBox}>
              <Text style={styles.outcomeMetaLine}>Status: {outcome.statusLabel}</Text>
              <Text style={styles.outcomeSecondaryId}>Draft ID: {outcome.clientRequestId}</Text>
            </View>
            <View style={styles.outcomeActions}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="View Submission"
                  variant="secondary"
                  iconName="receipt-outline"
                  onPress={() => {
                    const id = outcome.clientRequestId;
                    resetDraftForm();
                    stackNav.navigate('SubmissionDetail', { id });
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Keep Working"
                  iconName="add-circle-outline"
                  onPress={() => resetDraftForm()}
                />
              </View>
            </View>
          </View>
        </Card>
      ) : null}

      {outcome?.kind === 'SUBMISSION_FAILED' ? (
        <Card>
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="alert-circle" size={22} color={T.danger} />
              <Text style={[styles.outcomeTitle, { textAlign: 'left', marginTop: 0 }]}>{outcome.title}</Text>
            </View>
            <Text style={styles.outcomeDetail}>
              <Text style={{ fontWeight: '700' }}>What happened: </Text>
              {outcome.whatHappened} ({outcome.detail})
            </Text>
            <Text style={styles.outcomeDetail}>
              <Text style={{ fontWeight: '700' }}>Impact: </Text>
              {outcome.impact}
            </Text>
            <Text style={styles.outcomeDetail}>
              <Text style={{ fontWeight: '700' }}>What you can do: </Text>
              {outcome.whatYouCanDo}
            </Text>
            <Text style={styles.outcomeSecondaryId}>
              Error code: {outcome.errorCode} • Ref: {outcome.clientRequestId}
            </Text>
            <View style={styles.outcomeActions}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Retry Now"
                  iconName="refresh-outline"
                  onPress={() => {
                    setOutcome(null);
                    void handleSubmit(true);
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Keep Saved"
                  variant="secondary"
                  iconName="bookmark-outline"
                  onPress={() => {
                    resetDraftForm();
                    tabNav.navigate('Submissions');
                  }}
                />
              </View>
            </View>
          </View>
        </Card>
      ) : null}
      <SuccessPopup
        visible={showSuccessToast}
        title="Expense Submitted Successfully!"
        message="Your claim was saved and synced directly to Google Sheets."
        onClose={() => setShowSuccessToast(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  content: { padding: 16, paddingBottom: 110 },
  topUtilityRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  autosavePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FDE047',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  autosaveText: { fontSize: 12, fontWeight: '700', color: T.primary },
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
  reviewThumbBox: {
    width: 60,
    height: 60,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: T.border,
    overflow: 'hidden',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewThumbImg: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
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
  thumb: { width: 52, height: 52, borderRadius: 8, backgroundColor: '#E2E8F0' },
  pdfThumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FDE047',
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
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  statusBannerOnline: { backgroundColor: '#FEF9C3', borderColor: '#FDE047' },
  statusBannerOffline: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  statusBannerText: { fontSize: 12.5, fontWeight: '700', flex: 1 },
  revSection: {
    backgroundColor: T.warmSurface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: T.border,
    padding: 12,
  },
  revSectionTitle: { fontSize: 12, fontWeight: '800', color: T.deepGreen, textTransform: 'uppercase', marginBottom: 4 },
  outcomeCenter: { alignItems: 'center', gap: 10, paddingVertical: 6 },
  outcomeIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  outcomeTitle: { fontSize: 18, fontWeight: '800', color: T.deepGreen, textAlign: 'center', marginTop: 4 },
  outcomeBody: { fontSize: 14, color: T.text, textAlign: 'center', lineHeight: 20 },
  outcomeMetaBox: {
    width: '100%',
    backgroundColor: T.warmSurface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: T.border,
    padding: 12,
    gap: 4,
  },
  outcomeMetaLine: { fontSize: 13.5, fontWeight: '700', color: T.deepGreen },
  outcomeMetaSub: { fontSize: 12.5, color: T.secondary, marginTop: 2 },
  outcomeSecondaryId: { fontSize: 11.5, color: T.muted },
  outcomeDetail: { fontSize: 13.5, color: T.text, lineHeight: 19 },
  outcomeActions: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 8 },
});
