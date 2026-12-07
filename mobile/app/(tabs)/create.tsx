import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { mobileApi } from '../../src/api/client';
import { Card, PrimaryButton } from '../../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../src/constants/theme';
import { clearFormDraft, enqueueOfflineSubmission, loadFormDraft, saveFormDraft } from '../../src/services/offlineQueue';

const expenseSchema = z.object({
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date'),
  enteredAmount: z.number().positive('Enter a positive amount').max(100000),
  expenseType: z.string().min(1, 'Select Type of Expense'),
  location: z.string().min(1, 'Select Location'),
  expenseDetails: z.string().min(3, 'Enter at least 3 characters for details'),
});

function OptionChips({
  label,
  options,
  value,
  onSelect,
}: {
  label: string;
  options: Array<{ value: string; displayLabel: string }>;
  value: string;
  onSelect: (val: string) => void;
}) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>{label}</Text>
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
    </View>
  );
}

export default function CreateExpenseScreen() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => mobileApi.getBootstrap() });
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [enteredAmount, setEnteredAmount] = useState('');
  const [expenseType, setExpenseType] = useState('');
  const [location, setLocation] = useState('');
  const [cciName, setCciName] = useState('');
  const [modeOfTransport, setModeOfTransport] = useState('');
  const [projectAdmin, setProjectAdmin] = useState('');
  const [expenseDetails, setExpenseDetails] = useState('');
  const [comments, setComments] = useState('');
  const [attachedFile, setAttachedFile] = useState<{ name: string; mimeType: string; base64: string } | null>(null);
  const [gpayFile, setGpayFile] = useState<{ name: string; mimeType: string; base64: string } | null>(null);
  const [stageText, setStageText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const listsByField = useMemo(() => {
    const map: Record<string, Array<{ value: string; displayLabel: string }>> = {};
    (boot.data?.lists || []).filter((x) => x.active).forEach((item) => {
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
    loadFormDraft().then((d) => {
      if (!d) return;
      if (d.expenseDate) setExpenseDate(d.expenseDate);
      if (d.enteredAmount) setEnteredAmount(d.enteredAmount);
      if (d.expenseType) setExpenseType(d.expenseType);
      if (d.location) setLocation(d.location);
      if (d.expenseDetails) setExpenseDetails(d.expenseDetails);
      if (d.comments) setComments(d.comments);
    });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      saveFormDraft({ expenseDate, enteredAmount, expenseType, location, expenseDetails, comments });
    }, 300);
    return () => clearTimeout(t);
  }, [expenseDate, enteredAmount, expenseType, location, expenseDetails, comments]);

  async function pickPhoto(useCamera = false, target: 'BILL' | 'GPAY' = 'BILL') {
    if (useCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera Permission', 'Allow Camera permission to capture receipt photos.');
        return;
      }
    }
    const pickerOpts: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      base64: true,
      quality: 0.55,
      exif: false,
    };
    const res = useCamera
      ? await ImagePicker.launchCameraAsync(pickerOpts)
      : await ImagePicker.launchImageLibraryAsync(pickerOpts);
    if (!res.canceled && res.assets[0]) {
      const asset = res.assets[0];
      const next = {
        name: asset.fileName || (target === 'GPAY' ? 'payment-proof.jpg' : 'bill.jpg'),
        mimeType: asset.mimeType || 'image/jpeg',
        base64: asset.base64 || '',
      };
      if (target === 'GPAY') setGpayFile(next);
      else setAttachedFile(next);
    }
  }

  async function pickDocument(target: 'BILL' | 'GPAY' = 'BILL') {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'] });
    if (!res.canceled && res.assets[0]) {
      const asset = res.assets[0];
      const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
      const fileObj = {
        name: asset.name,
        mimeType: asset.mimeType || 'application/pdf',
        base64,
      };
      if (target === 'GPAY') setGpayFile(fileObj);
      else setAttachedFile(fileObj);
    }
  }

  async function handleSubmit() {
    if (submitting) return;
    const parsed = expenseSchema.safeParse({
      expenseDate,
      enteredAmount: Number(enteredAmount),
      expenseType,
      location,
      expenseDetails,
    });
    if (!parsed.success) {
      Alert.alert('Check Form Fields', parsed.error.issues.map((i) => i.message).join('\n'));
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
      const hasBill = Boolean(attachedFile && attachedFile.base64);
      const hasGpay = Boolean(gpayFile && gpayFile.base64);
      if (hasBill || hasGpay) {
        setStageText(hasBill && hasGpay ? 'Uploading attachments in parallel...' : 'Uploading attachment to Drive...');
        const [billRes, gpayRes] = await Promise.all([
          hasBill
            ? mobileApi.uploadDocument({
                filename: attachedFile!.name,
                mimeType: attachedFile!.mimeType,
                base64Content: attachedFile!.base64,
                kind: 'BILL',
              })
            : Promise.resolve(null),
          hasGpay
            ? mobileApi.uploadDocument({
                filename: gpayFile!.name,
                mimeType: gpayFile!.mimeType,
                base64Content: gpayFile!.base64,
                kind: 'GPAY',
              })
            : Promise.resolve(null),
        ]);
        if (billRes) {
          payload.driveFileId = billRes.document.driveFileId;
          payload.driveUrl = billRes.document.driveUrl;
        }
        if (gpayRes) {
          payload.gpayFileId = gpayRes.document.driveFileId;
          payload.gpayUrl = gpayRes.document.driveUrl;
        }
      }
      setStageText('Saving to Registry & Employee Sheet...');
      const res = await mobileApi.createRecord(payload);
      await clearFormDraft();
      setEnteredAmount('');
      setExpenseDetails('');
      setComments('');
      setAttachedFile(null);
      setGpayFile(null);
      setStageText('');
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['records'] });
      Alert.alert('Submitted', `Reimbursement ${res.record.reimbursementId} saved.`);
    } catch (err) {
      setStageText('');
      await enqueueOfflineSubmission({
        clientRequestId: reqId,
        payload,
        createdAt: new Date().toISOString(),
        retryCount: 0,
      });
      Alert.alert(
        'Offline — Queued for Sync',
        'Could not reach server. Your claim is safely saved locally with idempotent ID ' + reqId + ' and will sync when online.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Card title="1. Expense Information">
        <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
        <TextInput value={expenseDate} onChangeText={setExpenseDate} style={styles.input} />
        <Text style={styles.label}>Amount</Text>
        <TextInput value={enteredAmount} onChangeText={setEnteredAmount} keyboardType="decimal-pad" placeholder="0.00" style={styles.input} />
        <OptionChips label="Type of Expense *" options={listsByField['Type of expense'] || []} value={expenseType} onSelect={setExpenseType} />
        <OptionChips label="Location *" options={listsByField['Location'] || []} value={location} onSelect={setLocation} />
        <OptionChips label="CCI Name" options={listsByField['CCI Name'] || []} value={cciName} onSelect={setCciName} />
        <OptionChips label="Mode of Transport" options={listsByField['Mode of transport'] || []} value={modeOfTransport} onSelect={setModeOfTransport} />
        <OptionChips label="Project / Admin" options={listsByField['Project/Admin'] || []} value={projectAdmin} onSelect={setProjectAdmin} />
      </Card>

      <Card title="2. Expense Details">
        <TextInput
          value={expenseDetails}
          onChangeText={setExpenseDetails}
          multiline
          placeholder="Example: Auto from Home to CCI"
          style={[styles.input, { minHeight: 100, textAlignVertical: 'top' }]}
        />
      </Card>

      <Card title="3. Bill Upload">
        <View style={{ gap: 10 }}>
          <PrimaryButton label="Take Receipt Photo" iconName="camera-outline" onPress={() => pickPhoto(true, 'BILL')} />
          <PrimaryButton label="Choose Photo from Library" iconName="image-outline" variant="secondary" onPress={() => pickPhoto(false, 'BILL')} />
          <PrimaryButton label="Choose PDF / Document" iconName="document-attach-outline" variant="secondary" onPress={() => pickDocument('BILL')} />
          {attachedFile ? <Text style={styles.attached}>Attached: {attachedFile.name}</Text> : null}
        </View>
      </Card>

      <Card title="4. Comments (Optional)">
        <Text style={styles.label}>Your Extra Note (Optional — saved in Excel Comments)</Text>
        <TextInput value={comments} onChangeText={setComments} multiline placeholder="Add your extra note here (e.g., split bill, cash payment)" style={[styles.input, { minHeight: 80 }]} />
        <View style={{ gap: 10 }}>
          <PrimaryButton label="Take Proof Photo (Optional)" iconName="camera-outline" variant="secondary" onPress={() => pickPhoto(true, 'GPAY')} />
          <PrimaryButton label="Attach Photo / Screenshot (Optional)" iconName="image-outline" variant="secondary" onPress={() => pickPhoto(false, 'GPAY')} />
          <PrimaryButton label="Attach Supporting File (Optional)" iconName="document-attach-outline" variant="secondary" onPress={() => pickDocument('GPAY')} />
          {gpayFile ? <Text style={styles.attached}>[Attached] {gpayFile.name}</Text> : null}
        </View>
      </Card>

      <Card title="5. Cross-Check Pricing & Details">
        <Text style={styles.reviewLine}>
          Amount: {boot.data?.branding.currencySymbol || '₹'}{Number.isFinite(Number(enteredAmount)) && Number(enteredAmount) > 0 ? Number(enteredAmount).toFixed(2) : '0.00'} • Date: {expenseDate || '—'}
        </Text>
        <Text style={styles.reviewLine}>
          Type &amp; Location: {expenseType || 'Not selected'} • {location || 'Not selected'}
        </Text>
        <Text style={styles.reviewLine}>
          Details: {expenseDetails.trim() || 'Not entered'}
        </Text>
        <Text style={styles.reviewLine}>
          Bill: {attachedFile ? attachedFile.name : 'Not attached'} • Comments file: {gpayFile ? `[Attached] ${gpayFile.name}` : 'None'}
        </Text>
      </Card>

      {stageText ? <Text style={styles.stage}>{stageText}</Text> : null}
      <PrimaryButton label="Submit Reimbursement" onPress={handleSubmit} loading={submitting} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  content: { padding: 16, paddingBottom: 40 },
  label: { fontSize: 13, fontWeight: '700', color: T.secondary, marginBottom: 6 },
  input: { minHeight: 46, borderWidth: 1, borderColor: T.border, borderRadius: 10, padding: 10, marginBottom: 12, backgroundColor: '#fff', fontSize: 15 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: T.border, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { fontSize: 13, fontWeight: '600', color: T.deepGreen },
  attached: { fontSize: 13, color: T.success, fontWeight: '700', marginTop: 4 },
  reviewLine: { fontSize: 13, color: T.deepGreen, marginBottom: 4 },
  stage: { fontSize: 13, color: T.primary, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
});
