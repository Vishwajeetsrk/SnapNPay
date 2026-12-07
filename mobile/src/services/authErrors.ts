export interface StructuredAuthError {
  errorCode: string;
  title: string;
  whatHappened: string;
  why: string;
  whatYouCanDo: string;
  canRetry: boolean;
  requestId?: string;
}

export class NativeOAuthError extends Error {
  readonly code: 'SNP-OAUTH-001' | 'SNP-OAUTH-002' | 'SNP-OAUTH-003';
  readonly detail?: string;

  constructor(
    code: 'SNP-OAUTH-001' | 'SNP-OAUTH-002' | 'SNP-OAUTH-003',
    message: string,
    detail?: string
  ) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

export function maskClientId(clientId: string): string {
  const clean = clientId.trim();
  if (!clean || clean.startsWith('your-')) return 'unset';
  return `...${clean.slice(-18)}`;
}

export function isUsableClientId(clientId: string): boolean {
  const clean = clientId.trim();
  return Boolean(clean) && !clean.startsWith('your-') && clean.includes('.apps.googleusercontent.com');
}

interface ApiErrorLike {
  status: number;
  errorCode: string;
  message: string;
  requestId?: string;
}

function isApiErrorLike(err: unknown): err is ApiErrorLike {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'errorCode' in err &&
      'status' in err &&
      typeof (err as { errorCode: unknown }).errorCode === 'string' &&
      typeof (err as { status: unknown }).status === 'number'
  );
}

export function mapAuthErrorToStructured(err: unknown, apiBaseUrl: string): StructuredAuthError {
  if (err instanceof NativeOAuthError) {
    if (err.code === 'SNP-OAUTH-003') {
      return {
        errorCode: 'SNP-OAUTH-003',
        title: 'Sign-In Cancelled',
        whatHappened: 'Google authentication was cancelled.',
        why: 'You closed or cancelled the Google account selector before completing sign-in.',
        whatYouCanDo: 'Tap Continue with Google again and select your authorized account.',
        canRetry: true,
      };
    }
    if (err.code === 'SNP-OAUTH-002') {
      return {
        errorCode: 'SNP-OAUTH-002',
        title: 'Google OAuth App Config Mismatch',
        whatHappened: "Google sign-in couldn't start or verify this app build.",
        why: err.message,
        whatYouCanDo:
          'Verify this is an EAS Development/Preview build for org.godreams.snapnpay and that its keystore SHA-1 is registered in Google Cloud Console.',
        canRetry: true,
      };
    }
    return {
      errorCode: 'SNP-OAUTH-001',
      title: 'Google Sign-In Unavailable',
      whatHappened: "Google sign-in couldn't start.",
      why: err.message || 'The Google OAuth configuration is incomplete.',
      whatYouCanDo: 'Contact the SnapNPay administrator or retry after OAuth settings are verified.',
      canRetry: true,
    };
  }

  if (isApiErrorLike(err)) {
    if (err.errorCode === 'SNP-NET-001' || err.errorCode === 'SNP-DEV-NET-001') {
      const isDevMode = err.errorCode === 'SNP-DEV-NET-001';
      return {
        errorCode: err.errorCode,
        title: isDevMode ? 'Development Server Unavailable' : 'Server Unreachable',
        whatHappened: isDevMode
          ? 'SnapNPay cannot reach the local development server.'
          : 'SnapNPay is temporarily unavailable.',
        why: isDevMode
          ? `Could not connect to ${apiBaseUrl}. Verify Metro (8081) and Backend (4000) are running.`
          : 'Please check your internet connection and try again.',
        whatYouCanDo: isDevMode
          ? 'Use same Wi-Fi LAN, open TCP 8081/4000 on Private firewall, or run npx expo start --tunnel.'
          : 'Check your internet connection and try again.',
        canRetry: true,
        requestId: err.requestId,
      };
    }
    if (err.errorCode === 'SNP-NET-002' || err.errorCode === 'SNP-NET-TIMEOUT') {
      return {
        errorCode: 'SNP-NET-002',
        title: 'Connection Timed Out',
        whatHappened: 'Authentication server timed out.',
        why: `The server at ${apiBaseUrl} did not respond within 15 seconds.`,
        whatYouCanDo: 'Check your connection stability and retry.',
        canRetry: true,
        requestId: err.requestId,
      };
    }
    if (err.errorCode === 'SNP-AUTH-001') {
      return {
        errorCode: 'SNP-AUTH-001',
        title: 'Authentication Token Missing',
        whatHappened: 'Missing or invalid Authorization header or Google sign-in token.',
        why: err.message,
        whatYouCanDo: 'Sign in again with Google.',
        canRetry: true,
        requestId: err.requestId,
      };
    }
    if (err.errorCode === 'SNP-AUTH-002' || err.errorCode.startsWith('SNP-AUTH-G')) {
      return {
        errorCode: 'SNP-AUTH-002',
        title: 'Google Token Verification Failed',
        whatHappened: 'Google ID token verification failed.',
        why: err.message,
        whatYouCanDo: 'Retry signing in with Google or verify Google Client ID settings on backend.',
        canRetry: true,
        requestId: err.requestId,
      };
    }
    if (err.errorCode === 'SNP-AUTH-005') {
      return {
        errorCode: 'SNP-AUTH-005',
        title: 'Email Domain or Access Not Allowed',
        whatHappened: 'Your email domain or role is not allowed for this operation.',
        why: err.message,
        whatYouCanDo: 'Switch to your authorized organization Google account or contact Admin.',
        canRetry: true,
        requestId: err.requestId,
      };
    }
    if (err.errorCode === 'SNP-AUTH-003') {
      const isDomain =
        err.message.toLowerCase().includes('work email') ||
        err.message.toLowerCase().includes('domain');
      return {
        errorCode: isDomain ? 'SNP-AUTH-005' : 'SNP-AUTH-003',
        title: isDomain ? 'Email Domain Not Allowed' : 'Unauthorized Account',
        whatHappened: isDomain
          ? 'Email domain is not allowed for SnapNPay.'
          : 'This user account is not authorized to access SnapNPay.',
        why: err.message,
        whatYouCanDo: 'Sign in with an approved organization account or ask Admin to authorize your email.',
        canRetry: true,
        requestId: err.requestId,
      };
    }
    if (err.errorCode === 'SNP-AUTH-004') {
      return {
        errorCode: 'SNP-AUTH-004',
        title: 'Account Inactive or Missing',
        whatHappened: 'User account is inactive or not registered in SnapNPay.',
        why: err.message,
        whatYouCanDo: 'Ask your SnapNPay Finance Admin to activate your user record.',
        canRetry: false,
        requestId: err.requestId,
      };
    }
    return {
      errorCode: err.errorCode || 'SNP-API-ERR',
      title: 'Sign-In Failed',
      whatHappened: 'The SnapNPay server rejected the sign-in request.',
      why: err.message,
      whatYouCanDo: 'Retry in a moment or share the error code below with your Admin.',
      canRetry: true,
      requestId: err.requestId,
    };
  }

  const msg = err instanceof Error ? err.message : String(err);
  return {
    errorCode: 'SNP-OAUTH-001',
    title: 'Google Authentication Failed',
    whatHappened: 'Google authentication did not complete.',
    why: msg || 'Unexpected sign-in failure.',
    whatYouCanDo: 'Try again or contact your SnapNPay administrator.',
    canRetry: true,
  };
}
