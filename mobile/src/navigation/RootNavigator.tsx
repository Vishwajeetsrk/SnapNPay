import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '../api/client';
import { GuardiansUmbrellaSvg, SnapNPayLogo } from '../components/BrandMark';
import { DEFAULT_MOBILE_THEME as T } from '../constants/theme';
import {
  AdminAuditScreen,
  AdminDashboardScreen,
  AdminEmailsScreen,
  AdminEntriesScreen,
  AdminHealthScreen,
  AdminListsScreen,
  AdminOrganizationScreen,
  AdminUsersScreen,
} from '../screens/admin/AdminScreens';
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { VerifyEmailScreen } from '../screens/auth/VerifyEmailScreen';
import { HomeScreen } from '../screens/employee/HomeScreen';
import { NewExpenseScreen } from '../screens/employee/NewExpenseScreen';
import { NotificationsScreen } from '../screens/employee/NotificationsScreen';
import { ProfileScreen } from '../screens/employee/ProfileScreen';
import { SubmissionDetailScreen } from '../screens/employee/SubmissionDetailScreen';
import { SubmissionsScreen } from '../screens/employee/SubmissionsScreen';
import { flushOfflineQueue, readLocalFileSafe } from '../screens/employee/syncHelpers';
import { getFreshFirebaseIdToken, signOutFirebaseAndGoogle, subscribeFirebaseAuthChanges } from '../services/firebaseAuth';
import { registerForFcmPushNotificationsAsync, subscribeRealtimeFcmEvents } from '../services/notifications';
import { cacheBootstrapConfig, loadCachedBootstrapConfig, startAutoSyncMonitor } from '../services/offlineQueue';
import { clearSessionToken, getSessionToken, saveSessionToken } from '../services/secureSession';
import type { MobileBranding, MobileDropdownOption, MobileUser } from '../types/models';
import type { AuthStackParamList, EmployeeTabParamList, MainStackParamList } from './types';

const AuthStackNav = createNativeStackNavigator<AuthStackParamList>();
const MainStackNav = createNativeStackNavigator<MainStackParamList>();
const TabNav = createBottomTabNavigator<EmployeeTabParamList>();

function BrandHeaderTitle({ title }: { title: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: 8,
          backgroundColor: '#FFFFFF',
          borderWidth: 1,
          borderColor: T.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <GuardiansUmbrellaSvg size={20} />
      </View>
      <Text style={{ fontSize: 17, fontWeight: '800', color: T.deepGreen }}>{title}</Text>
    </View>
  );
}

function EmployeeTabs({
  isAdminOrFinance,
  onSignedOut,
}: {
  isAdminOrFinance: boolean;
  onSignedOut: () => Promise<void>;
}) {
  return (
    <TabNav.Navigator
      screenOptions={{
        tabBarActiveTintColor: T.primary,
        tabBarInactiveTintColor: T.muted,
        tabBarStyle: { backgroundColor: '#fff', borderTopColor: T.border, height: 60, paddingBottom: 6 },
        headerStyle: { backgroundColor: T.warmSurface },
        headerTintColor: T.deepGreen,
        headerTitleStyle: { fontWeight: '700' },
      }}
    >
      <TabNav.Screen
        name="Home"
        component={HomeScreen}
        options={{
          title: 'Home',
          headerTitle: () => <BrandHeaderTitle title="SnapNPay" />,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={size} color={color} />
          ),
        }}
      />
      <TabNav.Screen
        name="NewExpense"
        component={NewExpenseScreen}
        options={{
          title: 'New Expense',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'add-circle' : 'add-circle-outline'} size={size} color={color} />
          ),
        }}
      />
      <TabNav.Screen
        name="Submissions"
        component={SubmissionsScreen}
        options={{
          title: 'Submissions',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'receipt' : 'receipt-outline'} size={size} color={color} />
          ),
        }}
      />
      <TabNav.Screen
        name="Notifications"
        component={NotificationsScreen}
        options={{
          title: 'Alerts',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'notifications' : 'notifications-outline'} size={size} color={color} />
          ),
        }}
      />
      {isAdminOrFinance ? (
        <TabNav.Screen
          name="AdminHub"
          component={AdminDashboardScreen}
          options={{
            title: 'Admin',
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons name={focused ? 'shield-checkmark' : 'shield-checkmark-outline'} size={size} color={color} />
            ),
          }}
        />
      ) : null}
      <TabNav.Screen
        name="Profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} size={size} color={color} />
          ),
        }}
      >
        {() => <ProfileScreen onSignedOut={onSignedOut} />}
      </TabNav.Screen>
    </TabNav.Navigator>
  );
}

