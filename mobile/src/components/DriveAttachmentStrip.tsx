import Ionicons from 'react-native-vector-icons/Ionicons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { API_BASE_URL } from '../api/client';
import { DEFAULT_MOBILE_THEME as T } from '../constants/theme';
import { getSessionToken } from '../services/secureSession';

export interface MobileDriveAttachment {
  id: string;
  url: string;
  kindLabel: string;
}

export function extractDriveFileId(rawUrl?: string): string {
  const m = String(rawUrl || '').match(/[?&]id=([a-zA-Z0-9_-]{10,})|\/d\/([a-zA-Z0-9_-]{10,})/);
  return m ? (m[1] || m[2] || '') : '';
}

export function extractCommentPhotoUrls(comments?: string): string[] {
  const raw = String(comments || '');
  const out: string[] = [];
  const rx = /\[Photo:\s*(https?:\/\/[^\]\s]+)\]/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(raw)) !== null) {
    if (m[1]) out.push(m[1].trim());
  }
  return out;
}

export function stripCommentPhotoTag(comments?: string): string {
  return String(comments || '')
    .replace(/\[Photo:\s*https?:\/\/[^\]\s]+\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function collectRecordAttachments(params: {
  driveUrl?: string;
  gpayUrl?: string;
  commentUrl?: string;
  comments?: string;
}): MobileDriveAttachment[] {
  const items: MobileDriveAttachment[] = [];
  const seenIds = new Set<string>();

  const pushUrls = (raw: string | string[] | undefined, kindLabel: string) => {
    const arr = Array.isArray(raw)
      ? raw
      : String(raw || '')
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
    for (const url of arr) {
      const id = extractDriveFileId(url);
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      items.push({ id, url, kindLabel });
    }
  };

  pushUrls(params.driveUrl, 'Receipt');
  pushUrls(params.gpayUrl, 'Proof');
  pushUrls(params.commentUrl, 'Comment');
  pushUrls(extractCommentPhotoUrls(params.comments), 'Comment');

  return items;
}

export function DriveAttachmentStrip({
  driveUrl,
  gpayUrl,
  commentUrl,
  comments,
  compact = false,
  maxItems = 8,
}: {
  driveUrl?: string;
  gpayUrl?: string;
  commentUrl?: string;
  comments?: string;
  compact?: boolean;
  maxItems?: number;
}) {
  const attachments = useMemo(
    () => collectRecordAttachments({ driveUrl, gpayUrl, commentUrl, comments }).slice(0, maxItems),
    [driveUrl, gpayUrl, commentUrl, comments, maxItems]
  );

  const [token, setToken] = useState<string | null>(null);
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [fallbackMap, setFallbackMap] = useState<Record<string, boolean>>({});
  const [zoomItem, setZoomItem] = useState<MobileDriveAttachment | null>(null);

  useEffect(() => {
    let active = true;
    void getSessionToken().then((t) => {
      if (active) setToken(t);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!attachments.length) return null;

  const size = compact ? 68 : 92;

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: compact ? 8 : 10 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {attachments.map((att, idx) => {
            const proxyUri = `${API_BASE_URL}/api/documents/file/${encodeURIComponent(att.id)}`;
            const showFallback = Boolean(fallbackMap[att.id]);
            const isLoading = Boolean(loadingMap[att.id]);

            return (
              <TouchableOpacity
                key={`${att.id}-${idx}`}
                activeOpacity={0.85}
                onPress={() => {
                  if (!token || showFallback) {
                    void Linking.openURL(att.url);
                  } else {
                    setZoomItem(att);
                  }
                }}
                style={[styles.card, { width: Math.max(size + 14, 84) }]}
              >
                <View style={[styles.thumbBox, { width: '100%', height: size }]}>
                  {token && !showFallback ? (
                    <>
                      <Image
                        source={{
                          uri: proxyUri,
                          headers: { Authorization: `Bearer ${token}` },
                        }}
                        style={{ width: size, height: size }}
                        resizeMode="cover"
                        onLoadStart={() => setLoadingMap((p) => ({ ...p, [att.id]: true }))}
                        onLoadEnd={() => setLoadingMap((p) => ({ ...p, [att.id]: false }))}
                        onError={() => {
                          setLoadingMap((p) => ({ ...p, [att.id]: false }));
                          setFallbackMap((p) => ({ ...p, [att.id]: true }));
                        }}
                      />
                      {isLoading ? (
                        <View style={styles.loaderOverlay}>
                          <ActivityIndicator size="small" color={T.primary} />
                        </View>
                      ) : null}
                    </>
                  ) : (
                    <View style={styles.fallbackTile}>
                      <Ionicons name="document-text-outline" size={compact ? 22 : 26} color={T.primary} />
                      <Text style={styles.fallbackText}>{showFallback ? 'Open File' : 'Preview'}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.labelRow}>
                  <Text numberOfLines={1} style={styles.labelText}>
                    {att.kindLabel}
                  </Text>
                  <Ionicons name={showFallback ? 'open-outline' : 'expand-outline'} size={11} color={T.muted} />
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>

      <Modal visible={Boolean(zoomItem)} transparent animationType="fade" onRequestClose={() => setZoomItem(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setZoomItem(null)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {zoomItem?.kindLabel || 'Attachment Preview'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {zoomItem ? (
                  <TouchableOpacity
                    style={styles.modalBtn}
                    onPress={() => void Linking.openURL(zoomItem.url)}
                  >
                    <Ionicons name="open-outline" size={16} color={T.primary} />
                    <Text style={styles.modalBtnText}>Drive</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setZoomItem(null)}>
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.modalImgWrap}>
              {zoomItem && token ? (
                <Image
                  source={{
                    uri: `${API_BASE_URL}/api/documents/file/${encodeURIComponent(zoomItem.id)}`,
                    headers: { Authorization: `Bearer ${token}` },
                  }}
                  style={styles.modalImg}
                  resizeMode="contain"
                />
              ) : null}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: T.warmSurface,
    padding: 5,
    gap: 5,
  },
  thumbBox: {
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackTile: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFF4FA',
    gap: 4,
    padding: 4,
  },
  fallbackText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: T.primary,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    paddingHorizontal: 2,
  },
  labelText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: T.deepGreen,
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 20, 36, 0.86)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    gap: 8,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: T.deepGreen,
    flex: 1,
  },
  modalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: T.warmSurface,
  },
  modalBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: T.primary,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: T.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalImgWrap: {
    backgroundColor: '#0F172A',
    height: 420,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  modalImg: {
    width: '100%',
    height: '100%',
  },
});
