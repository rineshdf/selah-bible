import { Chevron, GroupAction } from '@/components/Disclosure';
import { Segments } from '@/components/Motion';
import AsyncStorage from '@react-native-async-storage/async-storage';
import AppHeader from '@/components/AppHeader';
import { memo, useRef, useDeferredValue, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Alert,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Action, Sheet, kit, Glyph } from '@/components/FieldKit';
import { useFocusEffect, useRouter } from 'expo-router';

import { useAppTheme } from '@/constants/ThemeContext';
import type { AppTheme } from '@/constants/colors';
import {
  POPULAR_BIBLE_VERSIONS,
  filterVersions,
  groupVersionsByLanguage,
  getMergedCatalogVersions,
  type DownloadableVersion,
} from '@/constants/versionCatalog';

import {
  deleteBibleVersion,
  downloadBibleVersion,
  getActiveVersionId,
  getInstalledVersions,
  bibleStorage,
  removeBundledDuplicate,
  getVersionBooksManifest,
  normalizeVersionId,
  setActiveVersionId,
  TAMIL_BSI_ID,
  type BibleVersionMeta,
} from '@/db/bibleLoader';
import BackupCenter from '@/components/BackupCenter';
import { AppearanceSwitch } from '@/components/Appearance';
import { initStorageDirectories } from '@/db/storagePaths';
import { ScalePressable } from '@/components/ScalePressable';

type VersionRow =
  | {
      kind: 'section';
      key: string;
      label: string;
      allOpen: boolean;
      toggleAll: () => void;
    }
  | { kind: 'group'; key: string; label: string; count: number; groupKey: string }
  | { kind: 'installed-group'; key: string; label: string; count: number; groupKey: string }
  | { kind: 'installed'; key: string; meta: BibleVersionMeta; active: boolean }
  | { kind: 'version'; key: string; version: DownloadableVersion }
  | { kind: 'empty'; key: string; label: string };

/** Normalize `Tamil (தமிழ்)` -> `tamil` so one language is one group. */
function languageGroupKey(language: string | undefined): string {
  const base = (language ?? '').split('(')[0].trim();
  return (base || 'unknown').toLowerCase();
}

interface LibraryRowProps {
  item: VersionRow;
  styles: ReturnType<typeof makeStyles>;
  activeId: string;
  downloaded: Record<string, boolean>;
  percent?: number;
  expanded: boolean;
  onToggleGroup: (groupKey: string) => void;
  onToggleInstalledGroup: (groupKey: string) => void;
  onSwitch: (versionId: string) => void;
  onDelete: (meta: BibleVersionMeta) => void;
  onDownload: (version: DownloadableVersion) => void;
  /** Busy-button spinner/text accent from the active theme (primitive). */
  accent: string;
}

/**
 * Memoized library row: section heading, collapsible language header,
 * installed-version card or catalog card. Unchanged rows are skipped by the
 * FlatList whenever another row's download percent ticks.
 */
