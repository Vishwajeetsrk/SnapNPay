import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { GoogleGLogo } from './BrandMark';
import { DEFAULT_MOBILE_THEME as T } from '../constants/theme';
import type { StructuredAuthError } from '../services/authService';

export function Card({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <View style={styles.card}>
      {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  loading,
  disabled,
  iconName,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  iconName?: string;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const bg = variant === 'danger' ? T.danger : variant === 'secondary' ? 'rgba(255,255,255,0.92)' : T.primary;
  const color = variant === 'secondary' ? T.deepGreen : '#FFFFFF';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, borderColor: variant === 'secondary' ? T.border : bg },
        pressed && !(disabled || loading) && { opacity: 0.86, transform: [{ scale: 0.99 }] },
        (disabled || loading) && { opacity: 0.58 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <View style={styles.btnInner}>
          {iconName ? <Ionicons name={iconName} size={18} color={color} /> : null}
          <Text style={[styles.btnText, { color }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = (status || 'PENDING').toUpperCase();
  const isOk =
    s === 'APPROVED' ||
    s === 'SYNCED' ||
    s === 'MATCH' ||
    s === 'UPLOADED' ||
    s === 'PASS' ||
    s === 'ACTIVE' ||
    s === 'CONNECTED';
  const isWarn =
    s === 'NEEDS_JUSTIFICATION' ||
    s === 'MISMATCH' ||
    s === 'WARNING' ||
    s === 'SAVED_OFFLINE' ||
    s === 'QUEUED' ||
    s === 'QUEUED_OFFLINE';
  const isErr = s.includes('FAIL') || s === 'CRITICAL' || s === 'RETRYABLE';
  const label =
    s === 'APPROVED'
      ? 'Approved'
      : s === 'PENDING_CHECK'
        ? 'Pending Check'
        : s === 'SAVED_OFFLINE' || s === 'QUEUED' || s === 'QUEUED_OFFLINE'
          ? 'Saved Offline'
          : s === 'FAILED_RETRYABLE' || s === 'RETRYABLE'
            ? 'Retry Needed'
            : s;
  const bg = isOk ? '#DCFCE7' : isWarn ? '#FEF3C7' : isErr ? '#FEE2E2' : '#F3F4F6';
  const fg = isOk ? '#166534' : isWarn ? '#92400E' : isErr ? '#991B1B' : '#374151';
  const icon = isOk
    ? 'checkmark-circle'
    : isWarn
      ? s === 'SAVED_OFFLINE' || s === 'QUEUED' || s === 'QUEUED_OFFLINE'
        ? 'cloud-offline'
        : 'alert-circle'
      : isErr
        ? 'close-circle'
        : 'time';
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={12} color={fg} />
      <Text style={[styles.badgeText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function GoogleSignInButton({
  label = 'Continue with Google',
  onPress,
  loading,
  disabled,
}: {
  label?: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled || loading}
      style={[styles.googleBtn, (disabled || loading) && { opacity: 0.6 }]}
    >
      {loading ? (
        <ActivityIndicator color="#1F2937" />
      ) : (
        <View style={styles.googleInner}>
          <GoogleGLogo size={20} />
          <Text style={styles.googleText}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function StructuredErrorCard({
  error,
  onRetry,
}: {
  error: StructuredAuthError;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.errCard} accessibilityRole="alert">
      <View style={styles.errHead}>
        <Ionicons name="alert-circle" size={18} color={T.danger} />
        <Text style={styles.errTitle}>{error.title}</Text>
      </View>
      <Text style={styles.errLine}>
        <Text style={styles.errKey}>WHAT HAPPENED: </Text>
        {error.whatHappened}
      </Text>
      <Text style={styles.errLine}>
        <Text style={styles.errKey}>WHY: </Text>
        {error.why}
      </Text>
      <Text style={styles.errLine}>
        <Text style={styles.errKey}>WHAT YOU CAN DO: </Text>
        {error.whatYouCanDo}
      </Text>
      <Text style={styles.errLine}>
        <Text style={styles.errKey}>CAN I RETRY: </Text>
        {error.canRetry ? 'Yes, you can retry now.' : 'Contact your Admin first.'}
      </Text>
      <Text style={styles.errCode}>
        Error: {error.errorCode}
        {error.requestId ? ` • Ref: ${error.requestId}` : ''}
      </Text>
      {error.canRetry && onRetry ? (
        <View style={{ marginTop: 10 }}>
          <PrimaryButton label="Try Again" iconName="refresh-outline" variant="secondary" onPress={onRetry} />
        </View>
      ) : null}
    </View>
  );
}

export function ProfileBadge({
  name,
  email,
  avatarUrl,
  size = 34,
  onPress,
  compact = false,
  hideName = false,
}: {
  name?: string;
  email?: string;
  avatarUrl?: string;
  size?: number;
  onPress?: () => void;
  compact?: boolean;
  hideName?: boolean;
}) {
  const display = (name || email || 'User').trim();
  const firstWord = display.split(/\s+/)[0] || display;
  const initials = display
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');

  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [avatarUrl]);

  const content = (
    <View style={[styles.profileRow, compact && !hideName && styles.profilePillCompact]}>
      {!compact && !hideName ? (
        <Text style={styles.profileName} numberOfLines={1}>
          {firstWord}
        </Text>
      ) : null}
      {avatarUrl && !imgErr ? (
        <Image
          source={{ uri: avatarUrl }}
          onError={() => setImgErr(true)}
          style={[styles.avatarImg, { width: size, height: size, borderRadius: size / 2 }]}
        />
      ) : (
        <View style={[styles.avatarFallback, { width: size, height: size, borderRadius: size / 2 }]}>
          <Text style={styles.avatarInitialsText}>{initials || 'U'}</Text>
        </View>
      )}
      {compact && !hideName ? (
        <Text style={[styles.profileName, { fontSize: 12.5, maxWidth: 82 }]} numberOfLines={1}>
          {firstWord}
        </Text>
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Open Profile" hitSlop={8}>
        {content}
      </Pressable>
    );
  }
  return content;
}

export function EmptyState({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIconWrap}>
        <Ionicons name="receipt-outline" size={24} color={T.primary} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {subtitle ? <Text style={styles.emptySub}>{subtitle}</Text> : null}
    </View>
  );
}

export function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <View style={styles.card}>
      {Array.from({ length: rows }).map((_, i) => (
        <View
          key={i}
          style={{
            height: i === 0 ? 18 : 12,
            width: i === 0 ? '55%' : i === rows - 1 ? '40%' : '88%',
            backgroundColor: '#E2E8F0',
            borderRadius: 6,
            marginBottom: i === rows - 1 ? 0 : 10,
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.90)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#CDD8E9',
    padding: 16,
    marginBottom: 14,
    shadowColor: '#142847',
    shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 2,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: T.deepGreen, marginBottom: 10 },
  btn: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  btnInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btnText: { fontSize: 15, fontWeight: '700' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  googleBtn: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DADCE0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 1,
  },
  googleInner: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  googleText: { fontSize: 15, fontWeight: '700', color: '#1F2937' },
  errCard: {
    marginTop: 14,
    backgroundColor: '#FFF5F5',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 14,
  },
  errHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  errTitle: { fontSize: 14, fontWeight: '800', color: '#991B1B' },
  errLine: { fontSize: 12.5, color: '#7F1D1D', lineHeight: 18, marginTop: 3 },
  errKey: { fontWeight: '800' },
  errCode: { fontSize: 11.5, fontWeight: '700', color: '#991B1B', marginTop: 8 },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  profilePillCompact: {
    flexDirection: 'row-reverse',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 999,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 3,
    gap: 6,
  },
  profileName: { fontSize: 15, fontWeight: '700', color: T.deepGreen, maxWidth: 140 },
  avatarImg: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: T.border },
  avatarFallback: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: T.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitialsText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  empty: { padding: 28, alignItems: 'center' },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FDE047',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: T.deepGreen },
  emptySub: { fontSize: 13, color: T.muted, marginTop: 4, textAlign: 'center' },
});
