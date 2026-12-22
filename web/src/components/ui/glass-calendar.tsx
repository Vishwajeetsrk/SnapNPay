import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import s from './glass-calendar.module.css';

type RGB = readonly [number, number, number];

const C_TEAL: RGB = [70, 200, 215];
const C_SNOW: RGB = [140, 185, 255];
const C_FIREWORKS: RGB = [255, 176, 72];
const C_LANTERNS: RGB = [255, 84, 44];
const C_SAT_GOLD: RGB = [253, 191, 8];

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;
const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;
const SHORT_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

const TAU = Math.PI * 2;
const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const mixc = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const rgba = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

function glow(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: RGB, a: number) {
  const k = g.createRadialGradient(x, y, 0, x, y, r);
  k.addColorStop(0, rgba(c, a));
  k.addColorStop(1, rgba(c, 0));
  g.fillStyle = k;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

export function getLocalTodayIsoWeb(ref = new Date()): string {
  const y = ref.getFullYear();
  const m = String(ref.getMonth() + 1).padStart(2, '0');
  const d = String(ref.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDmyWeb(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').slice(0, 10));
  if (!m) return iso;
  const idx = Number(m[2]) - 1;
  return `${m[3]}-${SHORT_MONTHS[idx] || m[2]}-${m[1]}`;
}

function parseIsoParts(iso: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').slice(0, 10));
  if (m) {
    return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
}

type SceneMode = 'ambient' | 'snow' | 'fireworks' | 'lanterns' | 'saturday';

function resolveSceneTheme(selectedIso: string): {
  mode: SceneMode;
  tint: RGB;
  eyebrowNote: string;
} {
  const parts = parseIsoParts(selectedIso);
  const dt = new Date(parts.year, parts.month, parts.day);
  const dow = dt.getDay();
  const mmdd = `${String(parts.month + 1).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  const dayLine = `${SHORT_DAYS[dow]} · ${parts.day} ${SHORT_MONTHS[parts.month]}`;

  if (mmdd === '12-25') {
    return { mode: 'snow', tint: C_SNOW, eyebrowNote: `${dayLine} • CHRISTMAS` };
  }
  if (mmdd === '12-31') {
    return { mode: 'fireworks', tint: C_FIREWORKS, eyebrowNote: `${dayLine} • NEW YEAR'S EVE` };
  }
  if (mmdd === '02-06') {
    return { mode: 'lanterns', tint: C_LANTERNS, eyebrowNote: `${dayLine} • LUNAR NEW YEAR` };
  }
  if (dow === 6) {
    return { mode: 'saturday', tint: C_SAT_GOLD, eyebrowNote: `${dayLine} • WEEKLY SUM` };
  }
  return { mode: 'ambient', tint: C_TEAL, eyebrowNote: `${dayLine} · ${parts.year}` };
}

interface GridCell {
  iso: string;
  dayNum: number;
  outside: boolean;
  dotColor: string | null;
  disabled: boolean;
  isToday: boolean;
}

const FLAKES = Array.from({ length: 42 }, (_, i) => ({
  x: rnd(i),
  ph: rnd(i + 50),
  sp: 0.4 + rnd(i + 90) * 0.7,
  r: 1.2 + rnd(i + 130) * 2.2,
}));

export interface GlassDatePickerProps {
  value: string;
  onChange: (isoDate: string) => void;
  allowFutureDates?: boolean;
  mode?: 'inline' | 'modal';
  ariaLabel?: string;
}

export function GlassDatePicker({
  value,
  onChange,
  allowFutureDates = false,
  mode = 'inline',
  ariaLabel = 'Select expense date',
}: GlassDatePickerProps) {
  const todayIso = getLocalTodayIsoWeb();
  const safeIso = /^\d{4}-\d{2}-\d{2}$/.test((value || '').slice(0, 10)) ? value.slice(0, 10) : todayIso;
  const parsed = useMemo(() => parseIsoParts(safeIso), [safeIso]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(parsed.year);
  const [viewMonth, setViewMonth] = useState(parsed.month);
  const [monthKey, setMonthKey] = useState(0);

  useEffect(() => {
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
  }, [parsed.year, parsed.month]);

  const showSurface = mode === 'inline' || open;
  const sceneCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const theme = useMemo(() => resolveSceneTheme(safeIso), [safeIso]);

  useEffect(() => {
    if (!showSurface) return;
    const scEl = sceneCanvasRef.current;
    const bgEl = bgCanvasRef.current;
    if (!scEl || !bgEl) return;
    const sc = scEl.getContext('2d');
    const bg = bgEl.getContext('2d');
    if (!sc || !bg) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    const t0 = performance.now();

    const drawFrame = (sec: number) => {
      const w = 440;
      const h = 220;
      sc.setTransform(2, 0, 0, 2, 0, 0);
      sc.clearRect(0, 0, w, h);

      // Ambient silk ribbons at rest
      sc.save();
      sc.globalCompositeOperation = 'lighter';
      const ribbonAlpha = theme.mode === 'ambient' || theme.mode === 'saturday' ? 0.95 : 0.25;
      glow(sc, 220, 32, 180, theme.tint, 0.24 * ribbonAlpha);
      glow(sc, 350, 75, 140, [90, 110, 255], 0.16 * ribbonAlpha);
      for (let k = 0; k < 28; k++) {
        const u = k / 27;
        sc.strokeStyle = rgba(mixc(theme.tint, [110, 120, 255], u), (0.04 + 0.09 * Math.sin(Math.PI * u)) * ribbonAlpha);
        sc.lineWidth = 1.4;
        sc.beginPath();
        for (let x = -16; x <= w + 16; x += 14) {
          const y =
            68 +
            u * 32 * Math.sin(x * 0.008 + sec * 0.55 + 1) +
            22 * Math.sin(x * 0.011 - sec * 0.7 + u * 2.2);
          if (x === -16) sc.moveTo(x, y);
          else sc.lineTo(x, y);
        }
        sc.stroke();
      }

      if (theme.mode === 'snow') {
        glow(sc, 310, 26, 170, C_SNOW, 0.36);
        FLAKES.forEach((f, idx) => {
          const y = ((f.ph * h + sec * (36 + f.sp * 42)) % (h + 20)) - 10;
          const x = ((f.x * w + Math.sin(sec * 0.8 + idx) * 14) % (w + 20)) - 10;
          sc.fillStyle = rgba([240, 247, 255], 0.65);
          sc.beginPath();
          sc.arc(x, y, f.r, 0, TAU);
          sc.fill();
        });
      } else if (theme.mode === 'fireworks') {
        glow(sc, 160, 70, 150, C_FIREWORKS, 0.32);
        glow(sc, 310, 56, 130, [255, 110, 150], 0.24);
        for (let i = 0; i < 24; i++) {
          const an = (i / 24) * TAU;
          const burst = ((sec * 0.75 + rnd(i) * 0.6) % 1);
          const dist = burst * 72;
          const bx = 220 + Math.cos(an) * dist;
          const by = 68 + Math.sin(an) * dist + 14 * burst * burst;
          glow(sc, bx, by, 5, i % 2 ? C_FIREWORKS : [255, 224, 160], (1 - burst) * 0.8);
        }
      } else if (theme.mode === 'lanterns') {
        glow(sc, 220, 140, 200, C_LANTERNS, 0.3);
        for (let i = 0; i < 7; i++) {
          const ph = (sec * (0.1 + rnd(i + 12) * 0.08) + rnd(i + 30)) % 1;
          const x = (i + 0.6) * (w / 7.5) + Math.sin(sec + i) * 8;
          const y = h + 12 - ph * (h + 24);
          glow(sc, x, y, 22, [255, 120, 40], 0.35);
          sc.fillStyle = rgba(C_LANTERNS, 0.85);
          sc.fillRect(x - 6, y - 8, 12, 16);
        }
      }
      sc.restore();

      // Background radial ambient behind glass
      bg.setTransform(1, 0, 0, 1, 0, 0);
      bg.fillStyle = '#07080A';
      bg.fillRect(0, 0, 320, 320);
      const p = (sec / 13) * TAU;
      glow(bg, 110 + 24 * Math.sin(p), 90 + 18 * Math.cos(p), 170, theme.tint, 0.34);
      glow(bg, 230 - 20 * Math.sin(p), 240 + 14 * Math.cos(p * 2), 160, mixc(theme.tint, [60, 70, 160], 0.6), 0.24);
    };

    if (reducedMotion) {
      drawFrame(2.4);
      return;
    }

    const loop = (now: number) => {
      drawFrame((now - t0) / 1000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [showSurface, theme]);

  const cells = useMemo<GridCell[]>(() => {
    const firstDowSun0 = new Date(viewYear, viewMonth, 1).getDay();
    const firstColMon0 = (firstDowSun0 + 6) % 7; // Monday = 0 .. Sunday = 6
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevYear = viewMonth === 0 ? viewYear - 1 : viewYear;
    const prevMonth = viewMonth === 0 ? 11 : viewMonth - 1;
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
    const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;
    const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
    const totalCells = firstColMon0 + daysInMonth > 35 ? 42 : 35;

    const out: GridCell[] = [];
    for (let i = 0; i < totalCells; i++) {
      const d = i - firstColMon0 + 1;
      let cellYear = viewYear;
      let cellMonth = viewMonth;
      let dayNum = d;
      let outside = false;

      if (d < 1) {
        outside = true;
        cellYear = prevYear;
        cellMonth = prevMonth;
        dayNum = prevMonthDays + d;
      } else if (d > daysInMonth) {
        outside = true;
        cellYear = nextYear;
        cellMonth = nextMonth;
        dayNum = d - daysInMonth;
      }

      const iso = `${cellYear}-${String(cellMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const dow = i % 7; // 5 = Saturday
      const mmdd = `${String(cellMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      let dotColor: string | null = null;
      if (!outside) {
        if (mmdd === '12-25') dotColor = '#9CC4FF';
        else if (mmdd === '12-31') dotColor = '#FFC060';
        else if (mmdd === '02-06') dotColor = '#FF6A45';
        else if (dow === 5) dotColor = '#FDBF08';
      }

      out.push({
        iso,
        dayNum,
        outside,
        dotColor,
        disabled: !allowFutureDates && iso > todayIso,
        isToday: iso === todayIso,
      });
    }
    return out;
  }, [viewYear, viewMonth, allowFutureDates, todayIso]);

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    setMonthKey((k) => k + 1);
  };

  const selectIso = (iso: string, closeModal = true) => {
    onChange(iso);
    const nextParts = parseIsoParts(iso);
    setViewYear(nextParts.year);
    setViewMonth(nextParts.month);
    if (closeModal && mode === 'modal') {
      setOpen(false);
    }
  };

  const darkTint = mixc(theme.tint, [20, 20, 40], 0.35);
  const brightTint = mixc(theme.tint, [255, 255, 255], 0.25);
  const edgeTint = mixc(theme.tint, [255, 255, 255], 0.6);

  const calendarSurface = (
    <div className={mode === 'inline' ? s.inlineShell : s.modalShell} onClick={(e) => e.stopPropagation()}>
      <canvas ref={bgCanvasRef} className={s.bgCanvas} width={320} height={320} aria-hidden="true" />
      <div className={s.card}>
        <canvas ref={sceneCanvasRef} className={s.sceneCanvas} width={880} height={440} aria-hidden="true" />
        <div
          className={s.edgeGlow}
          style={{
            boxShadow: `0 0 0 1px ${rgba(theme.tint, 0.24)} inset, 0 2px 0 ${rgba(edgeTint, 0.22)} inset`,
          }}
        />

        <div className={s.headerRow}>
          <div>
            <div className={s.labelEyebrow}>{theme.eyebrowNote}</div>
            <div className={s.labelTitle}>
              {MONTHS[viewMonth]} {viewYear}
            </div>
          </div>
          <div className={s.navGroup}>
            <button
              type="button"
              className={s.navBtn}
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className={s.navBtn}
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        <div className={s.weekdays}>
          {WEEKDAYS.map((wd) => (
            <span key={wd}>{wd}</span>
          ))}
        </div>

        <div key={monthKey} className={s.grid}>
          {cells.map((c) => {
            const selected = c.iso === safeIso;
            return (
              <button
                key={c.iso}
                type="button"
                disabled={c.disabled}
                onClick={() => selectIso(c.iso)}
                className={[
                  s.dayBtn,
                  c.outside ? s.dayBtnOut : '',
                  c.disabled ? s.dayBtnDisabled : '',
                ].join(' ')}
                title={c.iso}
              >
                <span
                  className={[s.dayPill, !selected && c.isToday ? s.dayTodayRing : ''].join(' ')}
                  style={
                    selected
                      ? {
                          background: `linear-gradient(160deg, ${rgba(brightTint, 1)}, ${rgba(darkTint, 1)})`,
                          boxShadow: `0 0 0 1px rgba(255,255,255,.35) inset, 0 0 26px ${rgba(theme.tint, 0.65)}, 0 6px 16px -4px ${rgba(theme.tint, 0.7)}`,
                          color: '#FFFFFF',
                          fontWeight: 700,
                        }
                      : undefined
                  }
                >
                  {c.dayNum}
                </span>
                {c.dotColor && !selected ? (
                  <i className={s.dayDot} style={{ background: c.dotColor }} />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className={s.footerBar}>
          <div className={s.quickChips}>
            <button
              type="button"
              className={s.quickChip}
              onClick={() => selectIso(todayIso, false)}
            >
              Today
            </button>
            <button
              type="button"
              className={s.quickChip}
              onClick={() => {
                const y = new Date();
                y.setDate(y.getDate() - 1);
                selectIso(getLocalTodayIsoWeb(y), false);
              }}
            >
              Yesterday
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="date"
              aria-label={ariaLabel}
              className={s.dateInputCompact}
              value={safeIso}
              max={allowFutureDates ? undefined : todayIso}
              onChange={(e) => {
                if (e.target.value) selectIso(e.target.value, false);
              }}
            />
            {mode === 'modal' ? (
              <button type="button" className={s.doneBtn} onClick={() => setOpen(false)}>
                Done
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div>
      <button
        type="button"
        className={s.triggerBtn}
        onClick={() => (mode === 'modal' ? setOpen(true) : undefined)}
        style={mode === 'inline' ? { cursor: 'default' } : undefined}
        aria-label={`${ariaLabel}: ${formatDmyWeb(safeIso)}`}
      >
        <span className={s.triggerLeft}>
          <CalendarIcon size={16} />
          <span>{formatDmyWeb(safeIso)}</span>
        </span>
        <span className={s.triggerPill}>{theme.eyebrowNote}</span>
      </button>

      {mode === 'inline' ? calendarSurface : null}

      {mode === 'modal' && open ? (
        <div className={s.modalOverlay} onClick={() => setOpen(false)}>
          {calendarSurface}
        </div>
      ) : null}
    </div>
  );
}