const LibraryRow = memo(function LibraryRow({
  item,
  styles,
  activeId,
  downloaded,
  percent,
  expanded,
  onToggleGroup,
  onToggleInstalledGroup,
  onSwitch,
  onDelete,
  onDownload,
  accent,
}: LibraryRowProps) {
  if (item.kind === 'section') {
    return (
      <View style={styles.sectionHeadingRow}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.sectionHeadingText}>
          {item.label}
        </Text>
        <GroupAction noun="versions" open={item.allOpen} toggle={item.toggleAll} />
      </View>
    );
  }
  if (item.kind === 'empty') {
    return <Text style={styles.emptyText}>{item.label}</Text>;
  }
  if (item.kind === 'installed-group') {
    const isCollapsed = !expanded;
    return (
      <ScalePressable
        style={styles.installedGroupHeader}
        onPress={() => onToggleInstalledGroup(item.groupKey)}
        accessibilityRole="button"
        accessibilityState={{ expanded: !isCollapsed }}
        accessibilityLabel={`${!isCollapsed ? 'Collapse' : 'Expand'} ${item.label}`}
      >
        <Text numberOfLines={1} style={styles.installedGroupTitle}>
          {item.label}
        </Text>
        {/* pointerEvents none: whole header row stays one tap target. */}
        <View style={styles.groupHeaderRight} pointerEvents="none">
          <View style={styles.installedGroupBadge}>
            <Text style={styles.installedGroupBadgeText}>{item.count}</Text>
          </View>
          <Chevron open={expanded} />
        </View>
      </ScalePressable>
    );
  }
  if (item.kind === 'group') {
    const isCollapsed = !expanded;
    return (
      <Pressable
        style={styles.languageHeader}
        onPress={() => onToggleGroup(item.groupKey)}
        accessibilityRole="button"
        accessibilityState={{ expanded: !isCollapsed }}
        accessibilityLabel={`${!isCollapsed ? 'Collapse' : 'Expand'} ${item.label}`}
      >
        <Text numberOfLines={1} style={styles.languageHeaderText}>
          {item.label}
        </Text>
        {/* pointerEvents none: whole header row stays one tap target. */}
        <View style={styles.groupHeaderRight} pointerEvents="none">
          <View style={styles.languageGroupBadge}>
            <Text style={styles.languageGroupBadgeText}>{item.count}</Text>
          </View>
          <View
            style={{
              width: 9,
              height: 9,
              marginHorizontal: 5,
              borderRightWidth: 1.8,
              borderBottomWidth: 1.8,
              borderColor: styles.languageGroupBadgeText.color,
              transform: [{ rotate: expanded ? '45deg' : '-45deg' }],
            }}
          />
        </View>
      </Pressable>
    );
  }

  if (item.kind === 'installed') {
    const { meta, active } = item;
    const isBundled = normalizeVersionId(meta.id) === TAMIL_BSI_ID;
    return (
      <View style={styles.versionCard}>
        <View style={styles.installedRow}>
          <View style={styles.installedInfo}>
            <Text style={styles.installedTitle}>{meta.name}</Text>
            <Text numberOfLines={1} style={styles.installedCode}>
              {meta.shortName}
              {isBundled ? ' · Included' : ''}
            </Text>
            <Text style={styles.installedCode}>
              {isBundled ? '66 books · 1,189 chapters' : (meta.coverage ?? 'Check in Storage')}
            </Text>
          </View>
          <View style={styles.installedActions}>
            {active ? (
              <View style={styles.activeChip}>
                <View accessible accessibilityLabel="Active">
                  <Glyph name="check" color={styles.activeChipText.color} size={24} active />
                </View>
              </View>
            ) : (
              <ScalePressable
                style={styles.useChip}
                onPress={() => onSwitch(meta.id)}
                accessibilityRole="button"
                accessibilityLabel={`Read with ${meta.shortName}`}
              >
                <Text style={styles.useChipText}>Use</Text>
              </ScalePressable>
            )}
            {!isBundled ? (
              <ScalePressable
                style={styles.deleteXButton}
                onPress={() => onDelete(meta)}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${meta.shortName}`}
              >
                <Glyph name="trash" color={styles.installedCode.color} size={18} />
              </ScalePressable>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  const version = item.version;
  const isActive = normalizeVersionId(activeId) === normalizeVersionId(version.id);
  const isDownloaded = downloaded[version.id] === true;

  return (
    <View style={styles.versionCard}>
      <View style={styles.versionHeader}>
        <View style={styles.versionMeta}>
          <Text style={styles.versionName}>{version.name}</Text>
          <Text style={styles.versionSub}>
            {version.languageName} · {version.shortName}
            {version.source === 'bundled' ? ' · Included' : ''}
          </Text>
        </View>
        {isActive ? <Text style={styles.activeBadgeText}>Active ✓</Text> : null}
      </View>
      {version.licenseName && (
        <Pressable
          accessibilityRole="link"
          onPress={() => {
            if (version.licenseUrl?.startsWith('https://'))
              void Linking.openURL(version.licenseUrl).catch(() => Alert.alert('Cannot open link'));
          }}
        >
          <Text style={[styles.versionSub, { textDecorationLine: 'underline', paddingVertical: 6 }]}>
            {version.licenseName}
          </Text>
        </Pressable>
      )}
      {percent !== undefined ? (
        <View style={styles.progressRow}>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${percent}%` }]} />
          </View>
          <Text style={styles.progressLabel}>{percent}%</Text>
        </View>
      ) : null}
      <View style={styles.actionRow}>
        {isDownloaded ? (
          <>
            {!isActive ? (
              <ScalePressable
                style={[styles.actionButton, styles.switchButton]}
                onPress={() => onSwitch(version.id)}
                accessibilityRole="button"
              >
                <Text style={styles.switchText}>Use this Bible</Text>
              </ScalePressable>
            ) : null}
            <Text style={styles.installedText}>On this device</Text>
          </>
        ) : (
          <ScalePressable
            style={[
              styles.actionButton,
              styles.downloadButton,
              percent !== undefined ? styles.buttonBusy : null,
            ]}
            onPress={() => onDownload(version)}
            disabled={percent !== undefined}
            accessibilityRole="button"
            accessibilityLabel={`Download ${version.shortName}`}
          >
            {percent !== undefined ? <ActivityIndicator size="small" color={accent} /> : null}
            <Text style={styles.downloadText}>
              {percent !== undefined ? 'Downloading…' : 'Download'}
            </Text>
          </ScalePressable>
        )}
      </View>
    </View>
  );
});

