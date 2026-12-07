import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnapNPayLogo } from '../src/components/BrandMark';
import { PrimaryButton } from '../src/components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../src/constants/theme';
import { isDevDiagnosticsAllowed } from '../src/config/environment';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 120_000,
      gcTime: 10 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const showDetail = isDevDiagnosticsAllowed();
  return (
    <View style={errStyles.root}>
      <SnapNPayLogo size={64} />
      <Text style={errStyles.title}>Something went wrong</Text>
      <Text style={errStyles.body}>
        {showDetail
          ? error.message || 'Unexpected screen error in SnapNPay.'
          : 'SnapNPay encountered a temporary display issue. Please reload this screen.'}
      </Text>
      <View style={{ width: '100%', maxWidth: 260, marginTop: 16 }}>
        <PrimaryButton label="Reload Screen" iconName="refresh-outline" onPress={retry} />
      </View>
    </View>
  );
}

const errStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: T.warmSurface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: { fontSize: 20, fontWeight: '800', color: T.deepGreen, marginTop: 14 },
  body: { fontSize: 14, color: T.muted, textAlign: 'center', marginTop: 8, lineHeight: 20 },
});

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: T.warmSurface },
          headerTintColor: T.deepGreen,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: T.warmSurface },
        }}
      >
        <Stack.Screen name="(auth)/splash" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/onboarding" options={{ title: 'Welcome', headerShown: false }} />
        <Stack.Screen name="(auth)/login" options={{ title: 'SnapNPay Sign In', headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="records/[id]" options={{ title: 'Expense Details' }} />
        <Stack.Screen name="notifications/index" options={{ title: 'Notifications' }} />
        <Stack.Screen name="settings/index" options={{ title: 'Profile & Settings' }} />
        <Stack.Screen name="admin/users" options={{ title: 'Admin: Users & Mappings' }} />
        <Stack.Screen name="admin/dropdowns" options={{ title: 'Admin: Dropdown Options' }} />
        <Stack.Screen name="dev-diagnostics" options={{ title: 'DEV Network Diagnostics' }} />
      </Stack>
    </QueryClientProvider>
  );
}
