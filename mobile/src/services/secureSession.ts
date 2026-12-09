import * as Keychain from 'react-native-keychain';

const SERVICE_NAME = 'org.godreams.snapnpay.session';

export async function saveSessionToken(token: string): Promise<void> {
  if (!token) {
    await clearSessionToken();
    return;
  }
  await Keychain.setGenericPassword('snapnpay_session', token, {
    service: SERVICE_NAME,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function getSessionToken(): Promise<string | null> {
  try {
    const creds = await Keychain.getGenericPassword({ service: SERVICE_NAME });
    if (creds && creds.password) {
      return creds.password;
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearSessionToken(): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service: SERVICE_NAME });
  } catch {
    // Ignore when already cleared
  }
}