export default function BiblesScreen() {
  const list = useRef<FlatList<VersionRow>>(null);
  const [locked, setLocked] = useState(false);
  const downloads = useRef(new Set<string>());
  const { theme } = useAppTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [backupOpen, setBackupOpen] = useState(false);
  const router = useRouter();
  const [discover, setDiscover] = useState(false);
  const [storage, setStorage] = useState<Record<string, number> | null>(null);
  const [query, setQuery] = useState('');
  const [catalog, setCatalog] = useState<DownloadableVersion[]>([]);
  const [downloaded, setDownloaded] = useState<Record<string, boolean>>({});
  const [activeId, setActive] = useState('');
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [installedMetas, setInstalledMetas] = useState<BibleVersionMeta[]>([]);
  const [expandedAvailableLangs, setExpandedAvailableLangs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let live = true;
    getMergedCatalogVersions()
      .then((list) => {
        if (live) setCatalog(list);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    await initStorageDirectories();
    setActive(await getActiveVersionId());
    const metas = await getInstalledVersions();
    setInstalledMetas(metas);
    setDownloaded(Object.fromEntries(metas.map((m) => [m.id, true])));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  /** Popular catalog first, then the online catalog — deduped by version id. */
  const searchSource = useMemo<DownloadableVersion[]>(() => {
    const byId = new Map<string, DownloadableVersion>();
    for (const version of [...POPULAR_BIBLE_VERSIONS, ...catalog]) {
      const key = normalizeVersionId(version.id);
      if (!byId.has(key)) byId.set(key, version);
    }
    return [...byId.values()];
  }, [catalog]);

  // Expand/Collapse all for installed groups - toggles keys in the single
  // expandedAvailableLangs state object (true = expanded, false = collapsed).
  const expandAllInstalled = useCallback(() => {
    setExpandedAvailableLangs((previous) => {
      const next = { ...previous };
      for (const meta of installedMetas) {
        const key = `installed-group:${languageGroupKey(meta.language)}`;
        next[key] = true;
      }
      return next;
    });
  }, [installedMetas]);

  const collapseAllInstalled = useCallback(() => {
    setExpandedAvailableLangs((previous) => {
      const next = { ...previous };
      for (const meta of installedMetas) {
        const key = `installed-group:${languageGroupKey(meta.language)}`;
        next[key] = false;
      }
      return next;
    });
  }, [installedMetas]);

  const deferred = useDeferredValue(query.trim());
  const term = query.trim() ? deferred : '';
  // Prepare the small featured index once, independent of the active pane.
  const installedIds = useMemo(
    () => new Set(installedMetas.map((m) => normalizeVersionId(m.id))),
    [installedMetas],
  );
  const featured = useMemo(
    () =>
      groupVersionsByLanguage(
        POPULAR_BIBLE_VERSIONS.filter((v) => !installedIds.has(normalizeVersionId(v.id))),
      ),
    [installedIds],
  );
  const availableGroups = useMemo(
    () =>
      term
        ? groupVersionsByLanguage(
            filterVersions(term, searchSource).filter(
              (v) => !installedIds.has(normalizeVersionId(v.id)),
            ),
          )
        : featured,
    [term, searchSource, installedIds, featured],
  );
  const changeSearch = (text: string) => {
    setQuery(text);
    setExpandedAvailableLangs((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([k]) => k.startsWith('installed-group:'))),
    );
  };
  const setVisibleGroups = useCallback(
    (expanded: boolean) => {
      setExpandedAvailableLangs((prev) => {
        const next = { ...prev };
        for (const group of availableGroups) next[group.language.trim()] = expanded;
        return next;
      });
    },
    [availableGroups],
  );
  const expandAllAvailable = useCallback(() => setVisibleGroups(true), [setVisibleGroups]);
  const collapseAllAvailable = useCallback(() => setVisibleGroups(false), [setVisibleGroups]);

  const installedRows = useMemo<VersionRow[]>(() => {
    const rows: VersionRow[] = [];

    // Installed on Device section
    const installedGroups = new Map<string, { label: string; metas: BibleVersionMeta[] }>();
    for (const meta of installedMetas) {
      const key = languageGroupKey(meta.language);
      const group = installedGroups.get(key);
      if (group) {
        group.metas.push(meta);
      } else {
        installedGroups.set(key, { label: meta.language?.trim() || 'Unknown', metas: [meta] });
      }
    }
    const activeNormalized = normalizeVersionId(activeId);
    const activeMeta = installedMetas.find((meta) => normalizeVersionId(meta.id) === activeNormalized);
    const activeLanguageKey = languageGroupKey(activeMeta?.language?.trim() || 'Tamil');
    const orderedInstalledGroups = [...installedGroups.entries()].sort(([keyA], [keyB]) => {
      if (keyA === activeLanguageKey && keyB !== activeLanguageKey) return -1;
      if (keyB === activeLanguageKey && keyA !== activeLanguageKey) return 1;
      return keyA.localeCompare(keyB);
    });

    if (installedGroups.size > 1) {
      const allOpen = orderedInstalledGroups.every(
        ([key]) => expandedAvailableLangs['installed-group:' + key] !== false,
      );
      rows.push({
        kind: 'section',
        key: 'installed-section',
        label: `${installedGroups.size} languages`,
        allOpen,
        toggleAll: allOpen ? collapseAllInstalled : expandAllInstalled,
      });
    }
    if (installedMetas.length === 0) {
      rows.push({
        kind: 'empty',
        key: 'installed-empty',
        label: 'The Tamil BSI ships pre-installed with the app.',
      });
    } else {
      for (const [languageKey, group] of orderedInstalledGroups) {
        const groupKey = `installed-group:${languageKey}`;
        rows.push({
          kind: 'installed-group',
          key: groupKey,
          groupKey,
          label: group.label,
          count: group.metas.length,
        });
        const isCollapsed = installedGroups.size > 1 && expandedAvailableLangs[groupKey] === false;
        if (isCollapsed) continue;
        for (const meta of group.metas) {
          rows.push({
            kind: 'installed',
            key: `installed:${meta.id}`,
            meta,
            active: normalizeVersionId(meta.id) === activeNormalized,
          });
        }
      }
    }

    return installedGroups.size > 1
      ? rows
      : rows.filter((r) => r.kind !== 'section' && r.kind !== 'installed-group');
  }, [activeId, installedMetas, expandedAvailableLangs, collapseAllInstalled, expandAllInstalled]);
  const discoverRows = useMemo<VersionRow[]>(() => {
    const rows: VersionRow[] = [];
    const normalizedQuery = term;
    const isSearching = !!term;
    const activeNormalized = normalizeVersionId(activeId);
    if (isSearching) {
      for (const meta of installedMetas) {
        if (
          [meta.name, meta.shortName, meta.language, meta.id]
            .join(' ')
            .toLowerCase()
            .includes(normalizedQuery.toLowerCase())
        ) {
          rows.push({
            kind: 'installed',
            key: 'match:' + meta.id,
            meta,
            active: meta.id === activeNormalized,
          });
        }
      }
    }
    if (!availableGroups.length && rows.some((row) => row.kind === 'installed') && isSearching)
      return rows;
    if (availableGroups.length > 1) {
      const allOpen = availableGroups.every(
        (group) => expandedAvailableLangs[group.language.trim()] ?? isSearching,
      );
      rows.push({
        kind: 'section',
        key: 'available-section',
        label: `${availableGroups.length} languages`,
        allOpen,
        toggleAll: allOpen ? collapseAllAvailable : expandAllAvailable,
      });
    }
    if (availableGroups.length === 0 && !rows.some((row) => row.kind === 'installed')) {
      rows.push({
        kind: 'empty',
        key: 'available-empty',
        label: 'No other Bibles match your search.',
      });
    }
    for (const group of availableGroups) {
      const groupKey = group.language.trim();
      rows.push({
        kind: 'group',
        key: groupKey,
        groupKey,
        label: group.label,
        count: group.versions.length,
      });
      if (!(expandedAvailableLangs[groupKey] ?? isSearching)) continue;
      for (const version of group.versions) {
        rows.push({ kind: 'version', key: `${groupKey}:${version.id}`, version });
      }
    }
    return rows;
  }, [
    activeId,
    expandedAvailableLangs,
    installedMetas,
    term,
    availableGroups,
    expandAllAvailable,
    collapseAllAvailable,
  ]);

  const rows = discover || term ? discoverRows : installedRows;
  const handleDownload = useCallback(
    async (version: DownloadableVersion) => {
      if (downloads.current.has(version.id)) return;
      downloads.current.add(version.id);
      setProgress((previous) => ({ ...previous, [version.id]: 0 }));
      try {
        await downloadBibleVersion(version, (event) => {
          const percent = Math.floor(event.percent);
          setProgress((previous) =>
            (previous[version.id] ?? 0) >= percent ? previous : { ...previous, [version.id]: percent },
          );
        });
        // Flip the row's state immediately (no spinner flicker) while `refresh`
        // re-verifies the installed list from disk.
        setDownloaded((previous) => ({ ...previous, [version.id]: true }));
        await refresh();
        const manifest = await getVersionBooksManifest(version.id);
        if (manifest.some((b) => b.offlineChapters)) {
          setQuery('');
          setDiscover(false);
          setExpandedAvailableLangs({});
        } else
          Alert.alert(
            'Online access only',
            'Only the list of books was available. An internet connection is required for uncached chapters. Retry the download from Storage.',
          );
      } catch (error) {
        Alert.alert(
          'Download failed',
          error instanceof Error ? error.message : `Could not download ${version.shortName}.`,
        );
      } finally {
        downloads.current.delete(version.id);
        setProgress((previous) => {
          const next = { ...previous };
          delete next[version.id];
          return next;
        });
      }
    },
    [refresh],
  );

  const handleSwitch = useCallback(
    async (versionId: string) => {
      try {
        const manifest = await getVersionBooksManifest(versionId);
        if (!manifest.length) throw Error('Repair this version in Storage before opening it.');
        const saved = JSON.parse((await AsyncStorage.getItem('bible.reader.lastPosition')) || 'null');
        const hasChapter = manifest.some(
          (b) => b.bookId === saved?.bookId && b.availableChapters.includes(saved?.chapter),
        );
        const first = manifest[0];
        const start = first.availableChapters[0];
        const open = async () => {
          await setActiveVersionId(versionId);
          await AsyncStorage.setItem('@progress_selected_version', versionId);
          setActive(versionId);
          router.navigate({
            pathname: '/(tabs)',
            params: {
              jumpBook: String(hasChapter ? saved.bookId : first.bookId),
              jumpChapter: String(hasChapter ? saved.chapter : start),
              resumeVerse: String(hasChapter ? (saved.verse ?? 1) : 1),
              jumpKey: String(Date.now()),
            },
          });
        };
        if (saved && !hasChapter)
          Alert.alert('Passage unavailable', `Open ${first.nativeName} ${start} instead?`, [
            { text: 'Stay' },
            {
              text: 'Open',
              onPress: () => void open().catch(() => Alert.alert('Could not switch versions')),
            },
          ]);
        else await open();
      } catch (e) {
        Alert.alert('Version unavailable', e instanceof Error ? e.message : 'Check the download.');
      }
    },
    [router],
  );

  const inspect = async (meta: BibleVersionMeta) => {
    try {
      const books = await getVersionBooksManifest(meta.id);
      const offline = books.reduce((n, b) => n + b.offlineChapters, 0);
      const all = books.reduce((n, b) => n + b.availableChapters.length, 0);
      const source = searchSource.find((x) => x.id === meta.id);
      Alert.alert(
        meta.shortName,
        `${books.length} books, ${all} chapters. ${offline} chapters in the main file.${all > offline ? ' Other chapters may need internet.' : ''}`,
        [
          { text: 'Close' },
          ...(meta.id !== TAMIL_BSI_ID && source
            ? [
                {
                  text: 'Download again',
                  onPress: () => {
                    setStorage(null);
                    void handleDownload(source);
                  },
                },
              ]
            : []),
        ],
      );
    } catch {
      Alert.alert('Unable to check the saved version.');
    }
  };
  const handleDelete = useCallback(
    (meta: BibleVersionMeta) => {
      Alert.alert(
        'Delete Bible',
        `Remove the downloaded copy of “${meta.shortName}”? You can download it again anytime.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              void deleteBibleVersion(meta.id)
                .then(() => refresh())
                .catch((error: unknown) => {
                  Alert.alert(
                    'Delete failed',
                    error instanceof Error ? error.message : 'Could not delete this Bible.',
                  );
                });
            },
          },
        ],
      );
    },
    [refresh],
  );

  const toggleGroup = useCallback(
    (groupKey: string) => {
      setExpandedAvailableLangs((previous) => {
        const currentIsExpanded = previous[groupKey] ?? !!term;
        return { ...previous, [groupKey]: !currentIsExpanded };
      });
    },
    [term],
  );

  const toggleInstalledGroup = useCallback((groupKey: string) => {
    setExpandedAvailableLangs((previous) => {
      // Installed groups default to expanded too — respect that default.
      const currentIsExpanded = previous[groupKey] !== undefined ? previous[groupKey] : true;
      return { ...previous, [groupKey]: !currentIsExpanded };
    });
  }, []);

  /** Rows feed the memoized `LibraryRow`; every prop stays a stable ref. */
  const renderItem = useCallback(
    ({ item }: { item: VersionRow }) => (
      <LibraryRow
        item={item}
        styles={styles}
        activeId={activeId}
        downloaded={downloaded}
        percent={item.kind === 'version' ? progress[item.version.id] : undefined}
        expanded={
          item.kind === 'installed-group'
            ? expandedAvailableLangs[item.groupKey] !== false
            : item.kind === 'group'
              ? (expandedAvailableLangs[item.groupKey] ?? !!term)
              : false
        }
        onToggleGroup={toggleGroup}
        onToggleInstalledGroup={toggleInstalledGroup}
        onSwitch={handleSwitch}
        onDelete={handleDelete}
        onDownload={handleDownload}
        accent={theme.primaryForeground}
      />
    ),
    [
      activeId,
      downloaded,
      expandedAvailableLangs,
      term,
      handleDelete,
      handleDownload,
      handleSwitch,
      progress,
      styles,
      theme.primaryForeground,
      toggleGroup,
      toggleInstalledGroup,
    ],
  );

  /** Stable row keys across version/status changes. */
  const rowKey = useCallback((item: VersionRow) => item.key, []);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <AppHeader title="Library" right={<AppearanceSwitch />} />
      {storage && (
        <Sheet title="Bible storage" onClose={() => setStorage(null)}>
          <Text style={{ color: theme.textMuted, lineHeight: 20 }}>
            {(Object.values(storage).reduce((a, b) => a + b, 0) / 1048576).toFixed(1)} MB · Bibles and
            cache
          </Text>
          {installedMetas.map((meta) => (
            <Pressable
              key={meta.id}
              accessibilityRole="button"
              onPress={() => inspect(meta)}
              style={[kit.row, { minHeight: 50 }]}
            >
              <Text style={{ color: theme.text, flex: 1, fontSize: 16 }}>{meta.name}</Text>
              <Text style={{ color: theme.primary, fontWeight: '600' }}>
                {meta.id === TAMIL_BSI_ID && !storage[meta.id]
                  ? 'Built in'
                  : ((storage[meta.id] ?? 0) / 1048576).toFixed(1) + ' MB'}{' '}
                ›
              </Text>
            </Pressable>
          ))}
          {!!storage[TAMIL_BSI_ID] && (
            <Action
              label="Remove duplicate Tamil Bible"
              onPress={() =>
                Alert.alert(
                  'Remove old copy?',
                  'The included Bible stays available offline. Only an identical copy will be removed.',
                  [
                    { text: 'Cancel' },
                    {
                      text: 'Remove',
                      onPress: () =>
                        void removeBundledDuplicate()
                          .then(() => bibleStorage(installedMetas))
                          .then(setStorage)
                          .catch((e) => Alert.alert('File kept', e.message)),
                    },
                  ],
                )
              }
            />
          )}
          <Text style={{ color: theme.textMuted }}>
            Removing a Bible keeps your notes, progress and backups.
          </Text>
        </Sheet>
      )}
      <View
        pointerEvents={locked ? 'none' : 'auto'}
        style={{
          width: '100%',
          maxWidth: 820,
          alignSelf: 'center',
          paddingHorizontal: 18,
          marginBottom: 8,
        }}
      >
        <Segments
          labels={['My Bibles', 'Discover']}
          index={discover ? 1 : 0}
          onSelect={(i) => {
            Keyboard.dismiss();
            list.current?.scrollToOffset({ offset: 0, animated: false });
            if (query) changeSearch('');
            setBackupOpen(false);
            setDiscover(i === 1);
          }}
        />
      </View>
      <FlatList
        ref={list}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={rows}
        extraData={expandedAvailableLangs}
        keyExtractor={rowKey}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={9}
        maxToRenderPerBatch={6}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        ListHeaderComponent={
          <View style={styles.searchWrapper}>
            {!discover && (
              <View style={[kit.row, { marginBottom: 10, gap: 0 }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Backup and restore"
                  disabled={locked}
                  accessibilityState={{ expanded: backupOpen }}
                  onPress={() => {
                    Keyboard.dismiss();
                    setBackupOpen((v) => !v);
                  }}
                  style={[kit.row, { flex: 1, minHeight: 46, justifyContent: 'center' }]}
                >
                  <Glyph name="archive" size={20} color={theme.text} />
                  <Text style={{ color: theme.text, fontWeight: '600', fontSize: 15 }}>Backups</Text>
                  <Chevron open={backupOpen} />
                </Pressable>
                <View style={{ height: 18, width: 1, backgroundColor: theme.border }} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    void bibleStorage(installedMetas)
                      .then(setStorage)
                      .catch(() => Alert.alert('Cannot check storage'))
                  }
                  style={[kit.row, { flex: 1, minHeight: 46, justifyContent: 'center' }]}
                >
                  <Glyph name="library" size={20} color={theme.text} />
                  <Text style={{ color: theme.text, fontWeight: '600', fontSize: 15 }}>Storage</Text>
                </Pressable>
              </View>
            )}
            {backupOpen && !discover && (
              <BackupCenter
                onBusy={setLocked}
                onClose={() => setBackupOpen(false)}
                onRestored={() => void refresh()}
              />
            )}
            <View style={styles.searchInputRow}>
              <TextInput
                underlineColorAndroid="transparent"
                style={styles.searchInput}
                placeholder={
                  discover
                    ? `Search ${searchSource.length.toLocaleString()} versions`
                    : 'Search by language or version'
                }
                placeholderTextColor={theme.textMuted}
                value={query}
                onChangeText={changeSearch}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
              />
              {query.length > 0 ? (
                <Pressable
                  style={styles.searchClearBtn}
                  onPress={() => changeSearch('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.searchClearText}>✕</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={<Text style={styles.emptyText}>No Bibles match your search.</Text>}
        renderItem={renderItem}
      />
    </View>
  );
}

function makeStyles(theme: AppTheme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      width: '100%',
      maxWidth: 900,
      alignSelf: 'center',
      backgroundColor: theme.background,
    },
    list: { flex: 1 },
    listContent: {
      width: '100%',
      alignSelf: 'center',
      maxWidth: 820,
      paddingHorizontal: 18,
      paddingBottom: 32,
    },
    backupPill: {
      height: 36,
      paddingHorizontal: 12,
      borderRadius: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    backupPillText: { color: theme.primary, fontSize: 13, fontWeight: '700' },
    headerThemeToggle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    bibleLibraryHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      paddingHorizontal: 14,
      paddingTop: 8,
      paddingBottom: 12,
      backgroundColor: theme.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    bibleLibraryHeaderLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingRight: 6,
    },
    bibleLibraryHeaderActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexShrink: 0,
    },
    bibleLibraryHeaderTitleColumn: {
      flex: 1,
      flexDirection: 'column',
      justifyContent: 'center',
    },
    bibleLibraryHeaderMainTitle: {
      fontSize: 20,
      fontWeight: '800',
      color: theme.text,
      lineHeight: 27,
      includeFontPadding: false,
    },
    bibleLibraryHeaderSubtitle: {
      fontSize: 11.5,
      lineHeight: 16,
      fontWeight: '600',
      color: theme.subtext,
      marginTop: 4,
      includeFontPadding: false,
    },
    searchWrapper: { marginTop: 6 },
    searchInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surfaceMuted,
      borderRadius: 12,
      paddingHorizontal: 10,
      minHeight: 44,
    },
    searchInput: {
      flex: 1,
      color: theme.text,
      paddingVertical: 10,
      paddingHorizontal: 0,
      fontSize: 15,
    },
    searchClearBtn: {
      padding: 6,
      justifyContent: 'center',
      alignItems: 'center',
    },
    searchClearText: {
      color: theme.textMuted,
      fontSize: 14,
      fontWeight: '700',
    },
    sectionHeadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      marginTop: 10,
      minHeight: 44,
    },
    sectionHeadingText: {
      fontSize: 16,
      fontWeight: '600',
      color: theme.textMuted,
      flex: 1,
      includeFontPadding: false,
    },
    // FIX 1 — installed language group header with its count badge and chevron.
    installedGroupHeader: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      paddingHorizontal: 0,
      marginTop: 8,
      marginBottom: 6,
    },
    installedGroupTitle: {
      flex: 1,
      color: theme.text,
      fontSize: 17,
      fontWeight: '500',
      paddingVertical: 7,
    },
    groupHeaderRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexShrink: 0,
    },
    installedGroupBadge: { minWidth: 26, alignItems: 'flex-end', justifyContent: 'center' },
    installedGroupBadgeText: {
      color: theme.textMuted,
      fontSize: 15,
      fontWeight: '500',
      fontVariant: ['tabular-nums'],
    },
    languageHeader: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      paddingHorizontal: 0,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    languageHeaderText: {
      flex: 1,
      color: theme.text,
      fontSize: 17,
      fontWeight: '500',
      paddingVertical: 7,
    },
    languageGroupBadge: { minWidth: 26, alignItems: 'flex-end', justifyContent: 'center' },
    languageGroupBadgeText: {
      color: theme.textMuted,
      fontSize: 15,
      fontWeight: '500',
      fontVariant: ['tabular-nums'],
    },
    versionCard: {
      paddingVertical: 20,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      gap: 8,
    },
    // FIX 1 — installed card: text block left, action pills right.
    installedRow: { flexDirection: 'row', alignItems: 'center' },
    installedInfo: { flex: 1, paddingRight: 10, gap: 3 },
    installedTitle: { color: theme.text, fontSize: 16, fontWeight: '600', lineHeight: 21 },
    installedCode: { color: theme.textMuted, fontSize: 13, fontWeight: '600' },
    installedActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 8,
      flexShrink: 0,
    },
    activeChip: { paddingLeft: 8 },
    activeChipText: { color: theme.primary, fontSize: 13, fontWeight: '500' },
    versionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    versionMeta: { flex: 1, gap: 2 },
    useChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 12,
      paddingVertical: 5,
    },
    useChipText: { color: theme.primary, fontSize: 12, fontWeight: '700' },
    activeBadgeText: { color: '#16A34A', fontSize: 12, fontWeight: '700' },
    versionName: { color: theme.text, fontSize: 16, fontWeight: '600', lineHeight: 21 },
    versionSub: { color: theme.textMuted, fontSize: 13, flex: 1 },
    installedText: { color: '#16A34A', fontSize: 13, fontWeight: '700', alignSelf: 'center' },
    deleteXButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    deleteXText: { color: '#DC2626', fontSize: 14, fontWeight: '700', lineHeight: 16 },
    progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    progressTrack: {
      flex: 1,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.surfaceMuted,
      overflow: 'hidden',
    },
    progressFill: { height: 8, borderRadius: 4, backgroundColor: theme.primary },
    progressLabel: {
      width: 44,
      textAlign: 'right',
      color: theme.textMuted,
      fontSize: 12,
      fontVariant: ['tabular-nums'],
    },
    actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    actionButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 14,
      minHeight: 36,
    },
    buttonBusy: { opacity: 0.7 },
    downloadButton: { backgroundColor: theme.primary },
    downloadText: { color: theme.primaryForeground, fontWeight: '600', fontSize: 14 },
    switchButton: { backgroundColor: theme.surfaceMuted },
    switchText: { color: theme.primary, fontWeight: '600', fontSize: 14 },
    emptyText: { marginTop: 24, textAlign: 'center', color: theme.textMuted, fontSize: 14 },
  });
}
