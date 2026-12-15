import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, FileText, Image as ImageIcon, Maximize2, X } from 'lucide-react';
import { WEB_API_BASE_URL, getWebToken } from '../api';

export interface DriveAttachmentItem {
  id: string;
  url: string;
  kindLabel: string;
}

interface PreviewEntry {
  objectUrl?: string;
  isPdf?: boolean;
  name?: string;
  fallbackOnly?: boolean;
}

const previewCache = new Map<string, PreviewEntry>();
const inflightFetches = new Map<string, Promise<PreviewEntry>>();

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
}): DriveAttachmentItem[] {
  const items: DriveAttachmentItem[] = [];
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
  pushUrls(params.commentUrl, 'Comment Photo');
  pushUrls(extractCommentPhotoUrls(params.comments), 'Comment Photo');

  return items;
}

async function fetchDrivePreviewEntry(fileId: string): Promise<PreviewEntry> {
  const cached = previewCache.get(fileId);
  if (cached) return cached;

  const existing = inflightFetches.get(fileId);
  if (existing) return existing;

  const promise = (async (): Promise<PreviewEntry> => {
    try {
      const token = getWebToken();
      if (!token) return { fallbackOnly: true };
      const res = await fetch(`${WEB_API_BASE_URL}/api/documents/file/${encodeURIComponent(fileId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const entry: PreviewEntry = { fallbackOnly: true };
        previewCache.set(fileId, entry);
        return entry;
      }
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      const disp = String(res.headers.get('content-disposition') || '');
      const nameMatch = disp.match(/filename="([^"]+)"/i);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const isPdf = contentType.includes('pdf') || (nameMatch ? /\.pdf$/i.test(nameMatch[1]) : false);
      if (previewCache.size >= 64) {
        const oldest = previewCache.keys().next().value;
        if (oldest) {
          const oldEntry = previewCache.get(oldest);
          if (oldEntry?.objectUrl) URL.revokeObjectURL(oldEntry.objectUrl);
          previewCache.delete(oldest);
        }
      }
      const entry: PreviewEntry = {
        objectUrl,
        isPdf,
        name: nameMatch?.[1] || fileId,
      };
      previewCache.set(fileId, entry);
      return entry;
    } catch {
      const entry: PreviewEntry = { fallbackOnly: true };
      previewCache.set(fileId, entry);
      return entry;
    } finally {
      inflightFetches.delete(fileId);
    }
  })();

  inflightFetches.set(fileId, promise);
  return promise;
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

  const [previews, setPreviews] = useState<Record<string, PreviewEntry>>(() => {
    const init: Record<string, PreviewEntry> = {};
    for (const a of attachments) {
      const hit = previewCache.get(a.id);
      if (hit) init[a.id] = hit;
    }
    return init;
  });
  const [lightbox, setLightbox] = useState<{ src: string; title: string; driveUrl: string } | null>(null);

  useEffect(() => {
    let active = true;
    for (const a of attachments) {
      if (previewCache.has(a.id)) {
        const hit = previewCache.get(a.id)!;
        setPreviews((prev) => (prev[a.id] === hit ? prev : { ...prev, [a.id]: hit }));
        continue;
      }
      void fetchDrivePreviewEntry(a.id).then((entry) => {
        if (!active) return;
        setPreviews((prev) => ({ ...prev, [a.id]: entry }));
      });
    }
    return () => {
      active = false;
    };
  }, [attachments]);

  if (!attachments.length) return null;

  const thumbSize = compact ? 58 : 84;

  return (
    <>
      <div className="thumb-strip" style={{ marginTop: compact ? 6 : 8 }}>
        {attachments.map((att, idx) => {
          const entry = previews[att.id];
          const isLoadedImg = Boolean(entry?.objectUrl && !entry.isPdf);
          const isPdf = Boolean(entry?.isPdf);

          return (
            <button
              key={`${att.id}-${idx}`}
              type="button"
              className="thumb-card"
              onClick={() => {
                if (isLoadedImg && entry?.objectUrl) {
                  setLightbox({
                    src: entry.objectUrl,
                    title: `${att.kindLabel}${entry.name ? ` • ${entry.name}` : ''}`,
                    driveUrl: att.url,
                  });
                } else if (isPdf && entry?.objectUrl) {
                  window.open(entry.objectUrl, '_blank', 'noopener,noreferrer');
                } else {
                  window.open(att.url, '_blank', 'noopener,noreferrer');
                }
              }}
              title={`${att.kindLabel} • Click to preview`}
              style={{ cursor: 'pointer', position: 'relative', textAlign: 'left' }}
            >
              {isLoadedImg && entry?.objectUrl ? (
                <img
                  className="thumb-img"
                  src={entry.objectUrl}
                  alt={att.kindLabel}
                  style={{ width: thumbSize, height: thumbSize }}
                />
              ) : (
                <div
                  style={{
                    width: thumbSize,
                    height: thumbSize,
                    borderRadius: 7,
                    background: isPdf ? '#FEF2F2' : '#EFF4FA',
                    color: isPdf ? '#B91C1C' : 'var(--deep-green)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: 4,
                    textAlign: 'center',
                  }}
                >
                  {isPdf ? <FileText size={compact ? 18 : 22} /> : <ImageIcon size={compact ? 18 : 22} />}
                  <span>{isPdf ? 'PDF File' : entry?.fallbackOnly ? 'Open Drive' : 'Loading…'}</span>
                </div>
              )}
              <div
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: 'var(--deep-green)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: thumbSize - 14 }}>
                  {att.kindLabel}
                </span>
                <Maximize2 size={10} style={{ opacity: 0.65, flexShrink: 0 }} />
              </div>
            </button>
          );
        })}
      </div>

      {lightbox ? (
        <div
          onClick={() => setLightbox(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(10, 20, 36, 0.84)',
            backdropFilter: 'blur(6px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 18,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: 16,
              maxWidth: 760,
              width: '100%',
              maxHeight: '90vh',
              overflow: 'hidden',
              boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '12px 16px',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <strong style={{ fontSize: 14, color: 'var(--deep-green)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {lightbox.title}
              </strong>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <a
                  className="btn btn-secondary"
                  style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                  href={lightbox.driveUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={13} /> Open in Drive
                </a>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 32, padding: '4px 10px' }}
                  onClick={() => setLightbox(null)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            <div
              style={{
                background: '#0F172A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 14,
                overflow: 'auto',
                maxHeight: 'calc(90vh - 64px)',
              }}
            >
              <img
                src={lightbox.src}
                alt={lightbox.title}
                style={{ maxWidth: '100%', maxHeight: '76vh', objectFit: 'contain', borderRadius: 8 }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
