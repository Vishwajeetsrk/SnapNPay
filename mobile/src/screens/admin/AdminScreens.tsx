import React, { useEffect, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../../api/client';
import { mobileExtendedApi } from '../../api/extendedClient';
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
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Card title="SnapNPay AI Agent">
        <Text style={styles.meta}>
          Investigate failing claims, check receipts, inspect Google Sheets, or prepare safe fixes with guided approvals.
        </Text>
        <View style={{ marginTop: 12 }}>
          <PrimaryButton
            label="Open AI Operations Agent"
            iconName="sparkles-outline"
            onPress={() => nav.navigate('AdminAiOps')}
          />
        </View>
      </Card>

      <Card title={`Team & Expense Rules (v${boot.data?.branding.configVersion || '1'})`}>
        <View style={{ gap: 10 }}>
          <PrimaryButton label="Users & Mappings" iconName="people-outline" variant="secondary" onPress={() => nav.navigate('AdminUsers')} />
          <PrimaryButton label="Dropdown Lists" iconName="list-outline" variant="secondary" onPress={() => nav.navigate('AdminLists')} />
          <PrimaryButton label="Organization Rules & Policy" iconName="business-outline" variant="secondary" onPress={() => nav.navigate('AdminOrganization')} />
          <PrimaryButton label="Emails & Alerts" iconName="mail-outline" variant="secondary" onPress={() => nav.navigate('AdminEmails')} />
        </View>
      </Card>

      <Card title="Finance & Workspace Health">
        <View style={{ gap: 10 }}>
          <PrimaryButton label="All Expense Entries" iconName="receipt-outline" variant="secondary" onPress={() => nav.navigate('AdminEntries')} />
          <PrimaryButton label="Activity Log" iconName="shield-checkmark-outline" variant="secondary" onPress={() => nav.navigate('AdminAudit')} />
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
          <Text style={styles.label}>Select Staff Member or Add New</Text>
          <View style={[styles.chipRow, { marginBottom: 12 }]}>
            <Pressable
              onPress={() => {
                setEmail('');
                setName('');
                setRole('EMPLOYEE');
                setSheetName('');
                setDriveFolderId('');
                setDefaultProject('');
              }}
              style={[styles.chip, !email && styles.chipActive]}
            >
              <Text style={[styles.chipText, !email && { color: '#fff' }]}>+ New User</Text>
            </Pressable>
            {(q.data?.items || []).map((u) => {
              const active = email.toLowerCase() === u.email.toLowerCase();
              return (
                <Pressable
                  key={u.userId}
                  onPress={() => selectUser(u)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && { color: '#fff' }]}>
                    {u.name.split(' ')[0]} ({u.role})
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput value={email} onChangeText={setEmail} placeholder="Work Email *" autoCapitalize="none" style={styles.input} />
          <TextInput value={name} onChangeText={setName} placeholder="Full Name *" style={styles.input} />
          <Text style={styles.label}>Role</Text>
          <View style={styles.chipRow}>
            {USER_ROLES.map((r) => (
              <Pressable key={r} onPress={() => setRole(r)} style={[styles.chip, role === r && styles.chipActive]}>
                <Text style={[styles.chipText, role === r && { color: '#fff' }]}>{r}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput value={sheetName} onChangeText={setSheetName} placeholder="Mapped Sheet Tab (e.g. Vishwajeet)" style={styles.input} />
          <TextInput value={driveFolderId} onChangeText={setDriveFolderId} placeholder="Drive Folder ID or URL" style={styles.input} />
          <TextInput value={defaultProject} onChangeText={setDefaultProject} placeholder="Default Project (Autofill)" style={styles.input} />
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
          <Text style={styles.meta}>Sheet Tab: {item.sheetName || '—'} • Project: {item.defaultProject || '—'}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <PrimaryButton label="Edit" variant="secondary" onPress={() => selectUser(item)} />
            {item.sheetUrl ? (
              <PrimaryButton label="Sheet Tab ↗" variant="secondary" onPress={() => void Linking.openURL(item.sheetUrl!)} />
            ) : null}
            {item.driveFolderUrl ? (
              <PrimaryButton label="Drive Folder ↗" variant="secondary" onPress={() => void Linking.openURL(item.driveFolderUrl!)} />
            ) : null}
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

  const [appName, setAppName] = useState('SnapNPay');
  const [orgName, setOrgName] = useState('');
  const [shortName, setShortName] = useState('');
  const [tagline, setTagline] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('₹');
  const [primaryColor, setPrimaryColor] = useState('#fdbf08');
  const [secondaryColor, setSecondaryColor] = useState('#314d7c');
  const [maxAmountInr, setMaxAmountInr] = useState('');
  const [maxFiles, setMaxFiles] = useState('');
  const [maxFileMb, setMaxFileMb] = useState('');
  const [allowFutureDates, setAllowFutureDates] = useState(false);
  const [requireCciForTravel, setRequireCciForTravel] = useState(false);
  const [requireProjectAdmin, setRequireProjectAdmin] = useState(false);
  const [ocrMode, setOcrMode] = useState('MANUAL');
  const [gpayPolicy, setGpayPolicy] = useState('OPTIONAL');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!b) return;
    setAppName(b.appName || 'SnapNPay');
    setOrgName(b.organizationName || '');
    setShortName(b.shortName || 'GoD');
    setTagline(b.tagline || '');
    setSupportEmail(b.supportEmail || '');
    setWebsiteUrl(b.websiteUrl || 'https://godreams.org/');
    setLogoUrl(b.logoUrl || '');
    setCurrencySymbol(b.currencySymbol || '₹');
    setPrimaryColor(b.primaryColor || '#fdbf08');
    setSecondaryColor(b.secondaryColor || '#314d7c');
    setMaxAmountInr(String(b.maxAmountInr ?? 100000));
    setMaxFiles(String(b.maxFilesPerSubmission ?? 5));
    setMaxFileMb(String(b.maxFileMb ?? 8));
    setAllowFutureDates(Boolean(b.allowFutureDates));
    setRequireCciForTravel(Boolean(b.requireCciForTravel));
    setRequireProjectAdmin(Boolean(b.requireProjectAdmin));
    setOcrMode(b.ocrMode || 'MANUAL');
    setGpayPolicy(b.gpayPolicy || 'OPTIONAL');
  }, [b]);

  async function handleSave() {
    setSaving(true);
    try {
      await mobileExtendedApi.adminUpdateBrandingFull({
        appName: appName.trim(),
        organizationName: orgName.trim(),
        shortName: shortName.trim(),
        tagline: tagline.trim(),
        supportEmail: supportEmail.trim(),
        websiteUrl: websiteUrl.trim(),
        logoUrl: logoUrl.trim(),
        currencySymbol: currencySymbol.trim() || '₹',
        primaryColor: primaryColor.trim(),
        secondaryColor: secondaryColor.trim(),
        maxAmountInr: Number(maxAmountInr) || 100000,
        maxFilesPerSubmission: Number(maxFiles) || 5,
        maxFileMb: Number(maxFileMb) || 8,
        allowFutureDates,
        requireCciForTravel,
        requireProjectAdmin,
        ocrMode,
        gpayPolicy,
      });
      await qc.invalidateQueries({ queryKey: ['bootstrap'] });
      Alert.alert('Saved ✓', 'Organization settings & branding updated across Web, Android, and iOS.');
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      <Card title={`Organization Branding & Policy Rules (v${b?.configVersion || '1'})`}>
        <Text style={styles.label}>App Name</Text>
        <TextInput value={appName} onChangeText={setAppName} style={styles.input} />
        <Text style={styles.label}>Organization Name</Text>
        <TextInput value={orgName} onChangeText={setOrgName} style={styles.input} />
        <Text style={styles.label}>Short Name</Text>
        <TextInput value={shortName} onChangeText={setShortName} style={styles.input} />
        <Text style={styles.label}>Tagline</Text>
        <TextInput value={tagline} onChangeText={setTagline} style={styles.input} />
        <Text style={styles.label}>Support Email</Text>
        <TextInput value={supportEmail} onChangeText={setSupportEmail} keyboardType="email-address" autoCapitalize="none" style={styles.input} />
        <Text style={styles.label}>Website URL</Text>
        <TextInput value={websiteUrl} onChangeText={setWebsiteUrl} autoCapitalize="none" style={styles.input} />
        <Text style={styles.label}>Organization Logo URL (HTTPS or Data URI)</Text>
        <TextInput value={logoUrl} onChangeText={setLogoUrl} autoCapitalize="none" placeholder="https:// or data:image/..." style={styles.input} />
        <Text style={styles.label}>Currency Symbol</Text>
        <TextInput value={currencySymbol} onChangeText={setCurrencySymbol} style={styles.input} />
        <Text style={styles.label}>Primary Brand Color (HEX)</Text>
        <TextInput value={primaryColor} onChangeText={setPrimaryColor} style={styles.input} />
        <Text style={styles.label}>Secondary Brand Color (HEX)</Text>
        <TextInput value={secondaryColor} onChangeText={setSecondaryColor} style={styles.input} />
        <Text style={styles.label}>Max Amount ({currencySymbol})</Text>
        <TextInput value={maxAmountInr} onChangeText={setMaxAmountInr} keyboardType="numeric" style={styles.input} />
        <Text style={styles.label}>Max Receipt Files Per Expense</Text>
        <TextInput value={maxFiles} onChangeText={setMaxFiles} keyboardType="numeric" style={styles.input} />
        <Text style={styles.label}>Max Upload Size (MB)</Text>
        <TextInput value={maxFileMb} onChangeText={setMaxFileMb} keyboardType="numeric" style={styles.input} />
        <View style={styles.toggleRow}><Text style={styles.label}>Allow Future Expense Dates</Text><Switch value={allowFutureDates} onValueChange={setAllowFutureDates} /></View>
        <View style={styles.toggleRow}><Text style={styles.label}>Require CCI for Travel</Text><Switch value={requireCciForTravel} onValueChange={setRequireCciForTravel} /></View>
        <View style={styles.toggleRow}><Text style={styles.label}>Require Project/Admin</Text><Switch value={requireProjectAdmin} onValueChange={setRequireProjectAdmin} /></View>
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
        <PrimaryButton label="Save All Organization Rules" iconName="save-outline" loading={saving} onPress={handleSave} />
      </Card>
      <Card title="How OCR Mode Works (Gemini & OCR.space)">
        <Text style={styles.meta}>
          {ocrMode === 'MANUAL'
            ? 'MANUAL (Fastest): Bills save immediately with 0s AI delay. Admin can run AI Check (Gemini) anytime on individual claims in All Expenses.'
            : ocrMode === 'GEMINI_FREE'
              ? 'GEMINI_FREE: Automatically sends receipt photos & PDFs to Google Gemini (gemini-3-flash-preview / gemini-flash-latest) using GEMINI_API_KEY to read totals and flag mismatches.'
              : ocrMode === 'OCR_SPACE_FREE'
                ? 'OCR_SPACE_FREE: Automatically extracts bill totals via OCR.space using OCR_SPACE_API_KEY.'
                : 'OFF: Manual finance verification only; no AI OCR requests.'}
        </Text>
      </Card>
      <Card title="Global Safety & Protection Rules">
        <Text style={styles.meta}>
          • Google Sheet / Excel: Zero-overwrite lock, formula &amp; footer protection, automatic tab creation.{'\n'}
          • Photos &amp; Drive: Magic-byte verification, file limits, private Drive links per user.{'\n'}
          • Users &amp; Entries: Server RBAC, domain guard, idempotent IDs, User + Admin error emails.
        </Text>
      </Card>
      {b?.spreadsheetUrl || b?.rootDriveFolderUrl ? (
        <Card title="Connected Google Workspace">
          <View style={{ gap: 10 }}>
            {b?.spreadsheetUrl ? <PrimaryButton label="Open Google Sheet Workbook" iconName="grid-outline" variant="secondary" onPress={() => Linking.openURL(b.spreadsheetUrl!)} /> : null}
            {b?.rootDriveFolderUrl ? <PrimaryButton label="Open Google Drive Root" iconName="folder-open-outline" variant="secondary" onPress={() => Linking.openURL(b.rootDriveFolderUrl!)} /> : null}
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}

export function AdminEmailsScreen() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const ed = boot.data?.branding.emailDesign;

  const [layoutStyle, setLayoutStyle] = useState<'MODERN_CARD' | 'BANNER_HEADER' | 'COMPACT_EXEC'>('MODERN_CARD');
  const [headerColor, setHeaderColor] = useState('#151e2d');
  const [buttonColor, setButtonColor] = useState('#fdbf08');
  const [accentColor, setAccentColor] = useState('#5a7ca5');
  const [canvasColor, setCanvasColor] = useState('#f4f7fa');
  const [footerNote, setFooterNote] = useState('');
  const [adminEmails, setAdminEmails] = useState('');
  const [financeEmails, setFinanceEmails] = useState('');
  const [failureEmails, setFailureEmails] = useState('');
  const [showLogo, setShowLogo] = useState(true);
  const [showQuickLinks, setShowQuickLinks] = useState(true);
  const [notifyFailure, setNotifyFailure] = useState(true);
  const [busy, setBusy] = useState(false);

  const tplQuery = useQuery({ queryKey: ['adminEmailTemplates'], queryFn: () => mobileExtendedApi.adminListEmailTemplates() });
  const [tplKey, setTplKey] = useState('SUBMISSION_SYNCED');
  const [tplEnabled, setTplEnabled] = useState(true);
  const [tplRecipients, setTplRecipients] = useState('EMPLOYEE');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');

  useEffect(() => {
    const found = (tplQuery.data?.items || []).find((t) => t.templateKey === tplKey);
    if (found) {
      setTplEnabled(Boolean(found.enabled));
      setTplRecipients(found.recipientsRule || 'EMPLOYEE');
      setTplSubject(found.subjectTemplate || '');
      setTplBody(found.bodyTemplate || '');
    }
  }, [tplKey, tplQuery.data]);

  useEffect(() => {
    if (!ed) return;
    setLayoutStyle(ed.layoutStyle || 'MODERN_CARD');
    setHeaderColor(ed.headerColor || '#151e2d');
    setButtonColor(ed.buttonColor || '#fdbf08');
    setAccentColor(ed.accentColor || '#5a7ca5');
    setCanvasColor(ed.canvasColor || '#f4f7fa');
    setFooterNote(ed.footerNote || '');
    setAdminEmails(ed.adminNotificationEmails || '');
    setFinanceEmails(ed.financeNotificationEmails || '');
    setFailureEmails(ed.failureNotificationEmails || '');
    setShowLogo(ed.showLogo ?? true);
    setShowQuickLinks(ed.showQuickLinks ?? true);
    setNotifyFailure(ed.notifyOnFailure ?? true);
  }, [ed]);

  async function saveDesign() {
    setBusy(true);
    try {
      await mobileExtendedApi.adminUpdateBrandingFull({
        emailDesign: {
          layoutStyle,
          headerColor,
          buttonColor,
          accentColor,
          canvasColor,
          footerNote,
          showLogo,
          showQuickLinks,
          adminNotificationEmails: adminEmails,
          financeNotificationEmails: financeEmails,
          failureNotificationEmails: failureEmails,
          notifyOnFailure: notifyFailure,
        },
      });
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
      Alert.alert('Saved ✓', 'Email design, logo visibility, and alert recipients updated.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    try {
      const res = await mobileExtendedApi.adminSendTestEmail();
      Alert.alert('Test Email', res.result?.error || 'Live branded test email dispatched via Gmail!');
    } catch (err) {
      Alert.alert('Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16 }}>
      <Card title="Email Design, Logo & Alert Controls">
        <Text style={styles.label}>Email Layout Style</Text>
        <View style={styles.chipRow}>
          {(['MODERN_CARD', 'BANNER_HEADER', 'COMPACT_EXEC'] as const).map((m) => (
            <Pressable key={m} onPress={() => setLayoutStyle(m)} style={[styles.chip, layoutStyle === m && styles.chipActive]}>
              <Text style={[styles.chipText, layoutStyle === m && { color: '#fff' }]}>{m.replace('_', ' ')}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.toggleRow}><Text style={styles.label}>Show Guardians Logo in Email</Text><Switch value={showLogo} onValueChange={setShowLogo} /></View>
        <View style={styles.toggleRow}><Text style={styles.label}>Show Sheet / Drive Buttons</Text><Switch value={showQuickLinks} onValueChange={setShowQuickLinks} /></View>
        <View style={styles.toggleRow}><Text style={styles.label}>Email Both User & Admin on Errors</Text><Switch value={notifyFailure} onValueChange={setNotifyFailure} /></View>
        <Text style={styles.label}>Header Color (HEX)</Text>
        <TextInput value={headerColor} onChangeText={setHeaderColor} style={styles.input} />
        <Text style={styles.label}>Button Color (HEX)</Text>
        <TextInput value={buttonColor} onChangeText={setButtonColor} style={styles.input} />
        <Text style={styles.label}>Accent Stripe Color (HEX)</Text>
        <TextInput value={accentColor} onChangeText={setAccentColor} style={styles.input} />
        <Text style={styles.label}>Admin Alert Emails</Text>
        <TextInput value={adminEmails} onChangeText={setAdminEmails} placeholder="admin@godreams.org" autoCapitalize="none" style={styles.input} />
        <Text style={styles.label}>Finance Alert Emails</Text>
        <TextInput value={financeEmails} onChangeText={setFinanceEmails} placeholder="finance@godreams.org" autoCapitalize="none" style={styles.input} />
        <Text style={styles.label}>Error Alert Emails</Text>
        <TextInput value={failureEmails} onChangeText={setFailureEmails} placeholder="alerts@godreams.org" autoCapitalize="none" style={styles.input} />
        <Text style={styles.label}>Email Footer Note</Text>
        <TextInput value={footerNote} onChangeText={setFooterNote} multiline style={[styles.input, { minHeight: 72 }]} />
        <View style={{ gap: 10 }}>
          <PrimaryButton label="Save Email Design & Alerts" iconName="save-outline" loading={busy} onPress={saveDesign} />
          <PrimaryButton label="Send Test Email to Admin" iconName="send-outline" variant="secondary" loading={busy} onPress={sendTest} />
        </View>
      </Card>
      <Card title="Edit Email Templates">
        <View style={styles.chipRow}>
          {['SUBMISSION_SYNCED', 'MISMATCH_NEEDS_JUSTIFICATION', 'SUBMISSION_FAILED', 'NOTIFICATION_TEST'].map((k) => (
            <Pressable key={k} onPress={() => setTplKey(k)} style={[styles.chip, tplKey === k && styles.chipActive]}>
              <Text style={[styles.chipText, tplKey === k && { color: '#fff' }]}>{k}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.toggleRow}><Text style={styles.label}>Template Enabled</Text><Switch value={tplEnabled} onValueChange={setTplEnabled} /></View>
        <Text style={styles.label}>Recipients Rule (EMPLOYEE, ADMIN, FINANCE, FAILURE)</Text>
        <TextInput value={tplRecipients} onChangeText={setTplRecipients} style={styles.input} />
        <Text style={styles.label}>Email Subject</Text>
        <TextInput value={tplSubject} onChangeText={setTplSubject} style={styles.input} />
        <Text style={styles.label}>Email Message Body</Text>
        <TextInput value={tplBody} onChangeText={setTplBody} multiline style={[styles.input, { minHeight: 88 }]} />
        <PrimaryButton
          label={`Save Template (${tplKey})`}
          iconName="document-text-outline"
          loading={busy}
          onPress={async () => {
            setBusy(true);
            try {
              await mobileExtendedApi.adminSaveEmailTemplate({
                templateKey: tplKey,
                enabled: tplEnabled,
                recipientsRule: tplRecipients,
                subjectTemplate: tplSubject,
                bodyTemplate: tplBody,
              });
              await tplQuery.refetch();
              Alert.alert('Saved ✓', `Template ${tplKey} saved to Google Sheet.`);
            } catch (err) {
              Alert.alert('Save Failed', err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          }}
        />
      </Card>
    </ScrollView>
  );
}

export function AdminEntriesScreen() {
  const nav = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['adminRecords'], queryFn: () => mobileApi.listRecords({ page: 1, pageSize: 40 }) });
  const [aiCheckingId, setAiCheckingId] = useState<string | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [dedupRunning, setDedupRunning] = useState(false);
  const [banner, setBanner] = useState<{ title: string; detail: string; ok: boolean; sheetUrl?: string; driveUrl?: string } | null>(null);

  async function runSingleCheck(id: string) {
    setAiCheckingId(id);
    setBanner(null);
    try {
      const resp = await mobileApi.adminRunAiCheck(id);
      const res = (resp.result || {}) as Record<string, unknown>;
      const chkStatus = String(res.amountCheck || 'CHECKED');
      const billAmt =
        res.billAmount !== null && res.billAmount !== undefined && res.billAmount !== ''
          ? `₹${Number(res.billAmount).toFixed(2)}`
          : 'Unreadable';
      const entAmt = `₹${Number(res.enteredAmount ?? 0).toFixed(2)}`;
      const prov = [res.provider, res.model].filter(Boolean).join(' • ');
      const detail = `${id}: Entered ${entAmt} vs Receipt ${billAmt} -> ${chkStatus}${prov ? ` via ${prov}` : ''}${res.merchant ? ` (${String(res.merchant)})` : ''}`;
      setBanner({
        title: `AI Check: ${chkStatus}`,
        detail,
        ok: chkStatus === 'MATCH',
        sheetUrl: String(res.sheetUrl || ''),
        driveUrl: String(res.driveUrl || ''),
      });
      await q.refetch();
    } catch (e) {
      setBanner({
        title: `AI Check Failed (${id})`,
        detail: e instanceof Error ? e.message : 'Unable to check receipt.',
        ok: false,
      });
    } finally {
      setAiCheckingId(null);
    }
  }

  async function runBatchPending() {
    setBatchRunning(true);
    setBanner(null);
    try {
      const b = await mobileApi.adminRunAiCheckPending({ limit: 6 });
      setBanner({
        title: 'Batch AI Check Complete',
        detail: `Checked ${b.checkedCount} pending claim(s): ${b.matchedCount} MATCH, ${b.mismatchedCount} MISMATCH, ${b.failedCount} skipped/error.`,
        ok: b.failedCount === 0,
      });
      await q.refetch();
    } catch (e) {
      setBanner({
        title: 'Batch AI Check Failed',
        detail: e instanceof Error ? e.message : 'Unable to run batch receipt verification.',
        ok: false,
      });
    } finally {
      setBatchRunning(false);
    }
  }

  async function runSmartDedup() {
    setDedupRunning(true);
    setBanner(null);
    try {
      const res = await mobileApi.adminFixDuplicates({ dryRun: false });
      const r = res.result;
      setBanner({
        title: 'Smart Deduplicate Complete',
        detail: `Removed ${r.removedCount ?? 0} duplicate claim(s), Detached ${r.detachedCount ?? 0} row conflict(s), Re-synced ${r.reSyncedCount ?? 0}.`,
        ok: true,
      });
      await qc.invalidateQueries({ queryKey: ['records'] });
      await qc.invalidateQueries({ queryKey: ['dashboard'] });
      await q.refetch();
    } catch (e) {
      setBanner({
        title: 'Deduplicate Failed',
        detail: e instanceof Error ? e.message : 'Unable to deduplicate records.',
        ok: false,
      });
    } finally {
      setDedupRunning(false);
    }
  }

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={{ padding: 16 }}
      data={q.data?.items || []}
      keyExtractor={(r) => r.reimbursementId}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      ListHeaderComponent={
        <View style={{ marginBottom: 12 }}>
          <Card title="AI Receipt Verification & Smart Dedup">
            <Text style={styles.meta}>
              Claims start as PENDING when OCR Mode is MANUAL (0s delay on submit). Tap AI Check on any entry, scan pending bills, or auto-remove duplicate entries safely.
            </Text>
            <View style={{ gap: 8, marginTop: 10 }}>
              <PrimaryButton
                label={batchRunning ? 'Checking Pending Bills…' : 'AI Check Pending Receipts'}
                iconName="sparkles-outline"
                loading={batchRunning}
                onPress={runBatchPending}
              />
              <PrimaryButton
                label={dedupRunning ? 'Removing Duplicates…' : 'Auto-Scan & Remove Duplicates'}
                iconName="construct-outline"
                variant="secondary"
                loading={dedupRunning}
                onPress={runSmartDedup}
              />
            </View>
            {banner && (
              <View style={{ marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: banner.ok ? '#FEF9C3' : '#FEF2F2', borderWidth: 1, borderColor: banner.ok ? '#FDE047' : '#FCA5A5' }}>
                <Text style={{ fontWeight: '800', color: banner.ok ? '#854D0E' : '#991B1B', fontSize: 13 }}>{banner.title}</Text>
                <Text style={{ color: T.text, fontSize: 12.5, marginTop: 3 }}>{banner.detail}</Text>
                {(banner.sheetUrl || banner.driveUrl) ? (
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                    {banner.sheetUrl ? (
                      <Pressable onPress={() => Linking.openURL(banner.sheetUrl!)} style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: T.primary, borderRadius: 8 }}>
                        <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 12 }}>Open Sheet</Text>
                      </Pressable>
                    ) : null}
                    {banner.driveUrl ? (
                      <Pressable onPress={() => Linking.openURL(banner.driveUrl!)} style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: T.secondary, borderRadius: 8 }}>
                        <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 12 }}>Open Receipt</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            )}
          </Card>
        </View>
      }
      ListEmptyComponent={
        <Card title="All Organization Expenses">
          <Text style={styles.meta}>
            {q.isLoading ? 'Loading expenses…' : q.error instanceof Error ? q.error.message : 'No expense claims found yet.'}
          </Text>
        </Card>
      }
      renderItem={({ item }) => (
        <Pressable onPress={() => nav.navigate('SubmissionDetail', { id: item.reimbursementId })}>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.title}>{item.reimbursementId}</Text>
              <StatusBadge status={item.status} />
            </View>
            <Text style={styles.line}>{item.name || item.email || 'Employee'} • ₹{item.enteredAmount.toFixed(2)}</Text>
            <Text style={styles.meta}>{item.expenseDate} • {item.expenseType} • {item.location}</Text>
            <Text style={styles.meta}>
              Sheet: {item.sheetName || 'Tab'} {item.targetRow ? `Row ${item.targetRow}` : 'Pending'} • Check: {item.amountCheck || 'PENDING'}
              {item.ocrAmount !== null && item.ocrAmount !== undefined ? ` (Bill ₹${Number(item.ocrAmount).toFixed(2)})` : ''}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {item.sheetUrl ? (
                <Pressable onPress={() => Linking.openURL(item.sheetUrl!)} style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: T.warmSurface, borderWidth: 1, borderColor: T.border }}>
                  <Text style={{ color: T.primary, fontWeight: '700', fontSize: 12 }}>Sheet</Text>
                </Pressable>
              ) : null}
              {item.driveUrl ? (
                <Pressable onPress={() => Linking.openURL(String(item.driveUrl).split(/[\s\n,]+/)[0])} style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: T.warmSurface, borderWidth: 1, borderColor: T.border }}>
                  <Text style={{ color: T.primary, fontWeight: '700', fontSize: 12 }}>Receipt</Text>
                </Pressable>
              ) : null}
              <Pressable
                disabled={aiCheckingId === item.reimbursementId || batchRunning}
                onPress={() => runSingleCheck(item.reimbursementId)}
                style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: T.primary }}
              >
                <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 12 }}>
                  {aiCheckingId === item.reimbursementId ? 'Checking…' : 'AI Check'}
                </Text>
              </Pressable>
            </View>
          </Card>
        </Pressable>
      )}
    />
  );
}

