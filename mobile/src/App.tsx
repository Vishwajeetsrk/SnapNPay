import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnapNPayLogo } from './components/BrandMark';
import { PrimaryButton } from './components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from './constants/theme';
import { RootNavigator } from './navigation/RootNavigator';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 120_000,
      gcTime: 15 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

interface BoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={errStyles.root}>
          <SnapNPayLogo size={64} />
          <Text style={errStyles.title}>Temporary Display Issue</Text>
          <Text style={errStyles.body}>
            SnapNPay encountered an unexpected display interruption. Tap reload to continue.
          </Text>
          <View style={{ width: '100%', maxWidth: 260, marginTop: 16 }}>
            <PrimaryButton label="Reload App" iconName="refresh-outline" onPress={() => this.setState({ hasError: false })} />
          </View>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AppErrorBoundary>
          <RootNavigator />
        </AppErrorBoundary>
      </QueryClientProvider>
    </SafeAreaProvider>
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