export function RootNavigator() {
  const qc = useQueryClient();
  const [booting, setBooting] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);

  const bootQuery = useQuery({
    queryKey: ['bootstrap'],
    queryFn: async () => {
      const fresh = await mobileApi.getBootstrap();
      await cacheBootstrapConfig(fresh, fresh.branding.configVersion || '');
      return fresh;
    },
    enabled: authenticated,
  });

  const handleSignOut = useCallback(async () => {
    await signOutFirebaseAndGoogle();
    await clearSessionToken();
    qc.clear();
    setAuthenticated(false);
  }, [qc]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [token, cached] = await Promise.all([
        getSessionToken(),
        loadCachedBootstrapConfig<{ user: MobileUser; branding: MobileBranding; lists: MobileDropdownOption[] }>(),
      ]);
      if (cached?.value) {
        qc.setQueryData(['bootstrap'], cached.value);
      }
      if (mounted) {
        setAuthenticated(Boolean(token));
        setBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [qc]);

  // Keep Firebase ID token synced & refresh server-driven config version on foreground
  useEffect(() => {
    if (!authenticated) return;

    const unsubToken = subscribeFirebaseAuthChanges(async (fbUser) => {
      if (fbUser) {
        const freshIdTok = await getFreshFirebaseIdToken(false).catch(() => null);
        if (freshIdTok) {
          // Ensure stored Keychain JWT stays fresh if user relies on direct Firebase tokens
          const existing = await getSessionToken();
          if (!existing) await saveSessionToken(freshIdTok);
        }
      }
    });

    void registerForFcmPushNotificationsAsync().then((fcmToken) => {
      if (fcmToken) {
        void mobileApi.registerPushToken({ fcmToken }).catch(() => {});
      }
    });

    const unsubFcm = subscribeRealtimeFcmEvents({
      onConfigUpdated: () => {
        qc.invalidateQueries({ queryKey: ['bootstrap'] });
        qc.invalidateQueries({ queryKey: ['adminLists'] });
      },
      onReimbursementUpdated: (rid) => {
        if (rid) qc.invalidateQueries({ queryKey: ['record', rid] });
        qc.invalidateQueries({ queryKey: ['records'] });
        qc.invalidateQueries({ queryKey: ['dashboard'] });
      },
      onTokenRefresh: (fcmToken) => {
        void mobileApi.registerPushToken({ fcmToken }).catch(() => {});
      },
    });

    const unsubNet = startAutoSyncMonitor(async () => {
      const res = await flushOfflineQueue(
        async (att) => {
          const base64 = att.base64Content || (await readLocalFileSafe(att.localUri));
          const up = await mobileApi.uploadDocument({
            filename: att.filename,
            mimeType: att.mimeType,
            base64Content: base64,
            kind: att.kind,
          });
          return { driveFileId: up.document.driveFileId, driveUrl: up.document.driveUrl };
        },
        (payload) => mobileApi.createRecord(payload)
      );
      if (res.synced > 0) {
        qc.invalidateQueries({ queryKey: ['records'] });
        qc.invalidateQueries({ queryKey: ['dashboard'] });
      }
    });

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void (async () => {
          try {
            const ver = await mobileApi.getConfigVersion();
            const cached = await loadCachedBootstrapConfig<{ branding: MobileBranding }>();
            if (ver.version && cached?.version !== ver.version) {
              qc.invalidateQueries({ queryKey: ['bootstrap'] });
              qc.invalidateQueries({ queryKey: ['adminLists'] });
            }
          } catch {
            // Offline or unreachable — retain cached SQLite config silently
          }
        })();
      }
    });

    return () => {
      unsubToken();
      unsubFcm();
      unsubNet();
      appStateSub.remove();
    };
  }, [authenticated, qc]);

  if (booting) {
    return (
      <View style={{ flex: 1, backgroundColor: T.warmSurface, alignItems: 'center', justifyContent: 'center' }}>
        <SnapNPayLogo size={76} />
        <Text style={{ fontSize: 26, fontWeight: '800', color: T.deepGreen, marginTop: 14 }}>SnapNPay</Text>
        <ActivityIndicator size="large" color={T.primary} style={{ marginTop: 20 }} />
      </View>
    );
  }

  const role = bootQuery.data?.user.role;
  const isAdminOrFinance = role === 'ADMIN' || role === 'FINANCE' || role === 'MANAGER';

  return (
    <NavigationContainer>
      {!authenticated ? (
        <AuthStackNav.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: T.warmSurface },
            headerTintColor: T.deepGreen,
            headerTitleStyle: { fontWeight: '700' },
            contentStyle: { backgroundColor: T.warmSurface },
          }}
        >
          <AuthStackNav.Screen name="Login" options={{ headerShown: false }}>
            {(props) => <LoginScreen {...props} onAuthenticated={() => setAuthenticated(true)} />}
          </AuthStackNav.Screen>
          <AuthStackNav.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={{ title: 'Reset Password' }} />
          <AuthStackNav.Screen name="VerifyEmail" options={{ title: 'Verify Email' }}>
            {(props) => <VerifyEmailScreen {...props} onAuthenticated={() => setAuthenticated(true)} />}
          </AuthStackNav.Screen>
        </AuthStackNav.Navigator>
      ) : (
        <MainStackNav.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: T.warmSurface },
            headerTintColor: T.deepGreen,
            headerTitleStyle: { fontWeight: '700' },
            contentStyle: { backgroundColor: T.warmSurface },
          }}
        >
          <MainStackNav.Screen name="EmployeeTabs" options={{ headerShown: false }}>
            {() => <EmployeeTabs isAdminOrFinance={isAdminOrFinance} onSignedOut={handleSignOut} />}
          </MainStackNav.Screen>
          <MainStackNav.Screen name="SubmissionDetail" component={SubmissionDetailScreen} options={{ title: 'Expense Details' }} />
          {isAdminOrFinance ? (
            <>
              <MainStackNav.Screen name="AdminDashboard" component={AdminDashboardScreen} options={{ title: 'Admin Console' }} />
              <MainStackNav.Screen name="AdminUsers" component={AdminUsersScreen} options={{ title: 'Manage Users' }} />
              <MainStackNav.Screen name="AdminLists" component={AdminListsScreen} options={{ title: 'Manage Lists' }} />
              <MainStackNav.Screen name="AdminOrganization" component={AdminOrganizationScreen} options={{ title: 'Organization Rules' }} />
              <MainStackNav.Screen name="AdminEmails" component={AdminEmailsScreen} options={{ title: 'Email Templates' }} />
              <MainStackNav.Screen name="AdminEntries" component={AdminEntriesScreen} options={{ title: 'All Entries' }} />
              <MainStackNav.Screen name="AdminAudit" component={AdminAuditScreen} options={{ title: 'Audit Trail' }} />
              <MainStackNav.Screen name="AdminHealth" component={AdminHealthScreen} options={{ title: 'System Health' }} />
            </>
          ) : null}
        </MainStackNav.Navigator>
      )}
    </NavigationContainer>
  );
}