function friendlyMobileAuditLabel(action: string): string {
  const labels: Record<string, string> = {
    MOBILE_BRIDGE_SYNCED: 'Expense Synced to Sheet',
    SHEET_SYNCED: 'Expense Synced to Sheet',
    SHEET_REPAIRED: 'Sheet Repaired / Restored',
    TAB_CREATED: 'Employee Tab Auto-Created',
    CONFIG_SAVED: 'Organization Rules Saved',
    EMAIL_TEMPLATE_UPDATED: 'Email Template Updated',
    USER_CREATED: 'User Created / Updated',
  };
  return labels[action] || action.replace(/_/g, ' ');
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
        <TextInput value={query} onChangeText={setQuery} placeholder="Search activity log by email or claim ID…" style={styles.input} />
      }
      renderItem={({ item }) => (
        <Card>
          <Text style={styles.title}>{friendlyMobileAuditLabel(item.action)}</Text>
          <Text style={styles.meta}>Who: {item.actorEmail} • {item.entityId || item.entity}</Text>
          <Text style={styles.meta}>{item.timestamp}</Text>
        </Card>
      )}
    />
  );
}

export function AdminHealthScreen() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const [fullMode, setFullMode] = useState(false);
  const health = useQuery({
    queryKey: ['adminHealth', fullMode],
    queryFn: () => mobileExtendedApi.adminGetHealth(fullMode),
  });
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleFixDuplicates() {
    setBusy(true);
    try {
      const res = await mobileApi.adminFixDuplicates({ dryRun: false });
      const r = res.result;
      setStatusMsg(
        `Removed ${r.removedCount ?? 0} duplicate(s), Detached ${r.detachedCount ?? 0}, Re-synced ${r.reSyncedCount ?? 0}.`
      );
      qc.invalidateQueries({ queryKey: ['adminHealth'] });
      qc.invalidateQueries({ queryKey: ['adminRecords'] });
      qc.invalidateQueries({ queryKey: ['records'] });
    } catch (err) {
      Alert.alert('Fix Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRepairSheets() {
    setBusy(true);
    try {
      const res = await mobileExtendedApi.adminRepairSheets(false);
      setStatusMsg(`Checked & repaired ${res.result.checkedCount} employee Sheet tab(s).`);
      qc.invalidateQueries({ queryKey: ['adminHealth'] });
    } catch (err) {
      Alert.alert('Repair Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const b = boot.data?.branding;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={<RefreshControl refreshing={health.isRefetching} onRefresh={() => health.refetch()} />}
    >
      <Card title={`System Health • ${health.data?.health.status === 'PASS' ? 'Everything Healthy' : health.data?.health.status || 'Checking…'}`}>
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
          <PrimaryButton
            label={fullMode ? 'Re-Run Full Formula Scan' : 'Run Full Workbook & Formula Scan'}
            iconName="sparkles-outline"
            variant="secondary"
            loading={health.isFetching}
            onPress={() => {
              if (!fullMode) setFullMode(true);
              else void health.refetch();
            }}
          />
          <PrimaryButton label="Create Missing Tabs & Repair Sheets" iconName="construct-outline" variant="secondary" loading={busy} onPress={handleRepairSheets} />
          <PrimaryButton label="Smart Scan & Remove Duplicates" iconName="sparkles-outline" loading={busy} onPress={handleFixDuplicates} />
          {b?.spreadsheetUrl ? <PrimaryButton label="Open Google Sheet" iconName="grid-outline" variant="secondary" onPress={() => Linking.openURL(b.spreadsheetUrl!)} /> : null}
          {statusMsg ? <Text style={styles.meta}>{statusMsg}</Text> : null}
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
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: T.border, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: T.border, backgroundColor: '#fff' },
  chipActive: { backgroundColor: T.primary, borderColor: T.primary },
  chipText: { fontSize: 12, fontWeight: '700', color: T.text },
  healthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: T.border },
});
