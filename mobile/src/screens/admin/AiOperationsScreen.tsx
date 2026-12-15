import React, { useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  mobileAiOpsApi,
  type MobileAiMode,
  type MobileAiModelOption,
  type MobileAiProviderId,
} from '../../api/aiOpsClient';
import { AiProviderBrandSvg } from '../../components/BrandMark';
import { Card, PrimaryButton, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';

type TabId = 'AGENT' | 'ERRORS' | 'REPAIRS' | 'PROVIDERS' | 'PERMS' | 'SYSTEM';

export function AiOperationsScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['aiOpsOverview'], queryFn: () => mobileAiOpsApi.getOverview() });
  const [tab, setTab] = useState<TabId>('AGENT');
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<MobileAiMode>('DIAGNOSE');
  const [selectedProvider, setSelectedProvider] = useState<MobileAiProviderId | ''>('');
  const [selectedModel, setSelectedModel] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [reply, setReply] = useState<Awaited<ReturnType<typeof mobileAiOpsApi.queryAgent>>['result'] | null>(null);
  const [keyDrafts, setKeyDrafts] = useState<Partial<Record<MobileAiProviderId, string>>>({});
  const [modelDrafts, setModelDrafts] = useState<Partial<Record<MobileAiProviderId, string>>>({});
  const [liveCatalog, setLiveCatalog] = useState<Partial<Record<MobileAiProviderId, MobileAiModelOption[]>>>({});
  const [busyKey, setBusyKey] = useState('');

  async function refreshModels(pid: MobileAiProviderId) {
    setBusyKey(`models_${pid}`);
    try {
      const res = await mobileAiOpsApi.listProviderModels(pid);
      setLiveCatalog((prev) => ({ ...prev, [pid]: res.models }));
      if (res.note) Alert.alert(`${pid} Models`, res.note);
    } catch (err) {
      Alert.alert(`${pid} Models`, err instanceof Error ? err.message : 'Unable to fetch models');
    } finally {
      setBusyKey('');
    }
  }

  async function runQuery(custom?: string) {
    const text = (custom ?? prompt).trim();
    if (!text || runningId) return;
    const reqId = `AGT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    setRunningId(reqId);
    try {
      const res = await mobileAiOpsApi.queryAgent({
        prompt: text,
        mode,
        provider: selectedProvider || undefined,
        model: selectedModel.trim() || undefined,
        agentRequestId: reqId,
      });
      setReply(res.result);
      void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
    } catch (err) {
      Alert.alert('AI Operations', err instanceof Error ? err.message : String(err));
    } finally {
      setRunningId(null);
    }
  }

  async function stopActiveRun() {
    if (!runningId) return;
    await mobileAiOpsApi.stopRun(runningId).catch(() => {});
    setRunningId(null);
    Alert.alert('Stopped', 'STOP AGENT triggered cleanly. Completed checks remain audited.');
  }

  async function handleApprove(approvalId: string, decision: 'APPROVE' | 'CANCEL') {
    setBusyKey(approvalId);
    try {
      await mobileAiOpsApi.decideApproval(approvalId, decision);
      void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
      Alert.alert('Updated', `Approval ${decision === 'APPROVE' ? 'executed & verified' : 'cancelled'}.`);
    } catch (err) {
      Alert.alert('Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey('');
    }
  }

  const ov = q.data;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
    >
      <Card title="SnapNPay AI Operations Center">
        <Text style={styles.meta}>
          Admin-only AI operations, Excel/Sheet audits, RNP traces, BYOK providers & approval-gated repairs.
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(
              [
                ['AGENT', 'Agent'],
                ['ERRORS', `Errors (${ov?.errorCenter.openCount ?? 0})`],
                ['REPAIRS', 'Approvals'],
                ['PROVIDERS', 'Providers'],
                ['PERMS', 'Permissions'],
                ['SYSTEM', 'System Check'],
              ] as Array<[TabId, string]>
            ).map(([id, label]) => (
              <Pressable
                key={id}
                onPress={() => setTab(id)}
                style={[styles.pill, tab === id && styles.pillActive]}
              >
                <Text style={[styles.pillText, tab === id && { color: '#fff' }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </Card>

      {tab === 'AGENT' ? (
        <View>
          <Card title="Ask, Trace or Diagnose">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {(['EXPLAIN', 'DIAGNOSE', 'FIX', 'VERIFY', 'AUDIT'] as MobileAiMode[]).map((m) => (
                <Pressable key={m} onPress={() => setMode(m)} style={[styles.pill, mode === m && styles.pillActive]}>
                  <Text style={[styles.pillText, mode === m && { color: '#fff' }]}>{m}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={[styles.meta, { marginTop: 8, marginBottom: 4 }]}>
              Provider (Default: {ov?.budget?.preferredProvider || 'CLAUDE'}):
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Pressable
                  onPress={() => {
                    setSelectedProvider('');
                    setSelectedModel('');
                  }}
                  style={[styles.pill, selectedProvider === '' && styles.pillActive]}
                >
                  <Text style={[styles.pillText, selectedProvider === '' && { color: '#fff' }]}>Default</Text>
                </Pressable>
                {(['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as MobileAiProviderId[]).map((pid) => (
                  <Pressable
                    key={pid}
                    onPress={() => {
                      setSelectedProvider(pid);
                      setSelectedModel('');
                    }}
                    style={[styles.pill, selectedProvider === pid && styles.pillActive]}
                  >
                    <Text style={[styles.pillText, selectedProvider === pid && { color: '#fff' }]}>{pid}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
            {(() => {
              const activeP = (selectedProvider || ov?.budget?.preferredProvider || 'CLAUDE') as MobileAiProviderId;
              const models = liveCatalog[activeP] || ov?.modelCatalog?.[activeP] || [];
              if (!models.length) return null;
              return (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Pressable
                      onPress={() => setSelectedModel('')}
                      style={[styles.pill, selectedModel === '' && styles.pillActive]}
                    >
                      <Text style={[styles.pillText, selectedModel === '' && { color: '#fff' }]}>
                        Auto ({ov?.providers?.[activeP]?.model || 'Saved'})
                      </Text>
                    </Pressable>
                    {models.slice(0, 12).map((mod) => (
                      <Pressable
                        key={mod.id}
                        onPress={() => setSelectedModel(mod.id)}
                        style={[styles.pill, selectedModel === mod.id && styles.pillActive]}
                      >
                        <Text style={[styles.pillText, selectedModel === mod.id && { color: '#fff' }]}>
                          {mod.id}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              );
            })()}
            <TextInput
              value={prompt}
              onChangeText={setPrompt}
              placeholder="e.g. Trace RNP-20261214-XXXX or Check failed reimbursements"
              multiline
              style={styles.textarea}
            />
            <View style={{ gap: 8, marginTop: 10 }}>
              <PrimaryButton
                label={runningId ? 'Running Operational Checks…' : `Run (${mode})`}
                iconName="flash-outline"
                loading={Boolean(runningId)}
                onPress={() => void runQuery()}
              />
              {runningId ? (
                <PrimaryButton label="STOP AGENT" iconName="stop-circle-outline" variant="danger" onPress={() => void stopActiveRun()} />
              ) : null}
              <PrimaryButton
                label="Calculate Total Sums & Sheet Preview"
                iconName="calculator-outline"
                variant="secondary"
                onPress={() => void runQuery('Calculate total expenses & breakdown across Excel sheet')}
              />
              <PrimaryButton
                label="AI Check Pending Receipts"
                iconName="sparkles-outline"
                variant="secondary"
                onPress={() => void runQuery('Run AI Vision OCR check on pending receipts')}
              />
              <PrimaryButton
                label="Check Workbook & Formulas"
                iconName="grid-outline"
                variant="secondary"
                onPress={() => void runQuery('Inspect Google Sheet workbook, headers & formulas')}
              />
              <PrimaryButton
                label="Check Failed Submissions Today"
                iconName="alert-circle-outline"
                variant="secondary"
                onPress={() => void runQuery("Why are today's reimbursements failing?")}
              />
            </View>
          </Card>

          {reply ? (
            <Card title="Operational Result">
              <StatusBadge status={reply.risk} />
              <Text style={styles.plainSummary}>{reply.simpleExplanation}</Text>
              <Text style={styles.line}>Where: {reply.where}</Text>
              <Text style={styles.line}>Why: {reply.why}</Text>
              <Text style={styles.line}>Next Step: {reply.nextStep}</Text>
              <Text style={[styles.meta, { marginTop: 6 }]}>
                Engine: {reply.providerUsed} ({reply.modelUsed})
              </Text>
              {reply.links && reply.links.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                  {reply.links.map((lnk, idx) => (
                    <Pressable
                      key={`${lnk.url}_${idx}`}
                      onPress={() => Linking.openURL(lnk.url)}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: T.warmSurface, borderWidth: 1, borderColor: T.border }}
                    >
                      <Text style={{ color: T.primary, fontWeight: '700', fontSize: 12 }}>{lnk.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {reply.previewTable && reply.previewTable.rows.length > 0 ? (
                <View style={{ marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: T.warmSurface, borderWidth: 1, borderColor: T.border }}>
                  <Text style={{ fontWeight: '800', color: T.text, fontSize: 12.5, marginBottom: 6 }}>
                    {reply.previewTable.title}
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator>
                    <View>
                      <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: T.border, paddingBottom: 4 }}>
                        {reply.previewTable.columns.map((col) => (
                          <Text key={col} style={{ width: 96, fontWeight: '800', fontSize: 11.5, color: T.secondary }}>{col}</Text>
                        ))}
                      </View>
                      {reply.previewTable.rows.slice(0, 10).map((row, idx) => (
                        <View key={idx} style={{ flexDirection: 'row', paddingVertical: 4, borderBottomWidth: 0.5, borderColor: T.border }}>
                          {row.map((cell, cIdx) => (
                            <Text key={cIdx} numberOfLines={1} style={{ width: 96, fontSize: 11.5, color: T.text }}>
                              {String(cell)}
                            </Text>
                          ))}
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                  {reply.previewTable.footer ? (
                    <Text style={{ fontWeight: '700', fontSize: 11.5, color: T.primary, marginTop: 6 }}>
                      {reply.previewTable.footer}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {reply.proposedApprovals.map((apr) => (
                <View key={apr.approvalId} style={styles.aprBox}>
                  <Text style={styles.aprTitle}>{apr.title}</Text>
                  <Text style={styles.line}>Before: {apr.oldValue} → After: {apr.newValue}</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton
                        label="Approve"
                        loading={busyKey === apr.approvalId}
                        onPress={() => void handleApprove(apr.approvalId, 'APPROVE')}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton
                        label="Cancel"
                        variant="secondary"
                        onPress={() => void handleApprove(apr.approvalId, 'CANCEL')}
                      />
                    </View>
                  </View>
                </View>
              ))}
            </Card>
          ) : null}
        </View>
      ) : null}

      {tab === 'ERRORS' ? (
        <Card title={`Error Center (${ov?.errorCenter.openCount ?? 0} Open)`}>
          {(ov?.errorCenter.errors || []).length === 0 ? (
            <Text style={styles.meta}>No open system errors detected.</Text>
          ) : (
            (ov?.errorCenter.errors || []).map((e) => (
              <View key={e.errorCode} style={styles.itemRow}>
                <Text style={styles.itemTitle}>{e.errorCode} ({e.occurrences}×)</Text>
                <Text style={styles.line}>{e.sampleMessage}</Text>
                <Text style={styles.meta}>Fix: {e.recommendedFix}</Text>
                <View style={{ marginTop: 8 }}>
                  <PrimaryButton
                    label="Explain with AI Agent"
                    variant="secondary"
                    onPress={() => {
                      setTab('AGENT');
                      setPrompt(`Explain ${e.errorCode}: ${e.sampleMessage}`);
                      void runQuery(`Explain ${e.errorCode}: ${e.sampleMessage}`);
                    }}
                  />
                </View>
              </View>
            ))
          )}
        </Card>
      ) : null}

      {tab === 'REPAIRS' ? (
        <Card title="Approvals & Rollback">
          {(ov?.approvals || []).length === 0 ? (
            <Text style={styles.meta}>No pending or completed approvals yet.</Text>
          ) : (
            (ov?.approvals || []).map((a) => (
              <View key={a.approvalId} style={styles.itemRow}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={styles.itemTitle}>{a.title}</Text>
                  <StatusBadge status={a.status} />
                </View>
                <Text style={styles.line}>Where: {a.where}</Text>
                <Text style={styles.meta}>Before: {a.oldValue} → After: {a.newValue}</Text>
                {a.status === 'PENDING' ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton label="Approve" onPress={() => void handleApprove(a.approvalId, 'APPROVE')} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton label="Cancel" variant="secondary" onPress={() => void handleApprove(a.approvalId, 'CANCEL')} />
                    </View>
                  </View>
                ) : null}
              </View>
            ))
          )}
        </Card>
      ) : null}

      {tab === 'PROVIDERS' ? (
        <View>
          {(['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as MobileAiProviderId[]).map((pid) => {
            const p = ov?.providers?.[pid];
            const models = liveCatalog[pid] || ov?.modelCatalog?.[pid] || [];
            const currentModel = modelDrafts[pid] ?? p?.model ?? '';
            const isDefault = ov?.budget?.preferredProvider === pid;
            return (
              <Card key={pid}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <AiProviderBrandSvg provider={pid} size={28} />
                    <View>
                      <Text style={{ fontWeight: '800', fontSize: 15, color: T.text }}>{pid}</Text>
                      <Text style={styles.meta}>{isDefault ? '★ Default Agent Provider' : p?.status || 'LOADING'}</Text>
                    </View>
                  </View>
                  <StatusBadge status={p?.status || 'NOT_CONFIGURED'} />
                </View>
                <Text style={styles.meta}>Key: {p?.maskedKey || 'Not set'} • Active Model: {p?.model || ''}</Text>
                <TextInput
                  value={keyDrafts[pid] || ''}
                  onChangeText={(v) => setKeyDrafts((prev) => ({ ...prev, [pid]: v }))}
                  placeholder={`Enter ${pid} API Key (Encrypted Vault)`}
                  secureTextEntry
                  style={[styles.input, { marginTop: 10 }]}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <Text style={styles.meta}>Select or Type Any Model ({models.length} listed)</Text>
                  <Pressable onPress={() => void refreshModels(pid)}>
                    <Text style={{ color: T.primary, fontWeight: '800', fontSize: 12 }}>
                      {busyKey === `models_${pid}` ? 'Fetching…' : 'Load Live Models'}
                    </Text>
                  </Pressable>
                </View>
                {models.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {models.slice(0, 15).map((m) => (
                        <Pressable
                          key={m.id}
                          onPress={() => setModelDrafts((prev) => ({ ...prev, [pid]: m.id }))}
                          style={[styles.pill, currentModel === m.id && styles.pillActive]}
                        >
                          <Text style={[styles.pillText, currentModel === m.id && { color: '#fff' }]}>{m.id}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                ) : null}
                <TextInput
                  value={currentModel}
                  onChangeText={(v) => setModelDrafts((prev) => ({ ...prev, [pid]: v }))}
                  placeholder={`Model ID for ${pid}`}
                  style={[styles.input, { marginTop: 8 }]}
                />
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <View style={{ flex: 1, minWidth: 110 }}>
                    <PrimaryButton
                      label="Save Key / Model"
                      onPress={async () => {
                        const keyVal = keyDrafts[pid]?.trim();
                        const modVal = currentModel.trim();
                        if (!keyVal && !modVal) return;
                        await mobileAiOpsApi.saveProvider(pid, {
                          ...(keyVal ? { apiKey: keyVal } : {}),
                          ...(modVal ? { model: modVal } : {}),
                          enabled: true,
                        });
                        setKeyDrafts((prev) => ({ ...prev, [pid]: '' }));
                        void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
                        Alert.alert('Saved ✓', `${pid} key/model synced across Web & Mobile.`);
                      }}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 90 }}>
                    <PrimaryButton
                      label="Test"
                      variant="secondary"
                      onPress={async () => {
                        const res = await mobileAiOpsApi.testProvider(pid);
                        Alert.alert(res.ok ? 'Connected ✓' : 'Failed', res.detail);
                        void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
                      }}
                    />
                  </View>
                  {!isDefault ? (
                    <View style={{ flex: 1, minWidth: 100 }}>
                      <PrimaryButton
                        label="Set Default"
                        variant="secondary"
                        onPress={async () => {
                          await mobileAiOpsApi.updateBudget({ preferredProvider: pid });
                          void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
                          Alert.alert('Updated ✓', `${pid} set as default across Web & App.`);
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              </Card>
            );
          })}
        </View>
      ) : null}

      {tab === 'PERMS' ? (
        <Card title="Workspace Permissions">
          {(
            [
              ['gmailRead', 'Gmail Read (Scoped)'],
              ['driveRead', 'Drive Read / Verify'],
              ['sheetsRead', 'Sheets Read & Audit'],
              ['sheetsSafeRepair', 'Safe Auto-Repair (Headers/Formulas)'],
              ['sheetsAdminEdit', 'Admin Cell Edit (Requires Approval)'],
              ['autoSafeRepair', 'Automatic Level-2 Repairs'],
            ] as const
          ).map(([k, label]) => (
            <View key={k} style={styles.switchRow}>
              <Text style={styles.line}>{label}</Text>
              <Switch
                value={Boolean(ov?.permissions?.[k])}
                onValueChange={async (v) => {
                  await mobileAiOpsApi.updatePermissions({ [k]: v });
                  void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
                }}
              />
            </View>
          ))}
        </Card>
      ) : null}

      {tab === 'SYSTEM' ? (
        <Card title="AI System Readiness Check">
          {(ov?.systemCheck || []).map((s) => (
            <View key={s.service} style={styles.itemRow}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.itemTitle}>{s.service}</Text>
                <StatusBadge status={s.status === 'READY' ? 'PASS' : s.status} />
              </View>
              <Text style={styles.meta}>{s.what}</Text>
            </View>
          ))}
        </Card>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  meta: { fontSize: 12.5, color: T.muted },
  line: { fontSize: 13.5, color: T.text, marginTop: 4 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: '#fff',
  },
  pillActive: { backgroundColor: T.primary, borderColor: T.primary },
  pillText: { fontSize: 12, fontWeight: '700', color: T.deepGreen },
  textarea: {
    minHeight: 84,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#fff',
    textAlignVertical: 'top',
    color: T.text,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    color: T.text,
  },
  plainSummary: { fontSize: 14.5, fontWeight: '600', color: T.deepGreen, marginTop: 10, lineHeight: 20 },
  aprBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
  },
  aprTitle: { fontSize: 14, fontWeight: '800', color: '#92400E' },
  itemRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: T.border },
  itemTitle: { fontSize: 14, fontWeight: '700', color: T.deepGreen },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
});
