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
        why: 'The account chooser was closed before sign-in finished.',
        whatYouCanDo: 'Tap Continue with Google again and choose your organization account.',
        canRetry: true,
      };
    }
    if (err.code === 'SNP-OAUTH-002') {
      return {
        errorCode: 'SNP-OAUTH-002',
        title: 'Google OAuth Configuration Error',
        whatHappened: "Google sign-in couldn't verify this app build.",
        why: err.message,
        whatYouCanDo: 'Use Email & Password sign-in or ask your administrator to verify Google Play Services & OAuth SHA-1.',
        canRetry: true,
      };
    }
    return {
      errorCode: 'SNP-OAUTH-001',
      title: 'Google Sign-In Unavailable',
      whatHappened: "Google sign-in couldn't start.",
      why: err.message || 'Google OAuth configuration is incomplete.',
      whatYouCanDo: 'Sign in with Email & Password or contact your SnapNPay administrator.',
      canRetry: true,
    };
  }

  const fbCode = (err as { code?: string })?.code || '';
  if (fbCode.startsWith('auth/')) {
    if (fbCode === 'auth/invalid-credential' || fbCode === 'auth/wrong-password' || fbCode === 'auth/user-not-found') {
      return {
        errorCode: 'SNP-AUTH-FB',
        title: 'Incorrect Email or Password',
        whatHappened: 'The email or password did not match an active SnapNPay Firebase account.',
        why: 'Please check your spelling or reset your password.',
        whatYouCanDo: 'Verify your credentials, tap Forgot Password, or use Continue with Google.',
        canRetry: true,
      };
    }
    if (fbCode === 'auth/too-many-requests') {
      return {
        errorCode: 'SNP-RATE-AUTH',
        title: 'Too Many Attempts',
        whatHappened: 'Temporarily locked after repeated sign-in failures.',
        why: 'Firebase rate protection triggered to keep your account safe.',
        whatYouCanDo: 'Wait a few minutes or reset your password.',
        canRetry: false,
      };
    }
    if (fbCode === 'auth/network-request-failed') {
      return {
        errorCode: 'SNP-NET-001',
        title: 'No Internet Connection',
        whatHappened: 'SnapNPay could not reach the authentication service.',
        why: 'Please check Wi-Fi or mobile data connectivity.',
        whatYouCanDo: 'Reconnect to the internet and try again.',
        canRetry: true,
      };
    }
  }

  if (isApiErrorLike(err)) {
    if (err.errorCode === 'SNP-NET-001' || err.errorCode === 'SNP-DEV-NET-001') {
      const isDevMode = err.errorCode === 'SNP-DEV-NET-001';
      return {
        errorCode: err.errorCode,
        title: isDevMode ? 'Local API Server Unreachable' : 'Server Unreachable',
        whatHappened: isDevMode
          ? 'SnapNPay cannot reach the local API server.'
          : 'SnapNPay is temporarily unavailable.',
        why: isDevMode
          ? `Could not reach ${apiBaseUrl}. Verify backend (port 4000) is running.`
          : 'Please check your internet connection and try again.',
        whatYouCanDo: isDevMode
          ? 'Start backend (`npm --prefix backend run dev`) and confirm network connectivity.'
          : 'Retry in a few moments.',
        canRetry: true,
      };
    }

    if (err.errorCode === 'SNP-NET-002') {
      return {
        errorCode: 'SNP-NET-002',
        title: 'Request Timed Out',
        whatHappened: 'SnapNPay backend took too long to respond.',
        why: 'Your network connection may be slow or interrupted.',
        whatYouCanDo: 'Check your connection and retry.',
        canRetry: true,
        requestId: err.requestId,
      };
    }

    if (err.errorCode === 'SNP-AUTH-004') {
      return {
        errorCode: 'SNP-AUTH-004',
        title: 'Account Inactive',
        whatHappened: 'Your SnapNPay account is currently disabled.',
        why: err.message,
        whatYouCanDo: 'Ask your SnapNPay Admin to re-enable your account.',
        canRetry: false,
        requestId: err.requestId,
      };
    }

    if (err.errorCode === 'SNP-AUTH-003') {
      return {
        errorCode: 'SNP-AUTH-005',
        title: 'Access Not Enabled',
        whatHappened: 'This email address is not authorized in SnapNPay.',
        why: err.message,
        whatYouCanDo: 'Sign in with your approved work email or ask Admin to add you in SnapNPay_Users.',
        canRetry: false,
        requestId: err.requestId,
      };
    }

    return {
      errorCode: err.errorCode || 'SNP-AUTH-ERR',
      title: 'Sign In Error',
      whatHappened: err.message || 'Authentication failed.',
      why: 'The server could not verify your sign-in session.',
      whatYouCanDo: 'Retry signing in or contact SnapNPay Admin.',
      canRetry: true,
      requestId: err.requestId,
    };
  }

  return {
    errorCode: 'SNP-AUTH-ERR',
    title: 'Sign In Error',
    whatHappened: err instanceof Error ? err.message : 'Unexpected sign-in error.',
    why: 'Sign-in could not complete cleanly.',
    whatYouCanDo: 'Verify your connection and try again.',
    canRetry: true,
  };
}
