import messaging from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';

export async function registerForFcmPushNotificationsAsync(): Promise<string | null> {
  try {
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      if (granted !== PermissionsAndroid.RESULTS.GRANTED) return null;
    } else if (Platform.OS === 'ios') {
      const authStatus = await messaging().requestPermission();
      const enabled =
        authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
        authStatus === messaging.AuthorizationStatus.PROVISIONAL;
      if (!enabled) return null;
    }

    const token = await messaging().getToken();
    return token || null;
  } catch {
    return null;
  }
}

export function subscribeRealtimeFcmEvents(callbacks: {
  onConfigUpdated: () => void;
  onReimbursementUpdated: (reimbursementId?: string) => void;
  onTokenRefresh?: (token: string) => void;
}): () => void {
  let unsubMessage = () => {};
  let unsubRefresh = () => {};

  try {
    unsubMessage = messaging().onMessage((remoteMessage) => {
      const type = String(remoteMessage.data?.type || '');
      if (type === 'CONFIG_UPDATED') {
        callbacks.onConfigUpdated();
      } else if (type === 'REIMBURSEMENT_UPDATED') {
        callbacks.onReimbursementUpdated(
          remoteMessage.data?.reimbursementId ? String(remoteMessage.data.reimbursementId) : undefined
        );
      }
    });

    unsubRefresh = messaging().onTokenRefresh((newToken) => {
      if (newToken && callbacks.onTokenRefresh) {
        callbacks.onTokenRefresh(newToken);
      }
    });
  } catch {
    // Firebase messaging unavailable (e.g. unit tests)
  }

  return () => {
    unsubMessage();
    unsubRefresh();
  };
}
