import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Svg, { Defs, Path, RadialGradient, Rect, Stop, Circle } from 'react-native-svg';
import { getLocalTodayIso } from '../utils/dateFormat';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const SHORT_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function resolveGlassScene(iso: string): {
  mode: 'ambient' | 'snow' | 'fireworks' | 'lanterns' | 'saturday';
  tintHex: string;
  eyebrow: string;
} {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').slice(0, 10));
  const y = m ? Number(m[1]) : new Date().getFullYear();
  const mo = m ? Number(m[2]) - 1 : new Date().getMonth();
  const d = m ? Number(m[3]) : new Date().getDate();
  const dt = new Date(y, mo, d);
  const dow = dt.getDay();
  const mmdd = `${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dayLine = `${SHORT_DAYS[dow]} · ${d} ${SHORT_MONTHS[mo]}`;

  if (mmdd === '12-25') return { mode: 'snow', tintHex: '#8CB9FF', eyebrow: `${dayLine} • CHRISTMAS` };
  if (mmdd === '12-31') return { mode: 'fireworks', tintHex: '#FFB048', eyebrow: `${dayLine} • NEW YEAR'S EVE` };
  if (mmdd === '02-06') return { mode: 'lanterns', tintHex: '#FF542C', eyebrow: `${dayLine} • LUNAR NEW YEAR` };
  if (dow === 6) return { mode: 'saturday', tintHex: '#FDBF08', eyebrow: `${dayLine} • WEEKLY SUM` };
  return { mode: 'ambient', tintHex: '#46C8D7', eyebrow: `${dayLine} · ${y}` };
}

