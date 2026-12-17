import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  mobileAiOpsApi,
  type MobileAiMode,
  type MobileAiModelOption,
  type MobileAiProviderId,
} from '../../api/aiOpsClient';
import { AiProviderBrandSvg, GuardiansUmbrellaSvg } from '../../components/BrandMark';
import { Card, PrimaryButton, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';
import {
  MobileActivityTab,
  MobileErrorsTab,
  MobileMemoryTab,
  MobilePermissionsTab,
  MobileProvidersTab,
  MobileRepairsTab,
  MobileSystemCheckTab,
  MobileToolCallsAccordion,
  MobileUsageTab,
  friendlyMobileText,
  type MobileMemoryItem,
  type MobileUsageItem,
} from './AiOperationsMobilePanels';

const AI_BLUE = '#0052CC';
const AI_BLUE_SOFT = '#F0F5FF';
const AI_BLUE_BORDER = '#D6E4FF';
const AI_INK = '#1A1F2E';
const AI_MUTED = '#64748B';
const AI_BG = '#FAF9F7';
const AI_BORDER = '#E8E6E3';
const AI_STONE = '#F3F1EF';
const AI_GREEN = '#2D7F4A';
const AI_GREEN_BG = '#F0F7F2';

type PrimaryTab = 'AGENT' | 'ERRORS' | 'REPAIRS' | 'PROVIDERS' | 'PERMISSIONS' | 'USAGE' | 'ACTIVITY' | 'MEMORY';
type MoreSubView = 'PROVIDERS' | 'PERMISSIONS' | 'USAGE' | 'MEMORY' | 'SYSTEM';

const MODE_OPTIONS: Array<{ id: MobileAiMode; label: string; desc: string }> = [
  { id: 'DIAGNOSE', label: 'Diagnose', desc: 'Find out what is wrong.' },
  { id: 'FIX', label: 'Fix', desc: 'Prepare a safe fix.' },
  { id: 'VERIFY', label: 'Verify', desc: 'Check whether it is working.' },
  { id: 'EXPLAIN', label: 'Explain', desc: 'Explain in plain terms.' },
  { id: 'AUDIT', label: 'Audit', desc: 'Review activity and policy checks.' },
  { id: 'REVIEW', label: 'Review', desc: 'Check code and configuration.' },
  { id: 'OPTIMIZE', label: 'Optimize', desc: 'Find slow steps and speedups.' },
  { id: 'DOCUMENT', label: 'Document', desc: 'Summarize rules and guides.' },
  { id: 'DEPLOY', label: 'Deploy', desc: 'Check build and release readiness.' },
];

const QUICK_PROMPTS = [
  { label: "Why are today's claims failing?", prompt: "Why are today's reimbursements failing?" },
  { label: 'Calculate Sheet INR totals', prompt: 'Calculate total expenses & breakdown across Excel sheet' },
  { label: 'AI Check pending receipts', prompt: 'Run AI Vision OCR check on pending receipts' },
  { label: 'Check broken receipt links', prompt: 'Check broken Drive receipt links & folders' },
  { label: 'Check Google Sheet formulas', prompt: 'Inspect Google Sheet workbook, headers & formulas' },
  { label: "Why can't a user sign in?", prompt: 'Check why a user cannot sign in' },
];

type QueryResultType = Awaited<ReturnType<typeof mobileAiOpsApi.queryAgent>>['result'];

interface MobileChatTurn {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text?: string;
  mode?: MobileAiMode;
  result?: QueryResultType;
}

export function AiOperationsScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['aiOpsOverview'], queryFn: () => mobileAiOpsApi.getOverview() });

  const [tab, setTab] = useState<PrimaryTab>('AGENT');
  const [moreView, setMoreView] = useState<MoreSubView | null>(null);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<MobileAiMode>('DIAGNOSE');
  const [selectedProvider, setSelectedProvider] = useState<MobileAiProviderId | ''>('');
  const [selectedModel, setSelectedModel] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [conversation, setConversation] = useState<MobileChatTurn[]>([]);

  const [modeSheetOpen, setModeSheetOpen] = useState(false);
  const [providerSheetOpen, setProviderSheetOpen] = useState(false);
  const [skillsSheetOpen, setSkillsSheetOpen] = useState(false);
  const [expandedTechIds, setExpandedTechIds] = useState<Record<string, boolean>>({});

  const [keyDrafts, setKeyDrafts] = useState<Partial<Record<MobileAiProviderId, string>>>({});
  const [modelDrafts, setModelDrafts] = useState<Partial<Record<MobileAiProviderId, string>>>({});
  const [liveCatalog, setLiveCatalog] = useState<Partial<Record<MobileAiProviderId, MobileAiModelOption[]>>>({});
  const [busyKey, setBusyKey] = useState('');
  const scrollRef = useRef<ScrollView>(null);

  const ov = q.data;
  const ovExtra = (ov || {}) as unknown as {
    usage?: MobileUsageItem[];
    memory?: MobileMemoryItem[];
  };

  async function refreshModels(pid: MobileAiProviderId) {
    setBusyKey(`models_${pid}`);
    try {
      const res = await mobileAiOpsApi.listProviderModels(pid);
      setLiveCatalog((prev) => ({ ...prev, [pid]: res.models }));
    } catch (err) {
      Alert.alert(`${pid} Models`, err instanceof Error ? err.message : 'Unable to fetch models');
    } finally {
      setBusyKey('');
    }
  }

  async function runQuery(customPrompt?: string, customMode?: MobileAiMode) {
    const text = (customPrompt ?? prompt).trim();
    if (!text || runningId) return;
    const activeMode = customMode || mode;
    const reqId = `AGT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    setConversation((prev) => [...prev, { id: `${reqId}-u`, role: 'user', text, mode: activeMode }]);
    if (!customPrompt) setPrompt('');
    setRunningId(reqId);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const res = await mobileAiOpsApi.queryAgent({
        prompt: text,
        mode: activeMode,
        provider: selectedProvider || undefined,
        model: selectedModel.trim() || undefined,
        agentRequestId: reqId,
      });
      setConversation((prev) => [...prev, { id: `${reqId}-a`, role: 'assistant', result: res.result }]);
      void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request could not finish.';
      setConversation((prev) => [...prev, { id: `${reqId}-e`, role: 'error', text: msg }]);
    } finally {
      setRunningId(null);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }

  async function stopActiveRun() {
    if (!runningId) return;
    await mobileAiOpsApi.stopRun(runningId).catch(() => {});
    setRunningId(null);
    Alert.alert('Stopped', 'Agent run stopped cleanly. Completed checks remain audited.');
  }

  async function handleApprove(approvalId: string, decision: 'APPROVE' | 'CANCEL', risk?: string, title?: string) {
    if (decision === 'APPROVE' && /HIGH|CRITICAL|FINANCIAL|LEVEL_3|LEVEL_4|DESTRUCTIVE/i.test(String(risk || ''))) {
      Alert.alert(
        'Confirm High-Risk Repair',
        `Approve "${title || 'this change'}"? A rollback record is saved automatically.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Approve & Fix', style: 'destructive', onPress: () => void executeApprove(approvalId, decision) },
        ]
      );
      return;
    }
    await executeApprove(approvalId, decision);
  }

  async function executeApprove(approvalId: string, decision: 'APPROVE' | 'CANCEL') {
    setBusyKey(approvalId);
    try {
      await mobileAiOpsApi.decideApproval(approvalId, decision);
      void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
      Alert.alert('Updated', decision === 'APPROVE' ? 'Repair executed & verified.' : 'Approval cancelled.');
    } catch (err) {
      Alert.alert('Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey('');
    }
  }

  const activeProvider = (selectedProvider || ov?.budget?.preferredProvider || 'GEMINI') as MobileAiProviderId;
  const activeProviderCfg = ov?.providers?.[activeProvider];
  const activeModelDisplay = selectedModel || activeProviderCfg?.model || 'Gemini 2.5 Flash';
  const isProviderOnline = Boolean(
    activeProviderCfg?.configured && activeProviderCfg?.enabled && activeProviderCfg?.status !== 'FAILED',
  );
  const activeModels = useMemo(
    () => liveCatalog[activeProvider] || ov?.modelCatalog?.[activeProvider] || [],
    [liveCatalog, ov?.modelCatalog, activeProvider]
  );

  const pendingApprovalsCount = (ov?.approvals || []).filter((a) => a.status === 'PENDING').length;
  const openErrorsCount = ov?.errorCenter?.openCount ?? 0;

  const renderContent = () => {
    if (q.isLoading && !ov) {
      return (
        <View style={{ padding: 16, gap: 12 }}>
          <View style={styles.skeletonCard} />
          <View style={[styles.skeletonCard, { height: 110 }]} />
        </View>
      );
    }

    if (q.isError && !ov) {
      const loadErrMsg = q.error instanceof Error ? q.error.message : 'Unable to reach SnapNPay AI service.';
      const showLoadTech = Boolean(expandedTechIds['overview_err']);
      return (
        <View style={{ padding: 16 }}>
          <Card title="Unable to load AI Operations.">
            <Text style={styles.meta}>
              Your sign-in session may have expired or the server is warming up.
            </Text>
            <View style={{ marginTop: 12, gap: 8 }}>
              <PrimaryButton label="Try Again" iconName="refresh-outline" onPress={() => void q.refetch()} />
              <Pressable
                accessibilityRole="button"
                onPress={() => setExpandedTechIds((p) => ({ ...p, overview_err: !showLoadTech }))}
                style={styles.techToggle}
              >
                <Text style={styles.techToggleTxt}>{showLoadTech ? 'Hide technical details ▲' : 'Technical details ▼'}</Text>
              </Pressable>
              {showLoadTech ? (
                <View style={styles.techPanel}>
                  <Text style={styles.meta}>{loadErrMsg}</Text>
                </View>
              ) : null}
            </View>
          </Card>
        </View>
      );
    }

    if (tab === 'PROVIDERS' && ov) {
      return (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        >
          <MobileProvidersTab
            providers={ov.providers}
            modelCatalog={ov.modelCatalog}
            liveCatalog={liveCatalog}
            preferredProvider={ov.budget.preferredProvider}
            keyDrafts={keyDrafts}
            modelDrafts={modelDrafts}
            busyKey={busyKey}
            onChangeKey={(pid, v) => setKeyDrafts((p) => ({ ...p, [pid]: v }))}
            onChangeModel={(pid, v) => setModelDrafts((p) => ({ ...p, [pid]: v }))}
            onRefreshModels={refreshModels}
            onSave={async (pid) => {
              const keyVal = keyDrafts[pid]?.trim();
              const modVal = (modelDrafts[pid] ?? ov.providers[pid]?.model ?? '').trim();
              if (!keyVal && !modVal) return;
              setBusyKey(`save_${pid}`);
              try {
                await mobileAiOpsApi.saveProvider(pid, {
                  ...(keyVal ? { apiKey: keyVal } : {}),
                  ...(modVal ? { model: modVal } : {}),
                  enabled: true,
                });
                setKeyDrafts((p) => ({ ...p, [pid]: '' }));
                void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
                Alert.alert('Saved ✓', `${pid} synced across Web & Mobile.`);
              } catch (e) {
                Alert.alert('Save Failed', e instanceof Error ? e.message : 'Unable to save provider configuration.');
              } finally {
                setBusyKey('');
              }
            }}
            onTest={async (pid) => {
              setBusyKey(`test_${pid}`);
              try {
                const res = await mobileAiOpsApi.testProvider(pid);
                Alert.alert(res.ok ? 'Connected ✓' : 'Failed', res.detail);
                void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
              } catch (e) {
                Alert.alert('Test Failed', e instanceof Error ? e.message : 'Connection test failed.');
              } finally {
                setBusyKey('');
              }
            }}
            onSetDefault={async (pid) => {
              setBusyKey(`def_${pid}`);
              try {
                await mobileAiOpsApi.updateBudget({ preferredProvider: pid });
                void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
                Alert.alert('Updated ✓', `${pid} set as default across Web & App.`);
              } catch (e) {
                Alert.alert('Update Failed', e instanceof Error ? e.message : 'Unable to update default provider.');
              } finally {
                setBusyKey('');
              }
            }}
          />
        </ScrollView>
      );
    }

    if (tab === 'PERMISSIONS' && ov) {
      return (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        >
          <MobilePermissionsTab
            permissions={ov.permissions}
            onToggle={async (key, nextVal) => {
              try {
                await mobileAiOpsApi.updatePermissions({ [key]: nextVal });
                void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
              } catch (e) {
                Alert.alert('Permission Error', e instanceof Error ? e.message : 'Unable to update permission.');
              }
            }}
          />
        </ScrollView>
      );
    }

    if (tab === 'USAGE' && ov) {
      return (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        >
          <MobileUsageTab
            usage={ovExtra.usage || []}
            budget={ov.budget}
            onToggleFallback={async (next) => {
              try {
                await mobileAiOpsApi.updateBudget({ autoFallback: next });
                void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
              } catch (e) {
                Alert.alert('Budget Setting Error', e instanceof Error ? e.message : 'Unable to update auto-fallback.');
              }
            }}
          />
        </ScrollView>
      );
    }

    if (tab === 'MEMORY') {
      return (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        >
          {moreView === 'SYSTEM' && ov ? (
            <MobileSystemCheckTab checks={ov.systemCheck || []} />
          ) : (
            <MobileMemoryTab memory={ovExtra.memory || []} />
          )}
        </ScrollView>
      );
    }

    if (tab === 'ERRORS') {
      return (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        >
          <MobileErrorsTab
            errors={ov?.errorCenter.errors || []}
            onSendToAgent={(p, m) => {
              setTab('AGENT');
              setMode(m);
              setPrompt(p);
            }}
          />
        </ScrollView>
      );
    }

    if (tab === 'REPAIRS') {
      return (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        >
          <MobileRepairsTab
            approvals={ov?.approvals || []}
            busyKey={busyKey}
            onApprove={(id, risk, title) => void handleApprove(id, 'APPROVE', risk, title)}
            onCancel={(id) => void handleApprove(id, 'CANCEL')}
            onRollback={async (id) => {
              setBusyKey(id);
              try {
                await mobileAiOpsApi.rollbackApproval(id);
                void qc.invalidateQueries({ queryKey: ['aiOpsOverview'] });
              } catch (e) {
                Alert.alert('Rollback Failed', e instanceof Error ? e.message : 'Unable to roll back approval.');
              } finally {
                setBusyKey('');
              }
            }}
          />
        </ScrollView>
      );
    }

    if (tab === 'ACTIVITY') {
      return (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        >
          <MobileActivityTab activity={ov?.activity || []} />
        </ScrollView>
      );
    }

    // AGENT TAB — Superdesign Warm Alabaster + Blue Theme Workspace
    return (
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 92 : 0}
      >
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 18 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
        >
          {/* Intro Header & Active Provider Pill */}
          <View style={styles.heroWrap}>
            <Text style={styles.heroTitle}>How can I help?</Text>
            <Text style={styles.heroSub}>
              Ask about expenses, sheets, users, or system health.
            </Text>

            <Pressable onPress={() => setProviderSheetOpen(true)} style={styles.providerPill}>
              <AiProviderBrandSvg provider={activeProvider} size={15} />
              <Text style={styles.providerPillModel} numberOfLines={1}>
                {activeModelDisplay}
              </Text>
              <View style={styles.pillDivider} />
              <Text style={styles.providerPillTier}>
                {activeProviderCfg?.configured ? 'Admin Vault' : 'Setup'}
              </Text>
              <View style={styles.pillDivider} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={[styles.statusDot, { backgroundColor: isProviderOnline ? AI_GREEN : '#D97706' }]} />
                <Text style={[styles.providerPillStatus, { color: isProviderOnline ? AI_GREEN : '#B45309' }]}>
                  {isProviderOnline ? 'Online' : 'Key Needed'}
                </Text>
              </View>
            </Pressable>
          </View>

          {conversation.length === 0 && !runningId ? (
            <View style={styles.quickGrid}>
              {QUICK_PROMPTS.map((qp) => (
                <Pressable
                  key={qp.label}
                  onPress={() => setPrompt(qp.prompt)}
                  style={styles.quickBtn}
                >
                  <Text style={styles.quickBtnTxt}>{qp.label}</Text>
                  <Ionicons name="arrow-forward-circle-outline" size={18} color={AI_BLUE} />
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={{ gap: 18, marginTop: 8 }}>
              {conversation.map((turn) => {
                if (turn.role === 'user') {
                  return (
                    <View key={turn.id} style={styles.userBubble}>
                      <Text style={styles.userBubbleMode}>{turn.mode || 'DIAGNOSE'}</Text>
                      <Text style={styles.userBubbleText}>{turn.text}</Text>
                    </View>
                  );
                }
                if (turn.role === 'error') {
                  const errTechOpen = Boolean(expandedTechIds[turn.id]);
                  return (
                    <View key={turn.id} style={styles.errCard}>
                      <Text style={styles.errCardTxt}>The AI check could not finish cleanly. Tap retry or view details.</Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setExpandedTechIds((p) => ({ ...p, [turn.id]: !errTechOpen }))}
                        style={styles.techToggle}
                      >
                        <Text style={styles.techToggleTxt}>{errTechOpen ? 'Hide technical details ▲' : 'Technical details ▼'}</Text>
                      </Pressable>
                      {errTechOpen ? (
                        <View style={styles.techPanel}>
                          <Text style={styles.meta}>{turn.text}</Text>
                        </View>
                      ) : null}
                    </View>
                  );
                }
                const r = turn.result;
                if (!r) return null;
                const techOpen = Boolean(expandedTechIds[turn.id]);
                const hasDiagSummary = Boolean(r.whatHappened || r.why || r.result || r.nextStep);
                const isComplex = Boolean((r.steps || []).length > 0 || hasDiagSummary);

                return (
                  <View key={turn.id} style={styles.assistantTurn}>
                    <View
                      style={[
                        styles.assistantAvatar,
                        isComplex
                          ? { backgroundColor: AI_INK, borderColor: AI_INK }
                          : { backgroundColor: '#FFFFFF', borderColor: AI_BORDER },
                      ]}
                    >
                      <AiProviderBrandSvg provider={r.providerUsed as MobileAiProviderId} size={17} />
                    </View>

                    <View style={{ flex: 1, gap: 10 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.assistantLabel}>
                          SnapNPay AI • {r.providerUsed}
                        </Text>
                        <StatusBadge status={r.risk === 'LOW' || r.risk === 'LEVEL_1_READ' ? 'PASS' : r.risk} />
                      </View>

                      <Text style={styles.summaryBody}>
                        {friendlyMobileText(r.simpleExplanation || r.summary)}
                      </Text>

                      {(r.steps || []).length > 0 ? (
                        <View style={{ gap: 6, paddingVertical: 2 }}>
                          {(r.steps || []).slice(0, 6).map((s, idx) => {
                            const st = String(s.status || '').toUpperCase();
                            const isFail = st.includes('FAIL') || st.includes('ERR');
                            const isWait = st.includes('WARN') || st.includes('WAIT') || st.includes('PENDING');
                            return (
                              <View key={`${s.label}-${idx}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                                <Ionicons
                                  name={isFail ? 'close-circle' : isWait ? 'hourglass-outline' : 'checkmark-circle'}
                                  size={17}
                                  color={isFail ? '#DC2626' : isWait ? '#EAB308' : AI_GREEN}
                                  style={{ marginTop: 1 }}
                                />
                                <Text style={styles.stepCheckTxt}>{friendlyMobileText(s.label)}</Text>
                              </View>
                            );
                          })}
                        </View>
                      ) : null}

                      {hasDiagSummary ? (
                        <View style={styles.summaryBox}>
                          {r.whatHappened ? (
                            <View style={styles.summaryRow}>
                              <Text style={styles.summaryKey}>Problem</Text>
                              <Text style={styles.summaryVal}>{friendlyMobileText(r.whatHappened)}</Text>
                            </View>
                          ) : null}
                          {r.why ? (
                            <View style={styles.summaryRow}>
                              <Text style={styles.summaryKey}>Cause</Text>
                              <Text style={styles.summaryVal}>{friendlyMobileText(r.why)}</Text>
                            </View>
                          ) : null}
                          {r.result || r.nextStep ? (
                            <View style={styles.summaryRow}>
                              <Text style={styles.summaryKey}>{r.result ? 'Result' : 'Next Step'}</Text>
                              <Text style={styles.summaryVal}>{friendlyMobileText(r.result || r.nextStep)}</Text>
                            </View>
                          ) : null}
                        </View>
                      ) : null}

                      {r.previewTable && r.previewTable.rows.length > 0 ? (
                        <View style={styles.tableWrap}>
                          <Text style={styles.tableTitle}>{r.previewTable.title}</Text>
                          <ScrollView horizontal showsHorizontalScrollIndicator>
                            <View>
                              <View style={styles.tableHeadRow}>
                                {r.previewTable.columns.map((c) => (
                                  <Text key={c} style={styles.tableHeadCell}>{c}</Text>
                                ))}
                              </View>
                              {r.previewTable.rows.slice(0, 8).map((row, idx) => (
                                <View key={idx} style={styles.tableBodyRow}>
                                  {row.map((cell, ci) => (
                                    <Text key={ci} numberOfLines={1} style={styles.tableBodyCell}>
                                      {String(cell)}
                                    </Text>
                                  ))}
                                </View>
                              ))}
                            </View>
                          </ScrollView>
                        </View>
                      ) : null}

                      {r.links && r.links.length > 0 ? (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          {r.links.map((lnk, idx) => (
                            <Pressable
                              key={`${lnk.url}-${idx}`}
                              onPress={() => void Linking.openURL(lnk.url)}
                              style={styles.linkChip}
                            >
                              <Ionicons name="open-outline" size={14} color={AI_BLUE} />
                              <Text style={styles.linkChipTxt}>{lnk.label}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}

                      {r.nextStep || r.whatHappened ? (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          {r.nextStep ? (
                            <Pressable
                              onPress={() => void runQuery(`Prepare safe fix: ${r.nextStep}`, 'FIX')}
                              style={styles.fixPrimaryBtn}
                            >
                              <Ionicons name="build-outline" size={15} color="#FFFFFF" />
                              <Text style={styles.fixPrimaryBtnTxt}>Fix Safely</Text>
                            </Pressable>
                          ) : null}
                          <Pressable
                            onPress={() => void runQuery(`Diagnose deeper root cause: ${r.summary}`, 'DIAGNOSE')}
                            style={styles.miniBtn}
                          >
                            <Text style={styles.miniBtnTxt}>Diagnose</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => void runQuery(`Explain simply: ${r.summary}`, 'EXPLAIN')}
                            style={styles.miniBtn}
                          >
                            <Text style={styles.miniBtnTxt}>Explain</Text>
                          </Pressable>
                        </View>
                      ) : null}

                      {(r.proposedApprovals || []).map((apr) => (
                        <View key={apr.approvalId} style={styles.aprBox}>
                          <Text style={styles.aprTitle}>{apr.title}</Text>
                          <Text style={styles.detailLine}>
                            Before: {apr.oldValue} → After: {apr.newValue}
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                            <View style={{ flex: 1 }}>
                              <PrimaryButton label="Cancel" variant="secondary" onPress={() => void handleApprove(apr.approvalId, 'CANCEL')} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <PrimaryButton
                                label="Approve & Fix"
                                loading={busyKey === apr.approvalId}
                                onPress={() => void handleApprove(apr.approvalId, 'APPROVE', apr.risk, apr.title)}
                              />
                            </View>
                          </View>
                        </View>
                      ))}

                      <MobileToolCallsAccordion steps={r.steps || []} />

                      <Pressable
                        onPress={() => setExpandedTechIds((p) => ({ ...p, [turn.id]: !techOpen }))}
                        style={styles.techToggle}
                      >
                        <Text style={styles.techToggleTxt}>
                          {techOpen ? 'Hide technical details ▲' : 'Technical details ▼'}
                        </Text>
                      </Pressable>
                      {techOpen ? (
                        <View style={styles.techPanel}>
                          <Text style={styles.meta}>ID: {r.agentRequestId}</Text>
                          <Text style={styles.meta}>Model: {r.providerUsed} ({r.modelUsed})</Text>
                          {r.technicalExplanation ? (
                            <Text style={[styles.meta, { marginTop: 4 }]}>{r.technicalExplanation}</Text>
                          ) : null}
                          {r.readyPrompt?.promptText ? (
                            <Text style={[styles.meta, { marginTop: 4 }]}>Prompt: {r.readyPrompt.promptText}</Text>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  </View>
                );
              })}

              {runningId ? (
                <View style={styles.summaryBox}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <ActivityIndicator color={AI_BLUE} />
                      <View>
                        <Text style={[styles.cardTitleText, { color: AI_BLUE }]}>Analyzing request…</Text>
                        <Text style={styles.meta}>Checking backend, Sheets &amp; Drive</Text>
                      </View>
                    </View>
                    <Pressable onPress={() => void stopActiveRun()} style={styles.stopBtn}>
                      <Text style={styles.stopBtnTxt}>Stop</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>

        <View style={styles.composerOuter}>
          <View style={styles.composerCard}>
            <TextInput
              value={prompt}
              onChangeText={setPrompt}
              placeholder="Ask SnapNPay AI anything..."
              placeholderTextColor="#94A3B8"
              multiline
              style={styles.composerInput}
            />
            <View style={styles.composerBottomRow}>
              <View style={styles.composerLeftTools}>
                <Pressable
                  accessibilityLabel="Quick skills"
                  onPress={() => setSkillsSheetOpen(true)}
                  style={styles.composerIconBtn}
                >
                  <Ionicons name="add" size={20} color={AI_MUTED} />
                </Pressable>
                <Pressable onPress={() => setModeSheetOpen(true)} style={styles.metaChip}>
                  <Ionicons name="options-outline" size={14} color={AI_BLUE} />
                  <Text style={styles.metaChipTxt}>{mode}</Text>
                </Pressable>
                <Pressable onPress={() => setProviderSheetOpen(true)} style={styles.metaChip}>
                  <AiProviderBrandSvg provider={activeProvider} size={14} />
                  <Text style={styles.metaChipTxt}>
                    {activeProvider === 'CLAUDE' ? 'Claude' : activeProvider === 'GEMINI' ? 'Gemini' : activeProvider}
                  </Text>
                </Pressable>
              </View>

              <Pressable
                accessibilityLabel="Send message"
                disabled={!prompt.trim() || Boolean(runningId)}
                onPress={() => void runQuery()}
                style={[
                  styles.sendCircle,
                  Boolean(prompt.trim()) && !runningId && styles.sendCircleActive,
                ]}
              >
                <Ionicons name="arrow-up" size={20} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
          <Text style={styles.composerFootnote}>AI can make mistakes. Verify important fixes.</Text>
        </View>
      </KeyboardAvoidingView>
    );
  };

  const underlineTabs: Array<[PrimaryTab, string]> = [
    ['AGENT', 'Agent'],
    ['ERRORS', openErrorsCount > 0 ? `Errors (${openErrorsCount})` : 'Errors'],
    ['REPAIRS', pendingApprovalsCount > 0 ? `Repairs (${pendingApprovalsCount})` : 'Repairs'],
    ['PROVIDERS', 'Providers'],
    ['PERMISSIONS', 'Permissions'],
    ['USAGE', 'Usage'],
    ['ACTIVITY', 'Activity'],
    ['MEMORY', 'Memory'],
  ];

  return (
    <View style={[styles.root, { paddingBottom: insets.bottom }]}>
      <View style={styles.topHeaderWrap}>
        <View style={styles.topBrandRow}>
          <View style={styles.topBrandLeft}>
            <View style={styles.darkLogoBadge}>
              <GuardiansUmbrellaSvg size={20} />
            </View>
            <Text style={styles.topBrandTitle}>SnapNPay Admin</Text>
            <Text style={styles.topBrandSep}>|</Text>
            <Text style={styles.topBrandSub}>AI Operations</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Pressable
              accessibilityLabel={`View open errors (${openErrorsCount})`}
              onPress={() => setTab('ERRORS')}
              style={styles.headerActionBtn}
            >
              <Ionicons name="notifications-outline" size={20} color={AI_MUTED} />
              {openErrorsCount > 0 ? <View style={styles.bellDot} /> : null}
            </Pressable>
            <Pressable
              accessibilityLabel="More AI sections"
              onPress={() => setMoreSheetOpen(true)}
              style={styles.headerActionBtn}
            >
              <Ionicons name="grid-outline" size={18} color={AI_MUTED} />
            </Pressable>
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabScrollContent}>
          {underlineTabs.map(([id, label]) => {
            const active = tab === id;
            return (
              <Pressable
                key={id}
                onPress={() => {
                  setMoreView(null);
                  setTab(id);
                }}
                style={[styles.underlineTab, active && styles.underlineTabActive]}
              >
                <Text style={[styles.underlineTabTxt, active && styles.underlineTabTxtActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={{ flex: 1 }}>{renderContent()}</View>

      {/* Bottom Sheet: More AI Sections */}
      <Modal visible={moreSheetOpen} transparent animationType="slide" onRequestClose={() => setMoreSheetOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setMoreSheetOpen(false)}>
          <Pressable style={[styles.sheetCard, { paddingBottom: Math.max(20, insets.bottom + 12) }]} onPress={() => {}}>
            <Text style={styles.sheetTitle}>AI Operations Menu</Text>
            {(
              [
                ['PROVIDERS', 'Providers', 'Claude, Gemini & API vault', 'key-outline'],
                ['PERMISSIONS', 'Permissions', 'What AI can read or fix', 'lock-closed-outline'],
                ['USAGE', 'Usage', 'Daily spend & breakdown', 'bar-chart-outline'],
                ['MEMORY', 'SnapNPay Knowledge', 'Verified rules & runbooks', 'book-outline'],
                ['SYSTEM', 'System Check', 'Workspace readiness status', 'pulse-outline'],
              ] as Array<[MoreSubView, string, string, string]>
            ).map(([id, title, sub, icon]) => (
              <Pressable
                key={id}
                onPress={() => {
                  if (id === 'SYSTEM') {
                    setMoreView('SYSTEM');
                    setTab('MEMORY');
                  } else {
                    setMoreView(null);
                    setTab(id as PrimaryTab);
                  }
                  setMoreSheetOpen(false);
                }}
                style={styles.sheetRow}
              >
                <Ionicons name={icon} size={20} color={AI_BLUE} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>{title}</Text>
                  <Text style={styles.sheetRowSub}>{sub}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={T.muted} />
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Bottom Sheet: Mode Selector */}
      <Modal visible={modeSheetOpen} transparent animationType="slide" onRequestClose={() => setModeSheetOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setModeSheetOpen(false)}>
          <Pressable style={[styles.sheetCard, { paddingBottom: Math.max(20, insets.bottom + 12) }]} onPress={() => {}}>
            <Text style={styles.sheetTitle}>Choose Agent Mode</Text>
            {MODE_OPTIONS.map((m) => (
              <Pressable
                key={m.id}
                onPress={() => {
                  setMode(m.id);
                  setModeSheetOpen(false);
                }}
                style={styles.sheetRow}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>{m.label}</Text>
                  <Text style={styles.sheetRowSub}>{m.desc}</Text>
                </View>
                {mode === m.id ? <Ionicons name="checkmark-circle" size={20} color={AI_BLUE} /> : null}
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Bottom Sheet: Provider & Model Selector (shows Available AI clearly first) */}
      <Modal visible={providerSheetOpen} transparent animationType="slide" onRequestClose={() => setProviderSheetOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setProviderSheetOpen(false)}>
          <Pressable style={[styles.sheetCard, { paddingBottom: Math.max(20, insets.bottom + 12), maxHeight: '82%' }]} onPress={() => {}}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={[styles.sheetTitle, { marginBottom: 0 }]}>Available AI &amp; Models</Text>
              <Pressable
                onPress={() => {
                  setProviderSheetOpen(false);
                  setMoreView(null);
                  setTab('PROVIDERS');
                }}
                style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: AI_BLUE_SOFT, borderWidth: 1, borderColor: AI_BLUE_BORDER }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: AI_BLUE }}>Manage Keys</Text>
              </Pressable>
            </View>
            <ScrollView>
              {(['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as MobileAiProviderId[])
                .sort((a, b) => {
                  const aAvail = ov?.providers?.[a]?.configured && ov?.providers?.[a]?.enabled ? 1 : 0;
                  const bAvail = ov?.providers?.[b]?.configured && ov?.providers?.[b]?.enabled ? 1 : 0;
                  return bAvail - aAvail;
                })
                .map((pid) => {
                  const isAvail = Boolean(ov?.providers?.[pid]?.configured && ov?.providers?.[pid]?.enabled);
                  return (
                    <Pressable
                      key={pid}
                      onPress={() => {
                        setSelectedProvider(pid);
                        setSelectedModel('');
                      }}
                      style={styles.sheetRow}
                    >
                      <AiProviderBrandSvg provider={pid} size={22} />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={styles.sheetRowTitle}>{pid}</Text>
                          <View style={{ backgroundColor: isAvail ? '#DCFCE7' : '#F1F5F9', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }}>
                            <Text style={{ fontSize: 10.5, fontWeight: '800', color: isAvail ? '#166534' : '#64748B' }}>
                              {isAvail ? 'Available' : 'Needs Key'}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.sheetRowSub}>
                          {isAvail ? `Connected • ${ov?.providers?.[pid]?.model}` : 'Tap Manage Keys above to connect'}
                        </Text>
                      </View>
                      {activeProvider === pid ? <Ionicons name="checkmark-circle" size={20} color="#16A34A" /> : null}
                    </Pressable>
                  );
                })}
              {activeModels.length > 0 ? (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.meta}>Models for {activeProvider}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {activeModels.slice(0, 12).map((m) => (
                      <Pressable
                        key={m.id}
                        onPress={() => {
                          setSelectedModel(m.id);
                          setProviderSheetOpen(false);
                        }}
                        style={[styles.metaChip, selectedModel === m.id && { backgroundColor: T.primary, borderColor: T.primary }]}
                      >
                        <Text style={[styles.metaChipTxt, selectedModel === m.id && { color: '#fff' }]}>
                          {m.label || m.id}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Bottom Sheet: Quick Skills */}
      <Modal visible={skillsSheetOpen} transparent animationType="slide" onRequestClose={() => setSkillsSheetOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setSkillsSheetOpen(false)}>
          <Pressable style={[styles.sheetCard, { paddingBottom: Math.max(20, insets.bottom + 12) }]} onPress={() => {}}>
            <Text style={styles.sheetTitle}>Quick Admin Shortcuts</Text>
            {QUICK_PROMPTS.map((qp) => (
              <Pressable
                key={qp.label}
                onPress={() => {
                  setPrompt(qp.prompt);
                  setSkillsSheetOpen(false);
                }}
                style={styles.sheetRow}
              >
                <Ionicons name="flash-outline" size={18} color={T.primary} />
                <Text style={[styles.sheetRowTitle, { flex: 1 }]}>{qp.label}</Text>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: AI_BG },
  meta: { fontSize: 12.5, color: AI_MUTED },
  skeletonCard: { height: 150, borderRadius: 16, backgroundColor: '#E2E8F0' },
  topHeaderWrap: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: AI_BORDER,
  },
  topBrandRow: {
    minHeight: 56,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  topBrandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  darkLogoBadge: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: AI_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBrandTitle: { fontSize: 16, fontWeight: '700', color: AI_INK },
  topBrandSep: { fontSize: 14, color: AI_BORDER },
  topBrandSub: { fontSize: 13, fontWeight: '500', color: AI_MUTED },
  headerActionBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellDot: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: AI_BLUE,
  },
  tabScrollContent: {
    paddingHorizontal: 14,
    gap: 20,
    borderTopWidth: 1,
    borderTopColor: AI_STONE,
  },
  underlineTab: {
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 2,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  underlineTabActive: {
    borderBottomColor: AI_BLUE,
  },
  underlineTabTxt: { fontSize: 13.5, fontWeight: '500', color: AI_MUTED },
  underlineTabTxtActive: { fontWeight: '700', color: AI_BLUE },
  heroWrap: { alignItems: 'center', paddingTop: 14, paddingBottom: 14 },
  heroTitle: { fontSize: 23, fontWeight: '700', color: AI_INK },
  heroSub: { fontSize: 14, color: AI_MUTED, textAlign: 'center', marginTop: 6, paddingHorizontal: 10 },
  providerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: AI_BORDER,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 36,
    maxWidth: '100%',
  },
  providerPillModel: { fontSize: 12, fontWeight: '600', color: AI_INK, maxWidth: 140 },
  providerPillTier: { fontSize: 11, fontWeight: '500', color: AI_MUTED },
  providerPillStatus: { fontSize: 11, fontWeight: '600' },
  pillDivider: { width: 1, height: 12, backgroundColor: AI_BORDER },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  quickGrid: { width: '100%', gap: 8, marginTop: 4 },
  quickBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: AI_BORDER,
    backgroundColor: '#FFFFFF',
  },
  quickBtnTxt: { flex: 1, fontSize: 13.5, fontWeight: '600', color: AI_INK },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '88%',
    borderRadius: 18,
    borderTopRightRadius: 4,
    backgroundColor: AI_STONE,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: AI_BORDER,
  },
  userBubbleMode: { fontSize: 10, fontWeight: '700', color: AI_MUTED, marginBottom: 3 },
  userBubbleText: { fontSize: 14.5, color: AI_INK, fontWeight: '500', lineHeight: 20 },
  errCard: { borderRadius: 14, borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FEF2F2', padding: 12 },
  errCardTxt: { fontSize: 13, color: '#991B1B', fontWeight: '600' },
  assistantTurn: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  assistantAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  assistantLabel: { fontSize: 12.5, fontWeight: '700', color: AI_INK },
  summaryBody: { fontSize: 14.5, fontWeight: '400', color: AI_INK, lineHeight: 21 },
  stepCheckTxt: { flex: 1, fontSize: 14, fontWeight: '500', color: AI_MUTED, lineHeight: 20 },
  summaryBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: AI_BLUE_BORDER,
    backgroundColor: AI_BLUE_SOFT,
    padding: 14,
    gap: 10,
  },
  summaryRow: { gap: 2 },
  summaryKey: { fontSize: 12.5, fontWeight: '700', color: AI_BLUE },
  summaryVal: { fontSize: 14, color: AI_INK, lineHeight: 20 },
  detailLine: { fontSize: 13, color: AI_INK, marginTop: 4, lineHeight: 19 },
  tableWrap: { borderRadius: 14, borderWidth: 1, borderColor: AI_BORDER, backgroundColor: '#fff', padding: 10 },
  tableTitle: { fontSize: 12.5, fontWeight: '800', color: AI_INK, marginBottom: 6 },
  tableHeadRow: { flexDirection: 'row', borderBottomWidth: 1, borderColor: AI_BORDER, paddingBottom: 4 },
  tableHeadCell: { width: 96, fontSize: 11.5, fontWeight: '800', color: AI_MUTED },
  tableBodyRow: { flexDirection: 'row', paddingVertical: 4, borderBottomWidth: 0.5, borderColor: AI_BORDER },
  tableBodyCell: { width: 96, fontSize: 11.5, color: AI_INK },
  linkChip: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: AI_BORDER, backgroundColor: '#FFFFFF' },
  linkChipTxt: { fontSize: 12.5, fontWeight: '700', color: AI_BLUE },
  fixPrimaryBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    backgroundColor: AI_BLUE,
  },
  fixPrimaryBtnTxt: { fontSize: 13.5, fontWeight: '600', color: '#FFFFFF' },
  miniBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  miniBtnTxt: { fontSize: 13.5, fontWeight: '600', color: '#334155' },
  aprBox: { borderRadius: 14, borderWidth: 1, borderColor: '#FDE68A', backgroundColor: '#FFFBEB', padding: 12 },
  aprTitle: { fontSize: 14, fontWeight: '800', color: '#92400E' },
  techToggle: { minHeight: 40, justifyContent: 'center' },
  techToggleTxt: { fontSize: 12, fontWeight: '600', color: AI_MUTED },
  techPanel: { borderRadius: 12, borderWidth: 1, borderColor: AI_BORDER, backgroundColor: '#FFFFFF', padding: 10, gap: 2 },
  cardTitleText: { fontSize: 14, fontWeight: '800', color: AI_INK },
  stopBtn: { minHeight: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: T.danger, justifyContent: 'center' },
  stopBtnTxt: { color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 },
  composerOuter: {
    backgroundColor: AI_BG,
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 10,
    gap: 6,
  },
  composerCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: AI_BORDER,
    backgroundColor: 'rgba(255,255,255,0.94)',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 3,
    gap: 8,
  },
  composerInput: {
    minHeight: 44,
    maxHeight: 112,
    paddingHorizontal: 4,
    paddingVertical: 4,
    fontSize: 15,
    color: AI_INK,
  },
  composerBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  composerLeftTools: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
    flex: 1,
  },
  composerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendCircleActive: { backgroundColor: AI_BLUE },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AI_BORDER,
    backgroundColor: '#FFFFFF',
  },
  metaChipTxt: { fontSize: 12, fontWeight: '600', color: AI_INK },
  composerFootnote: {
    fontSize: 11,
    color: '#94A3B8',
    textAlign: 'center',
  },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheetCard: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 4 },
  sheetTitle: { fontSize: 16, fontWeight: '800', color: AI_INK, marginBottom: 8 },
  sheetRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sheetRowTitle: { fontSize: 14.5, fontWeight: '700', color: AI_INK },
  sheetRowSub: { fontSize: 12, color: AI_MUTED, marginTop: 1 },
});
