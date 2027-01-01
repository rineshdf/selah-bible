import { useState, useMemo, useEffect, useCallback, useRef, memo } from 'react';
import { Text, TextInput, Alert, Pressable, SectionList, View, StyleSheet } from 'react-native';
import { Glyph, kit } from '@/components/FieldKit';
import SavedPassage from '@/components/SavedPassage';
import { scriptureFont } from '@/components/ScriptureLine';
import { isRtlVersionMeta } from '@/constants/books';
import { useFocusEffect } from 'expo-router';
import { useAppTheme } from '@/constants/ThemeContext';
import { tones, HIGHLIGHT_COLORS, getHighlightStyle } from '@/constants/colors';
import { deleteHighlight, getAllHighlights, type HighlightRow } from '@/db/database';
import {
  DEFAULT_TAMIL_BSI_META,
  TAMIL_BSI_ID,
  getInstalledVersions,
  getVersionBookNames,
  normalizeVersionId,
  type BibleVersionMeta,
} from '@/db/bibleLoader';
import { DEFAULT_VERSIONS, languageDisplayLabel } from '@/constants/versionCatalog';
import { BIBLE_BOOKS, getLocalizedBookName, type BookLanguageVersionMeta } from '@/constants/books';
import AppHeader from '@/components/AppHeader';
import PremiumCalendarModal, { todayIsoDate } from '@/components/PremiumCalendarModal';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'YYYY-MM-DD' minus/plus N days, keeping the same local calendar. */
function isoDateShifted(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map((part) => Number(part));
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Human header for a highlight day: "Today — Nov 3, 2026", etc. */
function dateHeaderLabel(isoDate: string): string {
  const today = todayIsoDate();
  const parts = isoDate.split('-');
  const monthIndex = Number(parts[1]) - 1;
  const formatted =
    monthIndex >= 0 && monthIndex <= 11
      ? `${MONTH_NAMES[monthIndex]} ${Number(parts[2])}, ${parts[0]}`
      : isoDate;
  if (isoDate === today) return `Today — ${formatted}`;
  if (isoDate === isoDateShifted(today, -1)) return `Yesterday — ${formatted}`;
  return formatted;
}

interface HighlightSection {
  key: string;
  title: string;
  data: { row: HighlightRow; serial: number }[];
  dateIso: string;
}

/** Group the (already newest-first) rows into contiguous date sections. */
function groupByDate(rows: HighlightRow[]): HighlightSection[] {
  const counters = new Map<string, number>();
  const sections: HighlightSection[] = [];
  for (const row of rows) {
    const next = (counters.get(row.created_date) ?? 0) + 1;
    counters.set(row.created_date, next);
    const last = sections[sections.length - 1];
    if (last && last.dateIso === row.created_date) {
      last.data.push({ row, serial: next });
    } else {
      sections.push({
        key: row.created_date,
        title: dateHeaderLabel(row.created_date),
        dateIso: row.created_date,
        data: [{ row, serial: next }],
      });
    }
  }
  return sections;
}

/**
 * `highlights.version_id` is an INTEGER column while version ids are strings
 * ('TAMIL_BSI', 'eng_kjv'...). Fold the string into a stable positive number
 * so highlights stay per-version without a schema change.
 */
function numericVersionId(versionId: string): number {
  let hash = 5381;
  for (let index = 0; index < versionId.length; index += 1) {
    hash = ((hash * 33) ^ versionId.charCodeAt(index)) >>> 0;
  }
  return hash % 2147483647 || 1;
}

/** Everything the pill / reader subtitle needs about one bible version. */
interface VersionIdentity {
  id: string;
  name: string;
  shortName: string;
  languageLabel: string;
  /** "Language • short name" — the per-card pill text. */
  pillLabel: string;
  /** "Language • full name" — the reader subtitle text. */
  fullLabel: string;
}

const FALLBACK_IDENTITY: VersionIdentity = {
  id: TAMIL_BSI_ID,
  name: DEFAULT_TAMIL_BSI_META.name,
  shortName: DEFAULT_TAMIL_BSI_META.shortName,
  languageLabel: DEFAULT_TAMIL_BSI_META.language,
  pillLabel: `${DEFAULT_TAMIL_BSI_META.language} • ${DEFAULT_TAMIL_BSI_META.shortName}`,
  fullLabel: `${DEFAULT_TAMIL_BSI_META.language} • ${DEFAULT_TAMIL_BSI_META.name}`,
};

/**
 * Last-resort identity: derive a clean label from the raw stored version key
 * instead of wrongly falling back to the Tamil BSI identity. Downloaded or
 * migrated rows still show their own version name this way.
 */
function identityFromRawKey(rawKey: string): VersionIdentity {
  const normalized = normalizeVersionId(rawKey) || rawKey;
  const humanized = rawKey.replace(/[\s_-]+/g, ' ').trim() || normalized;
  return {
    id: normalized,
    name: humanized,
    shortName: humanized,
    languageLabel: '',
    pillLabel: `— • ${humanized}`,
    fullLabel: humanized,
  };
}

const SavedRow = memo(function SavedRow({
  row,
  book,
  version,
  rtl,
  open,
  remove,
}: {
  row: HighlightRow;
  book: string;
  version: string;
  rtl: boolean;
  open: (row: HighlightRow) => void;
  remove: (row: HighlightRow) => void;
}) {
  const { theme: t } = useAppTheme();
  const color = getHighlightStyle(row.color_hex, t.isDark).borderColor;
  const reference = `${book} ${row.chapter}:${row.verse}`;
  return (
    <View
      style={{
        borderBottomColor: t.border,
        borderBottomWidth: StyleSheet.hairlineWidth,
        paddingTop: 18,
        paddingBottom: 7,
      }}
    >
      <Pressable
        onPress={() => open(row)}
        accessibilityRole="button"
        accessibilityLabel={`Read ${reference} with chapter access`}
        style={{ gap: 10 }}
      >
        <View style={kit.row}>
          <Glyph name="mark" color={color} size={18} active />
          <Text style={{ flex: 1, fontWeight: '700', color: t.text, fontSize: 18 }}>{reference}</Text>
          <Text style={{ fontWeight: '600', color, fontSize: 15 }}>Read</Text>
          <Glyph name="next" size={16} color={color} />
        </View>
        <Text
          numberOfLines={4}
          style={{
            color: t.text,
            fontSize: 19,
            fontFamily: scriptureFont,
            lineHeight: 30,
            textAlign: rtl ? 'right' : 'left',
            writingDirection: rtl ? 'rtl' : 'ltr',
          }}
        >
          {row.verse_text}
        </Text>
      </Pressable>
      <View style={[kit.row, { minHeight: 44 }]}>
        <Text style={{ flex: 1, color: t.textMuted, fontSize: 13 }} numberOfLines={1}>
          {version}
        </Text>
        <Pressable
          accessibilityLabel={`Delete highlight ${reference}`}
          accessibilityRole="button"
          style={[kit.tap, { alignItems: 'flex-end' }]}
          onPress={() => remove(row)}
        >
          <Glyph name="trash" size={18} color={t.textMuted} />
        </Pressable>
      </View>
    </View>
  );
});
export default function HighlightsScreen() {
  const { theme } = useAppTheme();
  const accent = tones(theme.isDark).red;
  const [highlights, setHighlights] = useState<HighlightRow[]>([]);
  const [installedMetas, setInstalledMetas] = useState<BibleVersionMeta[]>([]);
  const [query, setQuery] = useState('');
  const [filterColorHex, setFilterColorHex] = useState<string | null>(null);
  /** null = All Dates; otherwise a 'YYYY-MM-DD' filter. */
  const [filterDate, setFilterDate] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [contextHighlight, setContextHighlight] = useState<HighlightRow | null>(null);
  const reload = useCallback(() => {
    setHighlights(getAllHighlights());
    void getInstalledVersions()
      .then((metas) => setInstalledMetas(metas))
      .catch(() => undefined);
  }, []);

  // Re-read the table every time the tab regains focus (rows change when the
  // user highlights verses in the reader).
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  /**
   * Every identity the tab can resolve: on-device registry metas first, then
   * the bundled catalog entries so older numeric hashes still find a label.
   */
  const versionIdentities = useMemo<VersionIdentity[]>(() => {
    const identities: VersionIdentity[] = [];
    const pushIdentity = (id: string, name: string, shortName: string, languageLabel: string) => {
      const normalized = normalizeVersionId(id) || id;
      if (identities.some((identity) => identity.id === normalized)) return;
      identities.push({
        id: normalized,
        name,
        shortName,
        languageLabel,
        pillLabel: `${languageLabel || '—'} • ${shortName}`,
        fullLabel: `${languageLabel || '—'} • ${name}`,
      });
    };
    for (const meta of installedMetas) {
      pushIdentity(meta.id, meta.name, meta.shortName, meta.language);
    }
    for (const version of DEFAULT_VERSIONS) {
      pushIdentity(
        version.id,
        version.name,
        version.shortName,
        languageDisplayLabel(version.languageName, version.languageCode),
      );
    }
    return identities;
  }, [installedMetas]);

  /** Resolve a highlight row's version identity: version_key first, then the id hash. */
  const identityForRow = useCallback(
    (row: HighlightRow): VersionIdentity => {
      if (row.version_key) {
        const byKey = versionIdentities.find(
          (identity) => identity.id === normalizeVersionId(row.version_key),
        );
        if (byKey) return byKey;
        // The stored key is not one of the known versions — never brand it
        // "Tamil BSI"; derive its own label instead.
        return identityFromRawKey(row.version_key);
      }
      const byHash = versionIdentities.find(
        (identity) =>
          numericVersionId(identity.id) === row.version_id ||
          numericVersionId(identity.id.trim().toLowerCase()) === row.version_id,
      );
      return byHash ?? FALLBACK_IDENTITY;
    },
    [versionIdentities],
  );

  /**
   * Version id used for localized book names of one highlight row: the stored
   * `version_key` when present, otherwise the identity hash-matched registry
   * id, and finally the bundled Tamil BSI.
   */
  const resolveRowVersionId = useCallback(
    (row: HighlightRow): string => {
      if (row.version_key) {
        return normalizeVersionId(row.version_key) || row.version_key;
      }
      const byHash = versionIdentities.find(
        (identity) =>
          numericVersionId(identity.id) === row.version_id ||
          numericVersionId(identity.id.trim().toLowerCase()) === row.version_id,
      );
      return byHash?.id ?? TAMIL_BSI_ID;
    },
    [versionIdentities],
  );

  /** Native book-name maps per resolved version id ('eng_kjv' → {1: 'Genesis'}). */
  const [customBookNames, setCustomBookNames] = useState<Record<string, Record<number, string>>>({});
  /** De-dupes in-flight loads so re-renders never spawn an effect loop. */
  const pendingBookNamesRef = useRef(new Set<string>());

  /**
   * Load `getVersionBookNames` for every version referenced by the loaded
   * highlights (and by the open reader). Bundled Tamil BSI resolves to an
   * empty map — its names come from `@/constants/books` directly.
   */
  useEffect(() => {
    const wanted = new Set<string>();
    for (const row of highlights) wanted.add(resolveRowVersionId(row));
    if (contextHighlight) wanted.add(resolveRowVersionId(contextHighlight));
    const missing = [...wanted].filter(
      (id) => !(id in customBookNames) && !pendingBookNamesRef.current.has(id),
    );
    if (missing.length === 0) return;
    for (const id of missing) pendingBookNamesRef.current.add(id);
    let cancelled = false;
    void Promise.all(
      missing.map(async (id) => {
        try {
          return [id, await getVersionBookNames(id)] as const;
        } catch {
          return [id, {} as Record<number, string>] as const;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      setCustomBookNames((previous) => {
        const next = { ...previous };
        for (const [id, names] of entries) next[id] = names;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [contextHighlight, customBookNames, highlights, resolveRowVersionId]);

  /** Language metadata for `getLocalizedBookName` from registry / catalog. */
  const versionMetaForRow = useCallback(
    (versionId: string): BookLanguageVersionMeta => {
      const installed = installedMetas.find((meta) => meta.id === versionId);
      if (installed) {
        return { id: installed.id, language: installed.language, languageCode: installed.languageCode };
      }
      const catalog = DEFAULT_VERSIONS.find((item) => normalizeVersionId(item.id) === versionId);
      if (catalog) {
        return { id: versionId, language: catalog.languageName, languageCode: catalog.languageCode };
      }
      return { id: versionId, language: '' };
    },
    [installedMetas],
  );

  /**
   * Localized primary book name for a highlight row: the native name of the
   * row's own version language (Tamil → தமிழ், English → English, others →
   * the version JSON's native names or the built-in IRV dictionaries).
   */
  const localizedBookNameFor = useCallback(
    (row: HighlightRow | null): string => {
      if (!row) return '';
      const book = BIBLE_BOOKS[row.book_id - 1];
      if (!book) return row.book_name;
      const versionId = resolveRowVersionId(row);
      const localized = getLocalizedBookName(
        row.book_id,
        versionMetaForRow(versionId),
        customBookNames[versionId] ?? null,
      );
      return localized.primaryName || book.englishName;
    },
    [customBookNames, resolveRowVersionId, versionMetaForRow],
  );
  const filtered = useMemo(
    () =>
      highlights.filter(
        (row) =>
          [
            row.book_name,
            localizedBookNameFor(row),
            identityForRow(row).shortName,
            row.verse_text,
            `${row.chapter}:${row.verse}`,
          ]
            .join(' ')
            .toLowerCase()
            .includes(query.trim().toLowerCase()) &&
          (filterColorHex === null ||
            getHighlightStyle(row.color_hex, true).borderColor === filterColorHex) &&
          (filterDate === null || row.created_date === filterDate),
      ),
    [query, filterColorHex, filterDate, highlights, localizedBookNameFor, identityForRow],
  );

  const sections = useMemo(() => groupByDate(filtered), [filtered]);

  /**
   * Every highlight saved on the SAME date in the SAME chapter — used by the
   * full-chapter reader so all multi-verse highlights of that day render
   * together with the adaptive highlight style.
   */
  const contextChapterHighlights = useMemo(() => {
    const rows = new Map<number, HighlightRow>();
    if (!contextHighlight) return rows;
    for (const row of highlights) {
      if (
        resolveRowVersionId(row) === resolveRowVersionId(contextHighlight) &&
        row.book_id === contextHighlight.book_id &&
        row.chapter === contextHighlight.chapter &&
        row.created_date === contextHighlight.created_date
      ) {
        rows.set(row.verse, row);
      }
    }
    return rows;
  }, [contextHighlight, highlights, resolveRowVersionId]);
  const handleDelete = useCallback(
    (row: HighlightRow) => {
      Alert.alert('Delete highlight?', `${localizedBookNameFor(row)} ${row.chapter}:${row.verse}`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteHighlight(row.id);
            setHighlights((previous) => previous.filter((item) => item.id !== row.id));
          },
        },
      ]);
    },
    [localizedBookNameFor],
  );

  const close = useCallback(() => setContextHighlight(null), []);
  const selected = contextHighlight
    ? filtered.findIndex(
        (r) =>
          r.id === contextHighlight.id &&
          r.book_id === contextHighlight.book_id &&
          r.chapter === contextHighlight.chapter &&
          r.verse === contextHighlight.verse &&
          r.version_id === contextHighlight.version_id,
      )
    : -1;
  const current = filtered[selected];
  const hasFilter = !!(query || filterColorHex || filterDate);
  const rtlFor = (row: HighlightRow) => isRtlVersionMeta(versionMetaForRow(resolveRowVersionId(row)));
  const clear = () => {
    setQuery('');
    setFilterDate(null);
    setFilterColorHex(null);
  };
  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View
        accessibilityElementsHidden={!!current}
        importantForAccessibility={current ? 'no-hide-descendants' : 'auto'}
        style={{ flex: 1, width: '100%', maxWidth: 770, alignSelf: 'center' }}
      >
        <AppHeader
          title="Saved"
          right={
            <View style={kit.row}>
              <Glyph name="mark" color={accent} active size={19} />
              <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600' }}>
                {filtered.length} {filtered.length === 1 ? 'verse' : 'verses'}
              </Text>
            </View>
          }
        />
        <View
          style={[
            kit.row,
            {
              backgroundColor: theme.surfaceMuted,
              borderRadius: 18,
              paddingHorizontal: 13,
              marginHorizontal: 18,
            },
          ]}
        >
          <Glyph name="search" size={19} color={theme.textMuted} />
          <TextInput
            underlineColorAndroid="transparent"
            style={{ flex: 1, minHeight: 46, fontSize: 16, color: theme.text }}
            accessibilityLabel="Search saved verses"
            value={query}
            onChangeText={setQuery}
            placeholderTextColor={theme.textMuted}
            placeholder="Verse, book or translation"
          />
          {hasFilter && (
            <Pressable
              onPress={clear}
              style={{ height: 44, justifyContent: 'center' }}
              accessibilityLabel="Clear filters"
              accessibilityRole="button"
            >
              <Text style={{ color: theme.primary }}>Clear</Text>
            </Pressable>
          )}
        </View>
        <View
          style={[
            kit.row,
            {
              paddingHorizontal: 18,
              paddingVertical: 6,
              justifyContent: 'space-between',
              flexWrap: 'wrap',
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filter highlights by date"
            onPress={() => setCalendarOpen(true)}
            style={[kit.row, { minHeight: 44 }]}
          >
            <Glyph name="calendar" color={accent} size={19} />
            <Text style={{ color: theme.text, fontSize: 15, fontWeight: '500' }}>
              {filterDate ?? 'All dates'}
            </Text>
          </Pressable>
          {filterDate && (
            <Pressable
              onPress={() => setFilterDate(null)}
              accessibilityRole="button"
              accessibilityLabel="Show all dates"
              style={kit.tap}
            >
              <Glyph name="close" color={theme.textMuted} size={18} />
            </Pressable>
          )}
          <View style={{ flexDirection: 'row' }}>
            {HIGHLIGHT_COLORS.map((c) => {
              const key = getHighlightStyle(c.hex, true).borderColor,
                active = key === filterColorHex;
              return (
                <Pressable
                  key={c.key}
                  onPress={() => setFilterColorHex(active ? null : key)}
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Filter by ${c.englishName} highlights`}
                  accessibilityRole="button"
                  style={[kit.tap, { width: 36 }]}
                >
                  <View
                    style={{
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: theme.isDark ? key : c.hex,
                      width: active ? 27 : 19,
                      height: active ? 27 : 19,
                      borderRadius: 16,
                    }}
                  >
                    {active && <Glyph name="check" color="#101018" size={16} active />}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
        <SectionList
          sections={sections}
          keyExtractor={(item) => String(item.row.id)}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 30 }}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => (
            <View style={[kit.row, { marginTop: 16, marginBottom: 3 }]}>
              <Text style={{ color: theme.textMuted, fontWeight: '600', fontSize: 14 }}>
                {section.title}
              </Text>
              <View
                style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.border, flex: 1 }}
              />
            </View>
          )}
          renderItem={({ item: { row } }) => (
            <SavedRow
              row={row}
              book={localizedBookNameFor(row)}
              version={identityForRow(row).pillLabel}
              rtl={rtlFor(row)}
              open={setContextHighlight}
              remove={handleDelete}
            />
          )}
          ListEmptyComponent={
            <View style={{ paddingTop: 54, paddingHorizontal: 16, alignItems: 'center', gap: 12 }}>
              <Glyph name="mark" size={48} color={accent} />
              <Text style={{ color: theme.text, fontSize: 23, fontWeight: '600', textAlign: 'center' }}>
                {hasFilter ? 'No matching verses' : 'Save a verse'}
              </Text>
              <Text style={[kit.body, { color: theme.textMuted, textAlign: 'center', maxWidth: 290 }]}>
                {hasFilter
                  ? 'Clear your filters to see all saved verses.'
                  : 'Choose a highlight color in Read to save a verse.'}
              </Text>
            </View>
          }
        />
      </View>
      {current && (
        <SavedPassage
          key={`${resolveRowVersionId(current)}:${current.book_id}:${current.chapter}`}
          row={current}
          close={close}
          book={localizedBookNameFor(current)}
          label={identityForRow(current).shortName}
          versionId={resolveRowVersionId(current)}
          rtl={rtlFor(current)}
          marks={contextChapterHighlights}
          position={`${selected + 1} of ${filtered.length}`}
          previous={selected > 0 ? () => setContextHighlight(filtered[selected - 1]) : undefined}
          next={
            selected < filtered.length - 1
              ? () => setContextHighlight(filtered[selected + 1])
              : undefined
          }
        />
      )}
      <PremiumCalendarModal
        visible={calendarOpen}
        selectedDate={filterDate ?? todayIsoDate()}
        onSelectDate={setFilterDate}
        onClose={() => setCalendarOpen(false)}
        markedDates={highlights.map((row) => row.created_date)}
        title="Filter by date"
      />
    </View>
  );
}