export function GlassCalendarModal({
  visible,
  value,
  allowFutureDates,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: string;
  allowFutureDates?: boolean;
  onSelect: (dateStr: string) => void;
  onClose: () => void;
}) {
  const todayIso = getLocalTodayIso();
  const safeValue = /^\d{4}-\d{2}-\d{2}$/.test((value || '').slice(0, 10)) ? value.slice(0, 10) : todayIso;

  const [viewYear, setViewYear] = useState(() => Number(safeValue.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number(safeValue.slice(5, 7)) - 1);

  useEffect(() => {
    if (visible && /^\d{4}-\d{2}-\d{2}$/.test(safeValue)) {
      setViewYear(Number(safeValue.slice(0, 4)));
      setViewMonth(Number(safeValue.slice(5, 7)) - 1);
    }
  }, [visible, safeValue]);

  const scene = useMemo(() => resolveGlassScene(safeValue), [safeValue]);

  const cells = useMemo(() => {
    const firstDowSun0 = new Date(viewYear, viewMonth, 1).getDay();
    const firstColMon0 = (firstDowSun0 + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevYear = viewMonth === 0 ? viewYear - 1 : viewYear;
    const prevMonth = viewMonth === 0 ? 11 : viewMonth - 1;
    const prevDays = new Date(viewYear, viewMonth, 0).getDate();
    const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;
    const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
    const total = firstColMon0 + daysInMonth > 35 ? 42 : 35;

    const out: Array<{ day: number; dateStr: string; outside: boolean; dotColor: string | null }> = [];
    for (let i = 0; i < total; i++) {
      const d = i - firstColMon0 + 1;
      let cy = viewYear;
      let cm = viewMonth;
      let dayNum = d;
      let outside = false;
      if (d < 1) {
        outside = true;
        cy = prevYear;
        cm = prevMonth;
        dayNum = prevDays + d;
      } else if (d > daysInMonth) {
        outside = true;
        cy = nextYear;
        cm = nextMonth;
        dayNum = d - daysInMonth;
      }
      const dateStr = `${cy}-${String(cm + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const mmdd = `${String(cm + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const dow = i % 7;
      let dotColor: string | null = null;
      if (!outside) {
        if (mmdd === '12-25') dotColor = '#9CC4FF';
        else if (mmdd === '12-31') dotColor = '#FFC060';
        else if (mmdd === '02-06') dotColor = '#FF6A45';
        else if (dow === 5) dotColor = '#FDBF08';
      }
      out.push({ day: dayNum, dateStr, outside, dotColor });
    }
    return out;
  }, [viewYear, viewMonth]);

  const changeMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.stageShell} onPress={(e) => e.stopPropagation()}>
          {/* Dark frosted glass card with SVG living scene header */}
          <View style={[styles.glassCard, { borderColor: `${scene.tintHex}55` }]}>
            <View pointerEvents="none" style={styles.sceneWrap}>
              <Svg width="100%" height="150" viewBox="0 0 360 150">
                <Defs>
                  <RadialGradient id="gGlowA" cx="35%" cy="18%" r="65%">
                    <Stop offset="0%" stopColor={scene.tintHex} stopOpacity="0.42" />
                    <Stop offset="100%" stopColor="#14161C" stopOpacity="0" />
                  </RadialGradient>
                  <RadialGradient id="gGlowB" cx="82%" cy="42%" r="55%">
                    <Stop offset="0%" stopColor="#5A6EFF" stopOpacity="0.28" />
                    <Stop offset="100%" stopColor="#14161C" stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="360" height="150" fill="url(#gGlowA)" />
                <Rect x="0" y="0" width="360" height="150" fill="url(#gGlowB)" />
                <Path
                  d="M-10,56 Q90,20 180,60 T370,48"
                  stroke={scene.tintHex}
                  strokeOpacity="0.42"
                  strokeWidth="1.6"
                  fill="none"
                />
                <Path
                  d="M-10,74 Q110,96 210,52 T370,74"
                  stroke="#9CC4FF"
                  strokeOpacity="0.26"
                  strokeWidth="1.2"
                  fill="none"
                />
                <Circle cx="58" cy="34" r="2.2" fill="#F2F3F5" fillOpacity="0.55" />
                <Circle cx="144" cy="24" r="1.8" fill={scene.tintHex} fillOpacity="0.7" />
                <Circle cx="268" cy="46" r="2.4" fill="#F2F3F5" fillOpacity="0.45" />
              </Svg>
            </View>

            <View style={styles.headerRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.eyebrow}>{scene.eyebrow}</Text>
                <Text style={styles.monthTitle}>
                  {MONTH_NAMES[viewMonth]} {viewYear}
                </Text>
              </View>
              <View style={styles.navRow}>
                <Pressable onPress={() => changeMonth(-1)} style={styles.navBtn} accessibilityLabel="Previous month">
                  <Ionicons name="chevron-back" size={16} color="#FFFFFF" />
                </Pressable>
                <Pressable onPress={() => changeMonth(1)} style={styles.navBtn} accessibilityLabel="Next month">
                  <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>

            <View style={styles.weekdayRow}>
              {WEEKDAYS.map((d) => (
                <Text key={d} style={styles.weekdayText}>{d}</Text>
              ))}
            </View>

            <View style={styles.grid}>
              {cells.map((c) => {
                const active = safeValue === c.dateStr;
                const isToday = c.dateStr === todayIso;
                const isFutureBlocked = !allowFutureDates && c.dateStr > todayIso;
                return (
                  <Pressable
                    key={c.dateStr}
                    disabled={isFutureBlocked}
                    onPress={() => {
                      onSelect(c.dateStr);
                      onClose();
                    }}
                    style={[styles.cell, isFutureBlocked && { opacity: 0.25 }]}
                  >
                    <View
                      style={[
                        styles.dayPill,
                        !active && isToday && styles.todayRing,
                        active && {
                          backgroundColor: scene.tintHex,
                          borderColor: 'rgba(255,255,255,0.5)',
                          borderWidth: 1,
                          shadowColor: scene.tintHex,
                          shadowOpacity: 0.8,
                          shadowRadius: 12,
                          elevation: 8,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          c.outside && styles.dayTextOut,
                          active && { color: '#07080A', fontWeight: '800' },
                        ]}
                      >
                        {c.day}
                      </Text>
                    </View>
                    {c.dotColor && !active ? (
                      <View style={[styles.dot, { backgroundColor: c.dotColor }]} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.footerRow}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => {
                    onSelect(todayIso);
                    onClose();
                  }}
                  style={styles.quickBtn}
                >
                  <Text style={styles.quickBtnText}>Today</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    const y = new Date();
                    y.setDate(y.getDate() - 1);
                    onSelect(getLocalTodayIso(y));
                    onClose();
                  }}
                  style={styles.quickBtn}
                >
                  <Text style={styles.quickBtnText}>Yesterday</Text>
                </Pressable>
              </View>
              <Pressable onPress={onClose} style={styles.doneBtn}>
                <Text style={styles.doneBtnText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 8, 10, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  stageShell: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 32,
    padding: 8,
    backgroundColor: '#07080A',
  },
  glassCard: {
    borderRadius: 26,
    backgroundColor: 'rgba(20, 22, 28, 0.94)',
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 14,
    overflow: 'hidden',
  },
  sceneWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 150,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  eyebrow: {
    fontFamily: 'monospace',
    fontSize: 10.5,
    letterSpacing: 1,
    color: 'rgba(242, 243, 245, 0.65)',
  },
  monthTitle: {
    marginTop: 4,
    fontSize: 24,
    fontWeight: '700',
    color: '#F2F3F5',
    letterSpacing: -0.5,
  },
  navRow: { flexDirection: 'row', gap: 8 },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekdayText: {
    width: '14.285%',
    textAlign: 'center',
    fontFamily: 'monospace',
    fontSize: 10.5,
    letterSpacing: 0.8,
    color: 'rgba(242, 243, 245, 0.42)',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: '14.285%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPill: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayRing: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.34)',
  },
  dayText: {
    fontSize: 14.5,
    fontWeight: '500',
    color: '#F2F3F5',
  },
  dayTextOut: {
    color: 'rgba(242, 243, 245, 0.24)',
  },
  dot: {
    position: 'absolute',
    bottom: 3,
    width: 4,
    height: 4,
    borderRadius: 999,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
  quickBtn: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  quickBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#F2F3F5',
  },
  doneBtn: {
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
    backgroundColor: '#F2F3F5',
  },
  doneBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#07080A',
  },
});
