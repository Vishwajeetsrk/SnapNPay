import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { DEFAULT_MOBILE_THEME as T } from '../constants/theme';

export interface DropdownOptionItem {
  value: string;
  displayLabel: string;
}

export function splitMultiValuesMobile(raw: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      const t = buf.trim();
      if (t) parts.push(t);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const last = buf.trim();
  if (last) parts.push(last);
  return parts;
}

export function resolveCanonicalMobileProject(raw: string, opts: Array<{ value: string }>): string {
  const clean = String(raw || '').trim();
  if (!clean || /^https?:\/\//i.test(clean) || /Dec 2026|2026|GMT|Standard Time|\d{4}-\d{2}-\d{2}/i.test(clean)) return '';
  if (!opts || opts.length === 0) return clean;
  const exact = opts.find((o) => o.value === clean);
  if (exact) return exact.value;
  const lower = clean.toLowerCase();
  const ci = opts.find((o) => o.value.toLowerCase() === lower);
  if (ci) return ci.value;
  const pref = opts.filter((o) => o.value.toLowerCase().startsWith(`${lower} (`));
  if (pref.length === 1) return pref[0].value;
  return clean;
}

export function buildMobileFieldOptionMap(
  lists: Array<{ field: string; value: string; displayLabel?: string; active?: boolean }> = []
): Record<string, DropdownOptionItem[]> {
  const map: Record<string, DropdownOptionItem[]> = {};
  for (const item of lists) {
    if (item.active === false) continue;
    const f = String(item.field || '').trim();
    const val = String(item.value || '').trim();
    if (!f || !val) continue;
    if (!map[f]) map[f] = [];
    map[f].push({ value: val, displayLabel: String(item.displayLabel || val).trim() || val });
  }
  return map;
}

export function getOptionsForFieldMobile(
  byFieldMap: Record<string, DropdownOptionItem[]>,
  fieldName: string
): DropdownOptionItem[] {
  const target = String(fieldName || '').trim().toLowerCase();

  if (byFieldMap) {
    if (Array.isArray(byFieldMap[fieldName]) && byFieldMap[fieldName].length > 0) {
      return byFieldMap[fieldName];
    }
    const norm = (s: string) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
    const targetNorm = norm(fieldName);
    const aliasGroup =
      targetNorm.includes('cci')
        ? ['cciname', 'nameofcci', 'cci', 'ccis']
        : targetNorm.includes('type') || targetNorm.includes('expense')
          ? ['typeofexpense', 'expensetype', 'type']
          : targetNorm.includes('transport')
            ? ['modeoftransport', 'transport', 'transportmode']
            : targetNorm.includes('project')
              ? ['projectadmin', 'project']
              : [targetNorm];
    for (const k of Object.keys(byFieldMap)) {
      if (
        (k.trim().toLowerCase() === target || aliasGroup.includes(norm(k))) &&
        Array.isArray(byFieldMap[k]) &&
        byFieldMap[k].length > 0
      ) {
        return byFieldMap[k];
      }
    }
  }

  if (target.includes('type') || target.includes('expense')) {
    return [
      { value: 'Accommodation', displayLabel: 'Accommodation' },
      { value: 'Food Allowance', displayLabel: 'Food Allowance' },
      { value: 'Intercity Travel', displayLabel: 'Intercity Travel' },
      { value: 'Intracity Travel', displayLabel: 'Intracity Travel' },
      { value: 'Worshop / Trainings', displayLabel: 'Worshop / Trainings' },
    ];
  }
  if (target.includes('project')) {
    return [
      { value: 'CAP (all direct & indirect CAP expenses)', displayLabel: 'CAP (all direct & indirect CAP expenses)' },
      { value: 'Project Ops (Scholastic, Financial Aid, Ops Lite)', displayLabel: 'Project Ops (Scholastic, Financial Aid, Ops Lite)' },
      { value: "COO's Office (Office Admin, Finance, Facilities)", displayLabel: "COO's Office (Office Admin, Finance, Facilities)" },
      { value: 'Fundraising & Partnerships', displayLabel: 'Fundraising & Partnerships' },
    ];
  }
  if (target.includes('location')) {
    return [
      { value: 'BLR', displayLabel: 'BLR' },
      { value: 'CHN', displayLabel: 'CHN' },
      { value: 'COK', displayLabel: 'COK' },
      { value: 'DEL', displayLabel: 'DEL' },
      { value: 'HYD', displayLabel: 'HYD' },
      { value: 'KOL', displayLabel: 'KOL' },
      { value: 'MUM', displayLabel: 'MUM' },
    ];
  }
  if (target.includes('transport')) {
    return [
      { value: 'App-based', displayLabel: 'App-based' },
      { value: 'Local', displayLabel: 'Local' },
      { value: 'Scooter', displayLabel: 'Scooter' },
    ];
  }
  if (target.includes('cci')) {
    const defaultCcis = [
      'Aarons Nest',
      'Ashwasa Bhavan',
      'Auxillium Navajeevana Society',
      'BETHEL MISSION TRUST',
      'BLR Office',
      'Beth Abi',
      'CARMIT Childrens Home',
      'CHILD',
      'Children of Deccan Foundation',
      'DBAI Bosco Illam',
      'DBAI Bosco Illam Boys',
      'Day Spring Centre',
      'Don Bosco Anbu Illam',
      'Don Bosco Girls',
      'Don Bosco Sneha Bhavan',
      'Don Bosco Welfare Centre Society',
      'Home of Faith Charitable Trust',
      'Jeevidham Trust',
      'MS ADHARANE CHARITABLE TRUST CHILDRENS HOME',
      'Makkala Jeevodhaya',
      'Megha Foundation',
      'Pragathi Balabhavan',
      'Preshithalaya Boys Home',
      'RIVER OF LIFE CHARITABLE TRUST',
      'Refuge Foundation',
      'SEVA CHAKKARA SAMAJAM BOYS',
      'SEVA CHAKKARA SAMAJAM GIRLS',
      'Shaun care foundation',
      'Sri Adharsha Foundation',
      'St Annes prem Nivas home for the street',
      'Surabhi Samruddi Girls Home',
      'Udhayavasal Boys Home',
    ];
    return defaultCcis.map((name) => ({ value: name, displayLabel: name }));
  }
  return [];
}

export function SearchableDropdownField({
  label,
  options,
  value,
  placeholder,
  required,
  multiSelect,
  hideLabel = false,
  compact = false,
  onSelect,
}: {
  label: string;
  options: DropdownOptionItem[];
  value: string;
  recentValues?: string[];
  placeholder: string;
  required?: boolean;
  multiSelect?: boolean;
  hideLabel?: boolean;
  compact?: boolean;
  onSelect: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  // Include current stored value even if legacy/custom so user can still see it selected
  const mergedOptions = useMemo(() => {
    const cleanVal = String(value || '').trim();
    if (!cleanVal || multiSelect) return options;
    const exists = options.some((o) => o.value.toLowerCase() === cleanVal.toLowerCase());
    if (exists) return options;
    return [{ value: cleanVal, displayLabel: cleanVal }, ...options];
  }, [options, value, multiSelect]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return mergedOptions;
    return mergedOptions.filter((o) => `${o.value} ${o.displayLabel}`.toLowerCase().includes(q));
  }, [mergedOptions, search]);

  const selectedList = useMemo(() => {
    const clean = value.trim();
    if (!clean) return [];
    if (!multiSelect) return [clean];
    if (mergedOptions.some((o) => o.value === clean)) return [clean];
    return splitMultiValuesMobile(clean);
  }, [value, multiSelect, mergedOptions]);

  const selectedSet = useMemo(() => new Set(selectedList.map((s) => s.toLowerCase())), [selectedList]);

  function handleOptionTap(optVal: string) {
    if (!multiSelect) {
      onSelect(optVal);
      setSearch('');
      setOpen(false);
      return;
    }
    const lower = optVal.toLowerCase();
    const exists = selectedList.some((x) => x.toLowerCase() === lower);
    const next = exists ? selectedList.filter((x) => x.toLowerCase() !== lower) : [...selectedList, optVal];
    onSelect(next.join(', '));
  }

  const activeObj = !multiSelect ? mergedOptions.find((o) => o.value.toLowerCase() === value.trim().toLowerCase()) : undefined;

  return (
    <View>
      {!hideLabel ? (
        <Text style={compact ? styles.labelCompact : styles.label}>
          {label} {required ? '*' : '(Optional)'}
          {multiSelect ? ' • Multiple allowed' : ''}
        </Text>
      ) : null}

      <Pressable onPress={() => setOpen(true)} style={[styles.dropdownTrigger, compact && styles.dropdownTriggerCompact]}>
        <Text style={[styles.dropdownText, compact && { fontSize: 14 }, !value && { color: T.muted }]} numberOfLines={2}>
          {activeObj?.displayLabel || value || placeholder}
        </Text>
        <Ionicons name="chevron-down-outline" size={18} color={T.primary} />
      </Pressable>

      {value && (!required || multiSelect) && !compact ? (
        <View style={{ flexDirection: 'row', marginTop: 8 }}>
          <Pressable onPress={() => onSelect('')} style={styles.chip}>
            <Text style={styles.chipText}>{multiSelect ? 'Clear All' : 'Clear Selection'}</Text>
          </Pressable>
        </View>
      ) : null}

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>Select {label}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(!required || multiSelect) && value ? (
                  <Pressable
                    onPress={() => {
                      onSelect('');
                      if (!multiSelect) setOpen(false);
                    }}
                    style={[styles.smallBtn, { backgroundColor: '#fff', borderWidth: 1, borderColor: T.border }]}
                  >
                    <Text style={[styles.smallBtnText, { color: T.deepGreen }]}>Clear</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => setOpen(false)} style={styles.smallBtn}>
                  <Text style={styles.smallBtnText}>Done</Text>
                </Pressable>
              </View>
            </View>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={`Search ${mergedOptions.length} options…`}
              style={styles.searchInput}
            />
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.value}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              style={{ maxHeight: 360 }}
              ListEmptyComponent={
                <View style={{ padding: 18, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13.5, color: T.muted }}>No options match &quot;{search}&quot;.</Text>
                </View>
              }
              renderItem={({ item }) => {
                const selected = selectedSet.has(item.value.toLowerCase());
                return (
                  <Pressable
                    onPress={() => handleOptionTap(item.value)}
                    style={[styles.modalRow, selected && { backgroundColor: '#EAEFF6' }]}
                  >
                    <Text style={[styles.modalRowText, selected && { color: T.primary, fontWeight: '800' }]}>
                      {item.displayLabel || item.value}
                    </Text>
                    {multiSelect ? (
                      <Ionicons
                        name={selected ? 'checkbox' : 'square-outline'}
                        size={20}
                        color={selected ? T.primary : T.muted}
                      />
                    ) : selected ? (
                      <Ionicons name="checkmark-circle" size={18} color={T.primary} />
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13.5, fontWeight: '700', color: T.secondary, marginBottom: 8 },
  labelCompact: { fontSize: 12, fontWeight: '700', color: T.deepGreen, marginBottom: 4 },
  dropdownTrigger: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dropdownTriggerCompact: {
    minHeight: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  dropdownText: { fontSize: 15, fontWeight: '600', color: T.text, flex: 1 },
  chip: {
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  chipText: { fontSize: 13.5, fontWeight: '600', color: T.deepGreen },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, maxHeight: '82%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: T.deepGreen, flex: 1 },
  smallBtn: {
    backgroundColor: T.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  searchInput: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    fontSize: 14.5,
    color: T.text,
    marginBottom: 10,
  },
  modalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  modalRowText: { fontSize: 15, color: T.text, flex: 1 },
});
