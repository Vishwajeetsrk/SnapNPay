import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { API_BASE_URL } from '../src/api/client';
import { Card, PrimaryButton } from '../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../src/constants/theme';
import {
  getAppEnvironmentMode,
  getDeviceRuntimeKind,
  getMetroEndpointInfo,
  isDevDiagnosticsAllowed,
  runDevConnectivityDiagnostics,
  type DiagnosticCheckResult,
} from '../src/config/environment';

function CheckRow({ label, passed }: { label: string; passed: boolean | null }) {
  const badge = passed === null ? 'N/A' : passed ? 'PASS' : 'FAIL';
  const color = passed === null ? T.muted : passed ? T.success : T.danger;
  return (
    <View style={styles.checkRow}>
      <Text style={[styles.badge, { color, borderColor: color }]}>{badge}</Text>
      <Text style={styles.checkLabel}>{label}</Text>
    </View>
  );
}

export default function DevNetworkDiagnosticsScreen() {
  const allowed = isDevDiagnosticsAllowed();
  const envMode = useMemo(() => getAppEnvironmentMode(), []);
  const deviceKind = useMemo(() => getDeviceRuntimeKind(), []);
  const metro = useMemo(() => getMetroEndpointInfo(envMode), [envMode]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DiagnosticCheckResult | null>(null);

  async function runChecks() {
    setRunning(true);
    try {
      const next = await runDevConnectivityDiagnostics(API_BASE_URL);
      setResult(next);
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => {
    if (allowed) {
      void runChecks();
    }
  }, [allowed]);

  if (!allowed) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Card title="DEV Network Diagnostics">
        <Text style={styles.note}>
          Visible in DEV builds only. Secrets, JWTs, OAuth client secrets, and bridge secrets are never displayed.
        </Text>
        <Text style={styles.row}>Environment: {envMode}</Text>
        <Text style={styles.row}>Device: {deviceKind}</Text>
        <Text style={styles.row}>Metro URL: {metro.metroUrl || 'Not attached'}</Text>
        <Text style={styles.row}>API URL: {API_BASE_URL}</Text>
        <Text style={styles.row}>Network Mode: {metro.networkMode}</Text>
      </Card>

      <Card title="Connectivity Checks">
        <CheckRow label="Device can resolve Metro" passed={result?.metroResolved ?? null} />
        <CheckRow label="Device can reach Metro" passed={result?.metroReachable ?? null} />
        <CheckRow label="Device can reach backend" passed={result?.backendReachable ?? null} />
        <CheckRow label="Backend health endpoint works" passed={result?.backendHealthOk ?? null} />
        {result?.metroDetail ? <Text style={styles.detail}>Metro: {result.metroDetail}</Text> : null}
        {result?.backendDetail ? <Text style={styles.detail}>Backend: {result.backendDetail}</Text> : null}
        <View style={{ marginTop: 12 }}>
          <PrimaryButton
            label="Re-run Connectivity Checks"
            iconName="pulse-outline"
            onPress={runChecks}
            loading={running}
          />
        </View>
      </Card>

      <Card title="Android & Tunnel Reference">
        <Text style={styles.codeLine}>LAN Metro: npx expo start</Text>
        <Text style={styles.codeLine}>Tunnel fallback: npx expo start --tunnel</Text>
        <Text style={styles.codeLine}>Android Emulator API host: http://10.0.2.2:4000</Text>
        <Text style={styles.codeLine}>USB ADB reverse: adb reverse tcp:8081 tcp:8081 && adb reverse tcp:4000 tcp:4000</Text>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.warmSurface },
  content: { padding: 16, gap: 4 },
  note: { fontSize: 12, color: T.warning, fontWeight: '600', marginBottom: 10 },
  row: { fontSize: 13.5, color: T.text, marginBottom: 6, fontWeight: '500' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  badge: {
    fontSize: 11,
    fontWeight: '800',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    minWidth: 46,
    textAlign: 'center',
  },
  checkLabel: { flex: 1, fontSize: 13.5, color: T.text, fontWeight: '600' },
  detail: { fontSize: 12.5, color: T.muted, marginTop: 6, lineHeight: 18 },
  codeLine: {
    fontSize: 12,
    color: T.deepGreen,
    backgroundColor: '#F3F7F3',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    marginBottom: 6,
    fontWeight: '600',
  },
});
