import React, { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { Card, PrimaryButton, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import { sendFirebasePasswordReset } from '../../services/firebaseAuth';
import type { MainStackParamList } from '../../navigation/types';
import type { MobileUser } from '../../types/models';

const USER_ROLES = ['EMPLOYEE', 'VIEWER', 'MANAGER', 'FINANCE', 'ADMIN'];

export function AdminDashboardScreen() {
  const nav = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      <Card title="Admin Control Center">
        <Text style={styles.meta}>
          Changes made here update server config version ({boot.data?.branding.configVersion || '1'}) and propagate to Android, iOS, and Web automatically.
        </Text>
        <View style={{ gap: 10, marginTop: 14 }}>
          <PrimaryButton label="Users & Mappings" iconName="people-outline" onPress={() => nav.navigate('AdminUsers')} />
          <PrimaryButton label="Dropdown Lists" iconName="list-outline" variant="secondary" onPress={() => nav.navigate('AdminLists')} />
          <PrimaryButton label="Organization Rules & Policy" iconName="business-outline" variant="secondary" onPress={() => nav.navigate('AdminOrganization')} />
          <PrimaryButton label="Email Policy & Alerts" iconName="mail-outline" variant="secondary" onPress={() => nav.navigate('AdminEmails')} />
          <PrimaryButton label="All Expense Entries" iconName="receipt-outline" variant="secondary" onPress={() => nav.navigate('AdminEntries')} />
          <PrimaryButton label="Audit Logs" iconName="shield-checkmark-outline" variant="secondary" onPress={() => nav.navigate('AdminAudit')} />
          <PrimaryButton label="System Health" iconName="pulse-outline" variant="secondary" onPress={() => nav.navigate('AdminHealth')} />
        </View>
      </Card>
    </ScrollView>
  );
}

export function AdminUsersScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['adminUsers'], queryFn: () => mobileApi.adminListUsers() });
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('EMPLOYEE');
  const [sheetName, setSheetName] = useState('');
  const [driveFolderId, setDriveFolderId] = useState('');
  const [defaultProject, setDefaultProject] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleSave() {
    if (!email.trim() || !name.trim()) {
      Alert.alert('Validation', 'Work Email and Full Name are required.');
      return;
    }
    setBusyId('save');
    try {
      await mobileApi.adminSaveUser({
        email: email.trim(),
        name: name.trim(),
        role,
        sheetName: sheetName.trim(),
        driveFolderId: driveFolderId.trim(),
        defaultProject: defaultProject.trim(),
        active: true,
      });
      setEmail('');
      setName('');
      setSheetName('');
      setDriveFolderId('');
      setDefaultProject('');
      qc.invalidateQueries({ queryKey: ['adminUsers'] });
      Alert.alert('Saved ✓', 'User updated in SnapNPay & Firebase Auth.');
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  function selectUser(u: MobileUser) {
    setEmail(u.email);
    setName(u.name);
    setRole(u.role);
    setSheetName(u.sheetName || '');
    setDriveFolderId(u.driveFolderId || '');
    setDefaultProject(u.defaultProject || '');
  }

  async function toggleActive(u: MobileUser) {
    setBusyId(u.userId);
    try {
      await mobileApi.adminSaveUser({ ...u, active: !u.active });
      qc.invalidateQueries({ queryKey: ['adminUsers'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function sendUserReset(u: MobileUser) {
    setBusyId(`reset-${u.userId}`);
    try {
      const res = await mobileApi.adminSendPasswordReset(u.email);
      if (res.clientTriggerRequired) {
        await sendFirebasePasswordReset(u.email);
      }
      Alert.alert('Reset Link Sent ✓', `Password reset instructions sent to ${u.email}.`);
    } catch (err) {
      Alert.alert('Reset Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={{ padding: 16 }}
      data={q.data?.items || []}
      keyExtractor={(u) => u.userId}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      ListHeaderComponent={
        <Card title="Add / Edit Organization User">
          <TextInput value={email} onChangeText={setEmail} placeholder="Work Email *" autoCapitalize="none" style={styles.input} />
          <TextInput value={name} onChangeText={setName} placeholder="Full Name *" style={styles.input} />
          <View style={styles.chipRow}>
            {USER_ROLES.map((r) => (
              <Pressable key={r} onPress={() => setRole(r)} style={[styles.chip, role === r && styles.chipActive]}>
                <Text style={[styles.chipText, role === r && { color: '#fff' }]}>{r}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput value={sheetName} onChangeText={setSheetName} placeholder="Mapped Sheet Tab" style={styles.input} />
          <TextInput value={driveFolderId} onChangeText={setDriveFolderId} placeholder="Drive Folder ID" style={styles.input} />
          <TextInput value={defaultProject} onChangeText={setDefaultProject} placeholder="Default Project" style={styles.input} />
          <PrimaryButton label="Save User" iconName="save-outline" loading={busyId === 'save'} onPress={handleSave} />
        </Card>
      }
      renderItem={({ item }) => (
        <Card>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>{item.name}</Text>
            <StatusBadge status={item.active ? 'SYNCED' : 'FAILED'} />
          </View>
          <Text style={styles.meta}>{item.email} • {item.role}</Text>
          <Text style={styles.meta}>Sheet: {item.sheetName || '—'} • Project: {item.defaultProject || '—'}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <PrimaryButton label="Edit" variant="secondary" onPress={() => selectUser(item)} />
            <PrimaryButton
              label="Reset Password"
              variant="secondary"
              disabled={!item.active}
              loading={busyId === `reset-${item.userId}`}
              onPress={() => void sendUserReset(item)}
            />
            <PrimaryButton
              label={item.active ? 'Disable' : 'Enable'}
              variant={item.active ? 'danger' : 'secondary'}
              loading={busyId === item.userId}
              onPress={() => void toggleActive(item)}
            />
          </View>
        </Card>
      )}
    />
  );
}

export function AdminListsScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['adminLists'], queryFn: () => mobileApi.adminListLists() });
  const [field, setField] = useState('Type of expense');
  const [value, setValue] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  async function runMut(id: string, fn: () => Promise<unknown>) {
    setBusyId(id);
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ['adminLists'] });
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={{ padding: 16 }}
      data={q.data?.items || []}
      keyExtractor={(x) => x.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      ListHeaderComponent={
        <Card title="Add Dropdown Option">
          <TextInput value={field} onChangeText={setField} placeholder="Field (e.g. Type of expense)" style={styles.input} />
          <TextInput value={value} onChangeText={setValue} placeholder="Option Value" style={styles.input} />
          <PrimaryButton
            label="Add Option"
            loading={busyId === 'add'}
            onPress={() => {
              if (!value.trim()) return Alert.alert('Validation', 'Option value is required.');
              void runMut('add', async () => {
                await mobileApi.adminSaveDropdown({ field: field.trim(), value: value.trim(), active: true });
                setValue('');
              });
            }}
          />
        </Card>
      }
      renderItem={({ item }) => (
        <Card>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>{item.displayLabel || item.value}</Text>
            <StatusBadge status={item.active ? 'SYNCED' : 'PENDING'} />
          </View>
          <Text style={styles.meta}>{item.field} • Used: {item.usageCount} • Order: {item.sortOrder}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <PrimaryButton label="Up" variant="secondary" disabled={Boolean(busyId)} onPress={() => void runMut(item.id, () => mobileApi.adminReorderDropdown(item.id, 'UP'))} />
            <PrimaryButton label="Down" variant="secondary" disabled={Boolean(busyId)} onPress={() => void runMut(item.id, () => mobileApi.adminReorderDropdown(item.id, 'DOWN'))} />
            <PrimaryButton
              label={item.active ? 'Disable' : 'Enable'}
              variant={item.active ? 'danger' : 'secondary'}
              loading={busyId === item.id}
              onPress={() => void runMut(item.id, () => mobileApi.adminEditDropdown(item.id, { active: !item.active }))}
            />
          </View>
        </Card>
      )}
    />
  );
}

export function AdminOrganizationScreen() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const b = boot.data?.branding;

  const [orgName, setOrgName] = useState('');
  const [tagline, setTagline] = useState('');
  const [maxAmountInr, setMaxAmountInr] = useState('');
  const [maxFiles, setMaxFiles] = useState('');
  const [ocrMode, setOcrMode] = useState('MANUAL');
  const [gpayPolicy, setGpayPolicy] = useState('OPTIONAL');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!b) return;
    setOrgName(b.organizationName || '');
    setTagline(b.tagline || '');
    setMaxAmountInr(String(b.maxAmountInr ?? 100000));
    setMaxFiles(String(b.maxFilesPerSubmission ?? 5));
    setOcrMode(b.ocrMode || 'MANUAL');
    setGpayPolicy(b.gpayPolicy || 'OPTIONAL');
  }, [b]);

  async function handleSave() {
    setSaving(true);
    try {
      await mobileApi.adminUpdateBranding({
        organizationName: orgName.trim(),
        tagline: tagline.trim(),
        maxAmountInr: Number(maxAmountInr) || 100000,
        maxFilesPerSubmission: Number(maxFiles) || 5,
        ocrMode: ocrMode as 'MANUAL' | 'GEMINI_FREE' | 'OCR_SPACE_FREE' | 'OFF',
        gpayPolicy: gpayPolicy as 'OPTIONAL' | 'REQUIRED_ON_MISMATCH' | 'ALWAYS_REQUIRED',
      });
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
      Alert.alert('Saved ✓', 'Organization settings updated across clients.');
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      <Card title="Organization Branding & Policies">
        <Text style={styles.label}>Organization Name</Text>
        <TextInput value={orgName} onChangeText={setOrgName} style={styles.input} />
        <Text style={styles.label}>Tagline</Text>
        <TextInput value={tagline} onChangeText={setTagline} style={styles.input} />
        <Text style={styles.label}>Max Amount ({b?.currencySymbol || '₹'})</Text>
        <TextInput value={maxAmountInr} onChangeText={setMaxAmountInr} keyboardType="numeric" style={styles.input} />
        <Text style={styles.label}>Max Receipt Files Per Expense</Text>
        <TextInput value={maxFiles} onChangeText={setMaxFiles} keyboardType="numeric" style={styles.input} />
        <Text style={styles.label}>OCR Mode</Text>
        <View style={styles.chipRow}>
          {['MANUAL', 'GEMINI_FREE', 'OCR_SPACE_FREE', 'OFF'].map((m) => (
            <Pressable key={m} onPress={() => setOcrMode(m)} style={[styles.chip, ocrMode === m && styles.chipActive]}>
              <Text style={[styles.chipText, ocrMode === m && { color: '#fff' }]}>{m}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.label}>Payment Proof Policy</Text>
        <View style={styles.chipRow}>
          {['OPTIONAL', 'REQUIRED_ON_MISMATCH', 'ALWAYS_REQUIRED'].map((p) => (
            <Pressable key={p} onPress={() => setGpayPolicy(p)} style={[styles.chip, gpayPolicy === p && styles.chipActive]}>
              <Text style={[styles.chipText, gpayPolicy === p && { color: '#fff' }]}>{p}</Text>
            </Pressable>
          ))}
        </View>
        <PrimaryButton label="Save Organization Rules" iconName="save-outline" loading={saving} onPress={handleSave} />
      </Card>
    </ScrollView>
  );
}

export function AdminEmailsScreen() {
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const b = boot.data?.branding;
  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      <Card title="HTML Email Alerts & Templates">
        <Text style={styles.meta}>
          Transactional HTML email alerts (`SUBMISSION_SYNCED`, `MISMATCH_NEEDS_JUSTIFICATION`, `SUBMISSION_FAILED`, `NOTIFICATION_TEST`) are dispatched via GmailService on Google Workspace.
        </Text>
        <Text style={[styles.line, { marginTop: 10 }]}>Brand Accent Header: {b?.primaryColor || '#347A3D'}</Text>
        <Text style={styles.line}>Secondary Accent: {b?.secondaryColor || '#245F30'}</Text>
        <Text style={styles.line}>Use the Admin Web Console (`Emails` tab) to customize full HTML layout templates with live desktop preview.</Text>
      </Card>
    </ScrollView>
  );
}

export function AdminEntriesScreen() {
  const nav = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const q = useQuery({ queryKey: ['adminRecords'], queryFn: () => mobileApi.listRecords({ page: 1, pageSize: 30 }) });

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={{ padding: 16 }}
      data={q.data?.items || []}
      keyExtractor={(r) => r.reimbursementId}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      renderItem={({ item }) => (
        <Pressable onPress={() => nav.navigate('SubmissionDetail', { id: item.reimbursementId })}>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.title}>{item.reimbursementId}</Text>
              <StatusBadge status={item.status} />
            </View>
            <Text style={styles.meta}>{item.expenseDate} • {item.expenseType} • ₹{item.enteredAmount.toFixed(2)}</Text>
            <Text style={styles.meta}>Sheet: {item.targetRow ? `Row ${item.targetRow}` : 'Pending'} • OCR: {item.amountCheck}</Text>
          </Card>
        </Pressable>
      )}
    />
  );
}

export function AdminAuditScreen() {
  const [query, setQuery] = useState('');
  const q = useQuery({ queryKey: ['adminAudits', query], queryFn: () => mobileApi.adminListAudits(1, 30, query) });

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={{ padding: 16 }}
      data={q.data?.items || []}
      keyExtractor={(a) => a.logId}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      ListHeaderComponent={
        <TextInput value={query} onChangeText={setQuery} placeholder="Filter audit actions or actor email…" style={styles.input} />
      }
      renderItem={({ item }) => (
        <Card>
          <Text style={styles.title}>{item.action} • {item.entity}</Text>
          <Text style={styles.meta}>{item.actorEmail} • {item.entityId}</Text>
          <Text style={styles.meta}>{item.timestamp}</Text>
        </Card>
      )}
    />
  );
}

export function AdminHealthScreen() {
  const qc = useQueryClient();
  const health = useQuery({ queryKey: ['adminHealth'], queryFn: () => mobileApi.adminGetHealth() });
  const [dupMsg, setDupMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleFix() {
    setBusy(true);
    try {
      const res = await mobileApi.adminFixDuplicates();
      setDupMsg(`Detached ${res.result.detachedCount}, Re-synced ${res.result.reSyncedCount}, Failed ${res.result.failedCount}`);
      qc.invalidateQueries({ queryKey: ['adminHealth'] });
    } catch (err) {
      Alert.alert('Fix Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={<RefreshControl refreshing={health.isRefetching} onRefresh={() => health.refetch()} />}
    >
      <Card title={`System Health • ${health.data?.health.status || 'Checking…'}`}>
        {(health.data?.health.categories || []).map((c) => (
          <View key={c.name} style={styles.healthRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{c.name}</Text>
              <Text style={styles.meta}>{c.detail}</Text>
            </View>
            <StatusBadge status={c.status} />
          </View>
        ))}
        <View style={{ gap: 10, marginTop: 14 }}>
          <PrimaryButton label="Verify & Fix Sheet Duplicates" iconName="build-outline" loading={busy} onPress={handleFix} />
          {dupMsg ? <Text style={styles.meta}>{dupMsg}</Text> : null}
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
    backgroundColor: '#fff',
    fontSize: 14,
  },
  label: { fontSize: 13, fontWeight: '700', color: T.secondary, marginBottom: 6 },
  title: { fontSize: 15, fontWeight: '700', color: T.deepGreen },
  line: { fontSize: 14, color: T.text, marginTop: 6 },
  meta: { fontSize: 13, color: T.muted, marginTop: 2, lineHeight: 18 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: T.border, backgroundColor: '#fff' },
  chipActive: { backgroundColor: T.primary, borderColor: T.primary },
  chipText: { fontSize: 12, fontWeight: '700', color: T.text },
  healthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: T.border },
});
