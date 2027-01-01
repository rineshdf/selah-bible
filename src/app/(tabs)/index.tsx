import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useMotion, follow, SelectionLine, Palette } from '@/components/Motion';
import { tones } from '@/constants/colors';
import PassageSheet, { type JumpStep } from '@/components/PassageSheet';
import { Action, Sheet, Glyph, kit } from '@/components/FieldKit';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  Alert,
  View,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/constants/ThemeContext';
import { HIGHLIGHT_COLORS, type AppTheme } from '@/constants/colors';
import {
  BIBLE_BOOKS,
  getBookById,
  getLocalizedBookName,
  isRtlVersionMeta,
  type BookLanguageVersionMeta,
  type VersionBookMeta,
} from '@/constants/books';
import { VerseRow, scriptureFont } from '@/components/ScriptureLine';
import { ScalePressable } from '@/components/ScalePressable';
import { AppearanceChoices } from '@/components/Appearance';
import SelahAppIconSvg from '@/components/SelahAppIconSvg';
import {
  DEFAULT_TAMIL_BSI_META,
  ensureDefaultTamilBsiInstalled,
  getActiveVersionId,
  getInstalledVersions,
  getVersionBookNames,
  getVersionBooksById,
  getVersionBooksManifest,
  isBundledVersionId,
  isTamilBsiDiskReady,
  loadChapterVerses,
  normalizeVersionId,
  setActiveVersionId,
  TAMIL_BSI_ID,
  type BibleVersionMeta,
  type ChapterVerse,
  type VersionBookManifestEntry,
} from '@/db/bibleLoader';
import {
  editHighlights,
  getChapterReadState,
  getHighlightsForPassage,
  markVersesRead,
  toggleChapterRead,
  unmarkVersesRead,
  notifyProgressUpdated,
  type ChapterReadState,
  type HighlightRow,
} from '@/db/database';

const LAST_POSITION_KEY = 'bible.reader.lastPosition';
const FIRST_BOOK_ID = 1;

const INITIAL_BOOK_ID = 1;
const INITIAL_CHAPTER = 1;
const CHAPTER_VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 30 };

/** Device-local day, 'YYYY-MM-DD' (matches the DB date format). */
function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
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

/** Router params can arrive as string | string[]; normalize to one string. */
function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

const NO_READ_STATE: ChapterReadState = { isChapterRead: false, readVerses: [] };

export default function BibleReaderScreen() {
  const motion = useMotion();
  const { theme } = useAppTheme();

  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [step, setStep] = useState<JumpStep | null>(null);
  const [fontSize, setFontSize] = useState(19);
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [typeOpen, setTypeOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  /**
   * Guaranteed top inset for every full-screen <Modal> header. Android
   * edge-to-edge renders modal windows behind the status bar and camera
   * cutout, so `insets.top` alone is not enough: take the platform status bar
   * height too and enforce a 36px floor so the ✕ Close, book titles, and
   * `< Back` buttons always sit safely below the clock, center cutout, and
   * battery icon.
   */
  const topModalInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight ?? 36) : 0,
    36,
  );

  // -----------------------------------------------------------------------
  // Read the built-in text directly. Only invoke recovery if validation fails.
  // -----------------------------------------------------------------------
  const [setupState, setSetupState] = useState<'checking' | 'running' | 'ready' | 'error'>('checking');
  const [setupPct, setSetupPct] = useState(0);
  const [setupError, setSetupError] = useState<string | null>(null);

  const runSetup = useCallback(() => {
    setSetupState('running');
    setSetupError(null);
    setSetupPct(0);
    void ensureDefaultTamilBsiInstalled((pct) => {
      setSetupPct(Math.min(100, Math.max(0, Math.round(pct))));
    })
      .then(() => setSetupState('ready'))
      .catch((error: unknown) => {
        setSetupError(
          error instanceof Error
            ? error.message
            : 'Could not finish setting up the Tamil BSI Bible. Check your connection and retry.',
        );
        setSetupState('error');
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const ready = await isTamilBsiDiskReady();
      if (cancelled) return;
      if (ready) {
        setSetupState('ready');
        return;
      }
      runSetup();
    })();
    return () => {
      cancelled = true;
    };
  }, [runSetup]);

  const [versionId, setVersionId] = useState(TAMIL_BSI_ID);
  const [bookId, setBookId] = useState(INITIAL_BOOK_ID);
  const [chapter, setChapter] = useState(INITIAL_CHAPTER);
  const [verses, setVerses] = useState<ChapterVerse[]>([]);
  const loadedPassage = useRef('');
  /**
   * FIX 3: dedicated chapter-load flag. It flips true the moment the reader's
   * coordinates change and only flips false when verses (or a hard error)
   * land, so the "Chapter unavailable" card can never flash mid-load or
   * mid-redirect.
   */
  const [isLoadingChapter, setIsLoadingChapter] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [highlights, setHighlights] = useState<HighlightRow[]>([]);
  const [readState, setReadState] = useState<ChapterReadState>(NO_READ_STATE);
  /** First verse visible in the list — the live "reading position". */
  const [currentVisibleVerse, setCurrentVisibleVerse] = useState(1);
  const [selectedVerses, setSelectedVerses] = useState<number[]>([]);
  /** Bumped on every tab focus so returning from Bibles refreshes chapter data. */
  const [refreshTick, setRefreshTick] = useState(0);
  /** Quick version switcher (top-left pill): every version on this device. */
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [installedVersions, setInstalledVersions] = useState<BibleVersionMeta[]>([]);
  /**
   * FIX 6 — verse to land on after a version switch completes. Set by the
   * switch flow (current visible verse for a normal switch, 1 for the
   * "chapter not in version" redirect); scrolled to once the chapter loads.
   */
  const [pendingTargetVerse, setPendingTargetVerse] = useState<number | null>(null);
  /**
   * Task 4 — mirrors `currentVisibleVerse` so the version-switch flow can
   * capture the restore target synchronously, even mid-viewability callback.
   */
  const currentVisibleVerseRef = useRef(1);
  const savePosition = useRef<((verse: number) => void) | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    currentVisibleVerseRef.current = currentVisibleVerse;
  }, [currentVisibleVerse]);
  /**
   * Task 4 — restore lock: while a version-switch restore is aligning the
   * list, the viewability handler must not fight the programmatic scrolls.
   */
  const isRestoringVersePositionRef = useRef(false);
  /** Ref twin of `pendingTargetVerse` so the alignment passes read the
   * target without depending on effect closure timing. */
  const pendingTargetVerseRef = useRef<number | null>(null);
  /**
   * FIX 6 — a version switch onto a book/chapter the target version does not
   * carry. The reader asks first instead of erroring: continue on the current
   * version, or switch and jump to the target version's first book.
   */
  const [pendingVersionSwitch, setPendingVersionSwitch] = useState<{
    targetVersionId: string;
    targetShortName: string;
    currentShortName: string;
  } | null>(null);

  /**
   * FIX 3: request id for in-flight chapter loads. Each coordinate change
   * bumps it; a stale response whose id no longer matches is dropped.
   */
  const loadRequestIdRef = useRef(0);
  const switchRequest = useRef(0);
  const listRef = useRef<FlatList<ChapterVerse> | null>(null);
  /**
   * FIX 4 — the active version's real book manifest (canonical ids, the
   * version's own native names, true chapter counts). `null` while loading;
   * `[]` when the version has no readable local file. Pickers never fall back
   * to the canonical 66-book fillers.
   *
   * Stored together with its version id so switching versions can never show
   * the previous version's books for even one frame.
   */
  const [versionManifestState, setVersionManifestState] = useState<{
    versionId: string;
    books: VersionBookManifestEntry[];
  } | null>(null);
  const versionManifest = useMemo(
    () =>
      versionManifestState && versionManifestState.versionId === normalizeVersionId(versionId)
        ? versionManifestState.books
        : null,
    [versionId, versionManifestState],
  );
  const currentBook = getBookById(bookId) ?? BIBLE_BOOKS[0];

  /** Active version metadata + language + native book names (per version). */
  const activeMeta = useMemo(() => {
    const id = normalizeVersionId(versionId);
    return (
      installedVersions.find((entry) => entry.id === id) ??
      (isBundledVersionId(id) ? DEFAULT_TAMIL_BSI_META : undefined)
    );
  }, [installedVersions, versionId]);

  const bookNamesMeta = useMemo<BookLanguageVersionMeta>(
    () => ({
      id: normalizeVersionId(versionId),
      language: activeMeta?.language ?? '',
      languageCode: activeMeta?.languageCode ?? '',
    }),
    [activeMeta, versionId],
  );

  /** Hebrew codices (WLC / Aleppo / Modern) read Right-to-Left automatically. */
  const activeVersionIsRtl = useMemo(
    () =>
      isRtlVersionMeta({
        id: versionId,
        language: activeMeta?.language ?? '',
        languageCode: activeMeta?.languageCode ?? '',
      }),
    [activeMeta?.language, activeMeta?.languageCode, versionId],
  );

  const [customBookNames, setCustomBookNames] = useState<Record<number, string>>({});
  useEffect(() => {
    let cancelled = false;
    void getVersionBookNames(versionId).then((names) => {
      if (!cancelled) setCustomBookNames(names);
    });
    return () => {
      cancelled = true;
    };
  }, [versionId]);

  /**
   * Version books keyed by canonical id with USFM-derived native/common names.
   * Feeds `getLocalizedBookName` so book names come from the version's own
   * JSON even when the file's array order differs from the canonical grid.
   */
  const [versionBooksById, setVersionBooksById] = useState<Record<number, VersionBookMeta>>({});
  useEffect(() => {
    let cancelled = false;
    void getVersionBooksById(versionId).then((lookup) => {
      if (!cancelled) setVersionBooksById(lookup);
    });
    return () => {
      cancelled = true;
    };
  }, [versionId]);

  // FIX 4 — load the version's true manifest. Only books the version
  // actually carries come back (BTD → the four Gospels), with the version's
  // own names and real chapter counts.
  useEffect(() => {
    let cancelled = false;
    const normalized = normalizeVersionId(versionId);
    void getVersionBooksManifest(normalized).then((manifest) => {
      if (!cancelled) setVersionManifestState({ versionId: normalized, books: manifest });
    });
    return () => {
      cancelled = true;
    };
  }, [versionId, refreshTick]);

  /** Localized resolver for THIS active version (primary/secondary names). */
  const localizedBook = useCallback(
    (id: number) => getLocalizedBookName(id, bookNamesMeta, customBookNames, versionBooksById),
    [bookNamesMeta, customBookNames, versionBooksById],
  );

  const activeBookNames = localizedBook(bookId);
  const primaryBookName = activeBookNames.primaryName;
  const secondaryBookName = activeBookNames.secondaryName;

  /** Top-left pill: `{LanguageName} • {VersionShortName} ▾`, e.g. `Tamil • BSI ▾`. */
  const activeShortName = useMemo(() => {
    const id = normalizeVersionId(versionId);
    const meta = installedVersions.find((entry) => (entry.id ?? '') === id || entry.id === versionId);
    if (meta) return meta.shortName;
    if (isBundledVersionId(id)) return DEFAULT_TAMIL_BSI_META.shortName;
    return id;
  }, [installedVersions, versionId]);

  const activeLanguageName = useMemo(() => {
    const raw = activeMeta?.language || (isBundledVersionId(versionId) ? 'Tamil' : '');
    const base = raw.split('(')[0]?.trim() || raw.trim();
    return base.split(/\s+/)[0] || 'Tamil';
  }, [activeMeta?.language, versionId]);

  const versionBadgeLabel = `${activeLanguageName} • ${activeShortName} ▾`;

  // -----------------------------------------------------------------------
  // Jump support: the Highlights tab navigates here with jumpBook /
  // jumpChapter / jumpVerse query params; consume them once and open the
  // passage with the verse selected so the highlight bar is shown.
  // -----------------------------------------------------------------------
  const jumpParams = useLocalSearchParams<{
    jumpBook?: string;
    jumpChapter?: string;
    jumpVerse?: string;
    resumeVerse?: string;
    jumpKey?: string;
  }>();
  const handledJumpKeyRef = useRef('');
  const [pendingJumpVerse, setPendingJumpVerse] = useState<number | null>(null);

  useEffect(() => {
    const bookRaw = firstParam(jumpParams.jumpBook);
    const chapterRaw = firstParam(jumpParams.jumpChapter);
    const verseRaw = firstParam(jumpParams.jumpVerse);
    const resume = Number(firstParam(jumpParams.resumeVerse));
    const jumpKey = `${bookRaw}|${chapterRaw}|${verseRaw}${jumpParams.jumpKey ?? ''}`;
    if (jumpKey === '||' || handledJumpKeyRef.current === jumpKey) return;

    const jumpedBookId = Number(bookRaw);
    const jumpedChapter = Number(chapterRaw);
    const jumpedVerse = Number(verseRaw);
    const targetBook = Number.isInteger(jumpedBookId) ? getBookById(jumpedBookId) : undefined;
    if (
      !targetBook ||
      !Number.isInteger(jumpedChapter) ||
      jumpedChapter < 1 ||
      jumpedChapter > targetBook.chaptersCount
    ) {
      handledJumpKeyRef.current = jumpKey;
      return;
    }

    // Deferred like the chapter loader: keeps setState out of the effect body.
    const timer = setTimeout(() => {
      handledJumpKeyRef.current = jumpKey;
      if (resume > 0) {
        isRestoringVersePositionRef.current = true;
        setPendingTargetVerse(resume);
        setRefreshTick((v) => v + 1);
        setIsLoadingChapter(true);
      }
      setBookId(targetBook.id);
      setChapter(jumpedChapter);
      setPendingJumpVerse(Number.isInteger(jumpedVerse) && jumpedVerse >= 1 ? jumpedVerse : null);
    }, 0);
    return () => clearTimeout(timer);
  }, [
    jumpParams.jumpBook,
    jumpParams.jumpChapter,
    jumpParams.jumpVerse,
    jumpParams.resumeVerse,
    jumpParams.jumpKey,
  ]);

  // Once the jumped-to chapter has loaded, scroll to the verse and open the
  // highlight bar over it.
  useEffect(() => {
    if (pendingJumpVerse === null || isLoadingChapter || verses.length === 0) return;
    const timer = setTimeout(() => {
      const verseIndex = verses.findIndex((verse) => verse.verse === pendingJumpVerse);
      if (verseIndex >= 0) {
        try {
          listRef.current?.scrollToIndex({ index: verseIndex, viewPosition: 0.3 });
        } catch {
          // Estimation failures are non-fatal: the chapter itself is open.
        }
        setSelectedVerses([pendingJumpVerse]);
      }
      setPendingJumpVerse(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [pendingJumpVerse, isLoadingChapter, verses]);

  // After a version switch, land on the SAME verse with three
  // alignment passes so the restored position stays put once windowed
  // rendering settles: an immediate pass, an 80ms recheck, and a 180ms
  // final pass that unlocks viewability tracking.
  useEffect(() => {
    if (pendingTargetVerse === null || isLoadingChapter || verses.length === 0) return;
    // Numbering can skip verses in some editions.
    const targetVerse = pendingTargetVerse;
    const found = verses.findIndex((verse) => verse.verse === targetVerse);
    if (found < 0 && targetVerse > 1)
      Alert.alert(
        'Verse unavailable',
        'That verse is absent from this edition. Showing the nearest available verse.',
      );
    const targetIndex =
      found >= 0
        ? found
        : verses.reduce(
            (best, v, i) =>
              Math.abs(v.verse - targetVerse) < Math.abs(verses[best].verse - targetVerse) ? i : best,
            0,
          );

    const alignOnce = () => {
      if (targetIndex === 0) {
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
        return;
      }
      try {
        listRef.current?.scrollToIndex({
          index: targetIndex,
          animated: false,
          viewPosition: 0,
          viewOffset: 8,
        });
      } catch {
        // Estimation failure: coarse offset parks us at the right row while
        // `onScrollToIndexFailed` refines once rows measure in.
        listRef.current?.scrollToOffset({
          offset: Math.max(0, targetIndex * 48),
          animated: false,
        });
      }
    };

    const raf = requestAnimationFrame(alignOnce);
    const pass80 = setTimeout(alignOnce, 80);
    const pass180 = setTimeout(() => {
      alignOnce();
      // Finalize: unlock scroll tracking and clear the pending target.
      currentVisibleVerseRef.current = verses[targetIndex]?.verse ?? 1;
      setCurrentVisibleVerse(currentVisibleVerseRef.current);
      isRestoringVersePositionRef.current = false;
      pendingTargetVerseRef.current = null;
      setPendingTargetVerse(null);
    }, 180);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(pass80);
      clearTimeout(pass180);
    };
  }, [pendingTargetVerse, isLoadingChapter, verses]);

  // -----------------------------------------------------------------------
  // FIX 3: chapter loading driven by request ids, no stale-response races.
  //
  // Whenever version/book/chapter (or a focus-refresh tick) changes:
  //   1. bump `loadRequestIdRef` and show the loading spinner immediately,
  //   2. await `loadChapterVerses`,
  //   3. drop the response entirely if a newer request started,
  //   4. on redirect, commit verses + corrected book/chapter + spinner-off in
  //      ONE state batch so the header pill (`Genesis 1` vs `Matthew 1`) and
  //      the verse list never disagree on an intermediate render.
  //
  // The body runs in a 0ms timer so the effect never flips state
  // synchronously (react-hooks/set-state-in-effect).
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (!hydrated) return;
    const reqId = ++loadRequestIdRef.current;
    const key = `${versionId}/${bookId}/${chapter}`;
    const timer = setTimeout(() => {
      // Keep a visible chapter in place during a tab refocus.
      if (loadedPassage.current !== key) {
        setIsLoadingChapter(true);
        setVerses([]);
        setSelectedVerses([]);
        setCurrentVisibleVerse(1);
      }
      setError(null);
      void (async () => {
        const normalizedId = normalizeVersionId(versionId);
        try {
          const result = await loadChapterVerses(normalizedId, bookId, chapter);
          if (reqId !== loadRequestIdRef.current) return;

          if (result.actualBookId !== bookId || result.actualChapter !== chapter) {
            // Partial version (NT-only, ...) redirect: atomic batch update.
            setVerses(result.verses);
            setBookId(result.actualBookId);
            setChapter(result.actualChapter);
            setIsLoadingChapter(false);
          } else {
            setVerses(result.verses);
            setIsLoadingChapter(false);
          }

          const numericId = numericVersionId(normalizedId);
          const chapterHighlights = getHighlightsForPassage(
            numericId,
            result.actualBookId,
            result.actualChapter,
          );
          const nextReadState = await getChapterReadState(
            normalizedId,
            result.actualBookId,
            result.actualChapter,
          );
          if (reqId !== loadRequestIdRef.current) return;
          loadedPassage.current = key;
          setHighlights(chapterHighlights);
          setReadState(nextReadState);
        } catch (err) {
          if (reqId !== loadRequestIdRef.current) return;
          loadedPassage.current = '';
          setVerses([]);
          setPendingTargetVerse(null);
          isRestoringVersePositionRef.current = false;
          setError(
            err instanceof Error ? err.message : 'Could not load this chapter. Try another version.',
          );
          setHighlights([]);
          setReadState(NO_READ_STATE);
          setIsLoadingChapter(false);
        }
      })();
    }, 0);
    return () => clearTimeout(timer);
  }, [versionId, bookId, chapter, refreshTick, hydrated]);

  // Restore the last reading position once on mount.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [savedRaw, font, active] = await Promise.all([
          AsyncStorage.getItem(LAST_POSITION_KEY),
          AsyncStorage.getItem('reader.size'),
          getActiveVersionId(),
        ]);
        if (!cancelled && font && Number(font) >= 16 && Number(font) <= 30) setFontSize(Number(font));
        if (handledJumpKeyRef.current) return;
        if (!savedRaw || cancelled) return;
        const saved = JSON.parse(savedRaw) as {
          versionId?: unknown;
          bookId?: unknown;
          chapter?: unknown;
          verse?: number;
        };
        const savedVersionId = typeof saved.versionId === 'string' ? saved.versionId : null;
        const savedBookId = typeof saved.bookId === 'number' ? saved.bookId : 0;
        const savedChapter = typeof saved.chapter === 'number' ? saved.chapter : 0;
        if (savedVersionId === active) setVersionId(normalizeVersionId(active));
        const savedBook = getBookById(savedBookId);
        if (savedBook && savedChapter >= 1 && savedChapter <= savedBook.chaptersCount) {
          setBookId(savedBookId);
          setChapter(savedChapter);
          if (saved.verse && saved.verse > 1) {
            setIsLoadingChapter(true);
            isRestoringVersePositionRef.current = true;
            setPendingTargetVerse(saved.verse);
          }
        }
      } catch {
        // Keep the default passage.
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Bibles tab may switch versions — pick that up on focus and refresh both
  // the reading version and the on-device version list for the switcher.
  useFocusEffect(
    useCallback(() => {
      // Bumping the tick re-runs the chapter-load effect even when the
      // coordinates are unchanged (the Bibles tab may have re-downloaded the
      // same chapter).
      let active = true;
      setRefreshTick((tick) => tick + 1);
      void getActiveVersionId().then((id) => {
        if (!active) return;
        setVersionId((previous) => (previous === id ? previous : id));
      });
      void getInstalledVersions()
        .then((metas) => {
          if (active) setInstalledVersions(metas);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  /** Quick-switch to another on-device version from the top-left pill.
   *
   * FIX 3 — the switch is SYNCHRONOUS: any in-flight load for the old version
   * is invalidated (`loadRequestIdRef` bump), stale chapter state is cleared,
   * and persistence happens fire-and-forget.
   *
   * FIX 6 — the switch is verified against the target version's OWN manifest
   * first:
   *   Case A — the version carries the open book/ chapter: switch and, once
   *   the chapter lands, scroll to the SAME verse the reader is on (`flatList
   *   scrollToIndex({ index: targetVerse - 1 })`) and refresh the header badge.
   *   Case B — it does not: open the "Chapter Not in Selected Version"
   *   confirmation instead of ever showing the "Chapter unavailable" card.
   */
  const commitVersionSwitch = useCallback((newVersionId: string) => {
    loadRequestIdRef.current += 1;
    setVerses([]);
    setSelectedVerses([]);
    setHighlights([]);
    setReadState(NO_READ_STATE);
    setCurrentVisibleVerse(1);
    setError(null);
    setIsLoadingChapter(true);
    setVersionId(newVersionId);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    void setActiveVersionId(newVersionId).catch(() => undefined);
    void AsyncStorage.setItem('@progress_selected_version', newVersionId).catch(() => undefined);
  }, []);

  const handleSwitchVersion = useCallback(
    (meta: BibleVersionMeta) => {
      const request = ++switchRequest.current;
      const newVersionId = normalizeVersionId(meta.id);
      const activeId = normalizeVersionId(versionId);
      setSwitcherOpen(false);
      // Same version tapped again: nothing to reload — keep the open chapter.
      if (newVersionId === activeId) return;

      void (async () => {
        const manifest = await getVersionBooksManifest(newVersionId).catch(
          () => [] as VersionBookManifestEntry[],
        );
        if (request !== switchRequest.current) return;
        const entry = manifest.find((item) => item.bookId === bookId);
        if (!manifest.length) {
          Alert.alert(
            'No readable chapters',
            'Check this translation in Library and download it again.',
          );
          return;
        }
        const hasChapter = entry?.availableChapters.includes(chapter);
        if (hasChapter) {
          // Case A: same verse lands in the new version. Capture the restore
          // target synchronously and lock scroll tracking BEFORE the switch
          // so the viewability handler can't fight the alignment passes.
          const targetVerseToRestore = Math.max(
            1,
            currentVisibleVerseRef.current || currentVisibleVerse || 1,
          );
          isRestoringVersePositionRef.current = true;
          pendingTargetVerseRef.current = targetVerseToRestore;
          setPendingTargetVerse(targetVerseToRestore);
          commitVersionSwitch(newVersionId);
        } else {
          // Case B: ask before switching; the reader stays put by default.
          setPendingVersionSwitch({
            targetVersionId: newVersionId,
            targetShortName: meta.shortName || newVersionId,
            currentShortName: activeShortName,
          });
        }
      })();
    },
    [activeShortName, bookId, chapter, commitVersionSwitch, currentVisibleVerse, versionId],
  );

  /** Confirm the Case B redirect: switch version + first book + chapter 1 + verse 1. */
  const confirmPendingVersionSwitch = useCallback(() => {
    const target = pendingVersionSwitch;
    if (!target) return;
    setPendingVersionSwitch(null);
    void (async () => {
      const manifest = await getVersionBooksManifest(target.targetVersionId).catch(
        () => [] as VersionBookManifestEntry[],
      );
      const firstBookId = manifest[0]?.bookId ?? FIRST_BOOK_ID;
      const firstBookChapters = manifest[0]?.chapters ?? 0;
      if (firstBookChapters === 0) {
        // The version has no readable books: stay on the current version.
        setError(null);
        return;
      }
      commitVersionSwitch(target.targetVersionId);
      setBookId(firstBookId);
      setChapter(manifest[0].availableChapters[0]);
      // Task 4 — redirect restores verse 1 under the same restore lock.
      isRestoringVersePositionRef.current = true;
      pendingTargetVerseRef.current = 1;
      setPendingTargetVerse(1);
    })();
  }, [commitVersionSwitch, pendingVersionSwitch]);

  // Debounce writes while scrolling. Never overwrite the bookmark during startup or failed loads.
  useFocusEffect(
    useCallback(() => {
      if (!hydrated || isLoadingChapter || error || !verses.length || pendingTargetVerse !== null)
        return;
      const persist = (verse: number) =>
        void AsyncStorage.setItem(
          LAST_POSITION_KEY,
          JSON.stringify({ versionId, bookId, chapter, verse }),
        ).catch(() => undefined);
      savePosition.current = persist;
      const timer = setTimeout(() => persist(currentVisibleVerseRef.current), 350);
      return () => {
        clearTimeout(timer);
        clearTimeout(saveTimer.current);
        savePosition.current = null;
        persist(currentVisibleVerseRef.current);
      };
    }, [hydrated, isLoadingChapter, error, verses, pendingTargetVerse, versionId, bookId, chapter]),
  );

  // Fresh chapter list starts scrolled to the top with a clean slate (the
  // chapter loader also resets verse state; this only scrolls the window).
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [bookId, chapter, versionId]);

  const sequence = useMemo(
    () =>
      versionManifest?.flatMap((b) =>
        b.availableChapters.map((c) => ({ book: b.bookId, chapter: c })),
      ) ?? [],
    [versionManifest],
  );
  const index = sequence.findIndex((x) => x.book === bookId && x.chapter === chapter);
  function goTo(b: number, c: number, v = 1) {
    switchRequest.current++;
    setStep(null);
    if (b !== bookId || c !== chapter) {
      setIsLoadingChapter(true);
      setVerses([]);
    }
    isRestoringVersePositionRef.current = true;
    setPendingTargetVerse(v);
    setBookId(b);
    setChapter(c);
    setSelectedVerses([]);
  }
  const pageOffset = useSharedValue(0);
  const pageStyle = useAnimatedStyle(() => ({ transform: [{ translateX: pageOffset.get() }] }));
  const back = index > 0,
    forward = index >= 0 && index + 1 < sequence.length;
  function move(direction: number) {
    const target = sequence[index + direction];
    if (!target || index < 0) return;
    goTo(target.book, target.chapter);
  }
  // Fail early for vertical drags. Only a completed page turn needs the JS thread.
  const pageGesture = usePanGesture({
    enabled: !isLoadingChapter && selectedVerses.length === 0,
    activeOffsetX: [-16, 16],
    failOffsetY: [-10, 10],
    maxPointers: 1,
    onUpdate: (e) => {
      'worklet';
      if (!motion) return;
      const dx = e.translationX;
      const canTurn = dx > 0 ? back : forward;
      pageOffset.set((dx * (canTurn ? 0.88 : 0.16)) / (1 + Math.abs(dx) / 110));
    },
    onDeactivate: (e) => {
      'worklet';
      const dx = e.translationX,
        distance = Math.abs(dx);
      const flick = distance > 28 && Math.sign(dx) * e.velocityX > 640;
      const turn =
        !e.canceled &&
        (dx > 0 ? back : forward) &&
        distance > Math.abs(e.translationY) * 1.5 &&
        (flick || distance > Math.min(96, screenWidth * 0.2));
      pageOffset.set(motion ? withSpring(0, follow) : 0);
      if (turn) scheduleOnRN(move, dx > 0 ? -1 : 1);
    },
  });

  const toggleVerseSelection = useCallback((verse: number) => {
    setSelectedVerses((previous) =>
      previous.includes(verse)
        ? previous.filter((value) => value !== verse)
        : [...previous, verse].sort((a, b) => a - b),
    );
  }, []);

  const highlightMap = useMemo(() => new Map(highlights.map((row) => [row.verse, row])), [highlights]);
  const findVerseHighlight = useCallback((verse: number) => highlightMap.get(verse), [highlightMap]);
  const handleHighlightColor = (color: string | null) => {
    if (!selectedVerses.length) return;
    const normalizedId = normalizeVersionId(versionId);
    const selected = new Set(selectedVerses);
    try {
      setHighlights(
        editHighlights(
          {
            version_id: numericVersionId(normalizedId),
            version_key: normalizedId,
            book_id: bookId,
            book_name: currentBook.englishName,
            chapter,
            created_date: todayIsoDate(),
          },
          verses.filter((item) => selected.has(item.verse)),
          color,
        ),
      );
      setSelectedVerses([]);
    } catch {
      Alert.alert('Couldn’t update highlights', 'Your selection is still here. Try again.');
    }
  };

  // --- Verse-level Mark-Read state machine --------------------------------

  const totalVerses = verses.length;
  const { isChapterRead } = readState;
  const readVerses = useMemo(
    () => (isChapterRead ? verses.map((v) => v.verse) : readState.readVerses),
    [isChapterRead, verses, readState.readVerses],
  );

  /** Static chapter read completion progress: 100% if marked read, or proportion of read verses. Never changes on scroll. */
  const progressPercent = useMemo(() => {
    if (isChapterRead) return 100;
    if (totalVerses === 0) return 0;
    return Math.min((readVerses.length / totalVerses) * 100, 100);
  }, [isChapterRead, readVerses.length, totalVerses]);

  /** Label shown by the top-right read pill (concise, overflow-safe). */
  const markReadLabel = useMemo(() => {
    if (selectedVerses.length === 0) {
      return isChapterRead ? '✓ Read' : 'Mark Read';
    }
    const alreadyReadCount = selectedVerses.filter((verse) => readVerses.includes(verse)).length;
    if (selectedVerses.length === 1) {
      return readVerses.includes(selectedVerses[0]) ? '✓ Read' : 'Mark Read';
    }
    if (alreadyReadCount === selectedVerses.length) {
      return '✓ Read';
    }
    return `Mark Read (${selectedVerses.length})`;
  }, [isChapterRead, readVerses, selectedVerses]);

  /** Re-read the persisted verse state after any write. */
  const reloadReadState = useCallback(async () => {
    const normalizedId = normalizeVersionId(versionId);
    setReadState(await getChapterReadState(normalizedId, bookId, chapter));
  }, [bookId, chapter, versionId]);

  const handleMarkReadPress = useCallback(() => {
    void (async () => {
      const normalizedId = normalizeVersionId(versionId);

      // Whole chapter (nothing selected): toggle the chapter itself.
      if (selectedVerses.length === 0) {
        await toggleChapterRead(normalizedId, bookId, chapter, totalVerses);
        setSelectedVerses([]);
        await reloadReadState();
        notifyProgressUpdated();
        return;
      }

      const targets = [...selectedVerses];
      const alreadyRead = targets.filter((verse) => readVerses.includes(verse));

      // Every selected verse is read -> unmark them (deselect afterwards).
      if (alreadyRead.length === targets.length) {
        await unmarkVersesRead(
          normalizedId,
          bookId,
          chapter,
          targets,
          verses.map((v) => v.verse),
        );
        await reloadReadState();
        setSelectedVerses([]);
        notifyProgressUpdated();
        return;
      }

      await markVersesRead(normalizedId, bookId, chapter, targets, totalVerses);
      await reloadReadState();
      setSelectedVerses([]);
      notifyProgressUpdated();
    })();
  }, [bookId, chapter, readVerses, reloadReadState, selectedVerses, totalVerses, versionId, verses]);

  // --- Scroll tracking ------------------------------------------------------

  /** Stable viewability callback for current visible verse indicator. */
  const viewableItemsHandler = useCallback(
    ({ viewableItems }: { viewableItems: { item: ChapterVerse }[] }) => {
      // Task 4 — during a version-switch restore the programmatic alignment
      // owns the scroll position; viewability must stay silent.
      if (isRestoringVersePositionRef.current === true) return;
      const visibleVerses = viewableItems
        .map(({ item }) => item.verse)
        .filter((verse) => Number.isInteger(verse) && verse >= 1);
      if (visibleVerses.length === 0) return;
      const first = Math.min(...visibleVerses);
      if (first === currentVisibleVerseRef.current) return;
      currentVisibleVerseRef.current = first;
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => savePosition.current?.(first), 450);
      setCurrentVisibleVerse(first);
    },
    [],
  );

  /** Task 4 — FlatList index estimation missed the rendered window: park at
   *  a coarse offset, then retry the exact index once rows render in. */
  const handleScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      const currentList = listRef.current;
      listRef.current?.scrollToOffset({
        offset: info.averageItemLength * info.index,
        animated: false,
      });
      setTimeout(() => {
        if (info.index >= verses.length || listRef.current !== currentList) return;
        listRef.current?.scrollToIndex({
          index: info.index,
          animated: false,
          viewPosition: 0,
        });
      }, 50);
    },
    [verses.length],
  );

  // --- Memoized verse row primitives ---------------------------------------

  const getVerseRead = useCallback((verse: number) => readVerses.includes(verse), [readVerses]);

  const renderVerse = useCallback(
    ({ item }: { item: ChapterVerse }) => (
      <VerseRow
        verseNumber={item.verse}
        verseText={item.text}
        isSelected={selectedVerses.includes(item.verse)}
        isRead={getVerseRead(item.verse)}
        highlightColor={findVerseHighlight(item.verse)?.color_hex ?? null}
        fontSize={fontSize}
        rtl={activeVersionIsRtl}
        onPress={toggleVerseSelection}
      />
    ),
    [
      activeVersionIsRtl,
      findVerseHighlight,
      getVerseRead,
      selectedVerses,
      fontSize,
      toggleVerseSelection,
    ],
  );

  /** Stable row key so FlatList reconciles verse rows without remounting. */
  const verseKey = useCallback((item: ChapterVerse) => String(item.verse), []);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <View
        style={{
          backgroundColor: theme.readingBackground,
          paddingTop: insets.top,
          paddingHorizontal: 14,
        }}
      >
        <View
          style={[
            kit.row,
            {
              justifyContent: 'space-between',
              maxWidth: 770,
              width: '100%',
              alignSelf: 'center',
              minHeight: 54,
            },
          ]}
        >
          <ScalePressable
            accessibilityRole="button"
            accessibilityLabel="Choose book"
            onPress={() => setStep('Book')}
            style={kit.tap}
          >
            <Glyph name="book" color={theme.primary} size={25} />
          </ScalePressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={versionBadgeLabel}
            onPress={() => setSwitcherOpen(true)}
            onLongPress={() => router.navigate('/bibles')}
            style={[kit.row, { flexShrink: 1, minHeight: 44 }]}
          >
            <Text
              numberOfLines={1}
              style={{ flexShrink: 1, fontSize: 15, color: theme.textMuted, fontWeight: '600' }}
            >
              {activeShortName}
            </Text>
            <Glyph name="down" size={15} color={theme.textMuted} />
          </Pressable>
          <ScalePressable
            accessibilityRole="button"
            accessibilityLabel="Reading settings"
            onPress={() => setTypeOpen(true)}
            style={kit.tap}
          >
            <Text style={{ color: theme.primary, fontSize: 20, fontWeight: '500' }}>Aa</Text>
          </ScalePressable>
        </View>

        <View
          style={[
            kit.row,
            {
              width: '100%',
              maxWidth: 770,
              alignSelf: 'center',
              paddingHorizontal: 8,
              paddingBottom: screenHeight < 500 ? 3 : 7,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose book"
            onPress={() => setStep('Book')}
            style={{ flexShrink: 1, minHeight: 44, justifyContent: 'center' }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                color: theme.text,
                fontWeight: '600',
                fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
                fontSize: screenWidth < 360 ? 23 : 29,
                letterSpacing: -0.5,
              }}
            >
              {primaryBookName}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setStep('Chapter')}
            accessibilityRole="button"
            accessibilityLabel="Choose chapter"
            style={[kit.row, { minHeight: 44, gap: 3 }]}
          >
            <Text style={{ color: theme.primary, fontSize: 28, fontWeight: '500' }}>{chapter}</Text>
            <Glyph name="down" size={15} color={theme.primary} />
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable
            onPress={() => setStep('Verse')}
            accessibilityRole="button"
            accessibilityLabel="Choose verse"
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 14, fontWeight: '600', color: theme.primary }}>
              Verse {currentVisibleVerse}
            </Text>
          </Pressable>
        </View>
      </View>
      <SelectionLine value={progressPercent / 100} color={tones(theme.isDark).lime} />
      <GestureDetector gesture={pageGesture}>
        <Animated.View style={[{ flex: 1, backgroundColor: theme.readingBackground }, pageStyle]}>
          <FlatList<ChapterVerse>
            ref={listRef}
            // Task 4 — version-specific key: a version/chapter switch remounts
            // the list with a clean render window instead of reusing the old
            // one's measured rows.
            key={`reader-${versionId}-${bookId}-${chapter}`}
            style={styles.verseList}
            contentContainerStyle={styles.verseListContent}
            data={verses}
            keyExtractor={verseKey}
            renderItem={renderVerse}
            onViewableItemsChanged={viewableItemsHandler}
            onScrollToIndexFailed={handleScrollToIndexFailed}
            viewabilityConfig={CHAPTER_VIEWABILITY_CONFIG}
            initialNumToRender={15}
            maxToRenderPerBatch={15}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            ListEmptyComponent={
              isLoadingChapter ? (
                <View style={styles.loadingCard}>
                  <ActivityIndicator size="large" color={theme.primary} />
                  <Text style={styles.loadingText}>Loading scripture...</Text>
                </View>
              ) : error ? (
                <View style={styles.errorCard}>
                  <Text style={styles.errorTitle}>Chapter unavailable</Text>
                  <Text style={styles.errorMessage}>{error}</Text>
                  <Action label="Retry chapter" onPress={() => setRefreshTick((v) => v + 1)} />
                  <Action label="Choose another book" onPress={() => setStep('Book')} />
                  <ScalePressable
                    style={styles.errorButton}
                    onPress={() => router.navigate('/bibles')}
                    accessibilityRole="button"
                  >
                    <Text style={styles.errorButtonText}>Browse Bible Library</Text>
                  </ScalePressable>
                </View>
              ) : undefined
            }
            ListFooterComponent={
              !isLoadingChapter && totalVerses > 0 ? (
                <Text style={styles.listEndNote}>
                  {secondaryBookName || currentBook.englishName} {chapter} • {totalVerses} verses
                </Text>
              ) : undefined
            }
          />
        </Animated.View>
      </GestureDetector>
      <View
        style={[
          kit.row,
          {
            backgroundColor: theme.readingBackground,
            paddingHorizontal: 18,
            justifyContent: 'space-between',
            width: '100%',
            maxWidth: 780,
            alignSelf: 'center',
            minHeight: 50,
          },
        ]}
      >
        <ScalePressable
          accessibilityLabel="Previous chapter"
          accessibilityRole="button"
          disabled={index <= 0}
          onPress={() => move(-1)}
          style={[kit.tap, { opacity: index > 0 ? 1 : 0.24 }]}
        >
          <Glyph name="back" color={theme.primary} />
        </ScalePressable>
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={markReadLabel}
          onPress={handleMarkReadPress}
          disabled={!totalVerses || isLoadingChapter}
          style={[kit.row, { minHeight: 44, justifyContent: 'center' }]}
        >
          <Glyph
            name={isChapterRead ? 'check' : 'progress'}
            color={isChapterRead ? tones(theme.isDark).lime : theme.primary}
          />
          <Text
            style={{
              color: isChapterRead ? tones(theme.isDark).lime : theme.primary,
              fontWeight: '600',
              fontSize: 16,
            }}
          >
            {!selectedVerses.length
              ? isChapterRead
                ? 'Chapter read'
                : 'Mark chapter read'
              : markReadLabel}
          </Text>
        </ScalePressable>
        <ScalePressable
          accessibilityLabel="Next chapter"
          accessibilityRole="button"
          disabled={!sequence[index + 1] || index < 0}
          onPress={() => move(1)}
          style={[kit.tap, { opacity: sequence[index + 1] ? 1 : 0.24 }]}
        >
          <Glyph name="next" color={theme.primary} />
        </ScalePressable>
      </View>
      {selectedVerses.length > 0 ? (
        <View style={[styles.highlightBarOverlay, { bottom: 63 }]}>
          <Palette>
            <View style={styles.highlightBar}>
              <View style={[kit.row, { gap: 12 }]}>
                <Text style={{ flex: 1, color: theme.text, fontWeight: '700' }}>
                  {selectedVerses.length} selected
                </Text>
                {selectedVerses.some((v) => findVerseHighlight(v)) && (
                  <Pressable
                    accessibilityLabel="Remove highlights"
                    accessibilityRole="button"
                    style={kit.tap}
                    onPress={() => handleHighlightColor(null)}
                  >
                    <Text style={{ color: theme.textMuted }}>Remove</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityLabel="Clear selection"
                  accessibilityRole="button"
                  style={kit.tap}
                  onPress={() => setSelectedVerses([])}
                >
                  <Text style={{ fontWeight: '600', color: theme.primary }}>Cancel</Text>
                </Pressable>
              </View>
              <View style={[kit.row, { justifyContent: 'space-between', minHeight: 46 }]}>
                <Text style={{ color: theme.textMuted, fontSize: 13 }}>Highlight</Text>
                {HIGHLIGHT_COLORS.map((color) => {
                  const active = selectedVerses.every(
                    (verse) => findVerseHighlight(verse)?.color_hex === color.hex,
                  );
                  return (
                    <ScalePressable
                      key={color.key}
                      style={[
                        styles.colorDot,
                        { backgroundColor: color.hex },
                        active ? styles.colorDotActive : null,
                      ]}
                      onPress={() => handleHighlightColor(color.hex)}
                      accessibilityRole="button"
                      hitSlop={4}
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`${color.englishName} highlight`}
                    >
                      <Text style={styles.colorDotCheck}>{active ? '✓' : ''}</Text>
                    </ScalePressable>
                  );
                })}
              </View>
            </View>
          </Palette>
        </View>
      ) : null}

      {step && (
        <PassageSheet
          initial={step}
          books={versionManifest ?? []}
          version={versionId}
          book={bookId}
          chapter={chapter}
          verse={currentVisibleVerse}
          onRead={goTo}
          onClose={() => setStep(null)}
        />
      )}
      {switcherOpen && (
        <Sheet
          title="Bible version"
          onClose={() => setSwitcherOpen(false)}
          footer={
            <Action
              label="Manage & download Bibles"
              icon="library"
              onPress={() => {
                setSwitcherOpen(false);
                router.navigate('/bibles');
              }}
            />
          }
        >
          {installedVersions.map((meta) => (
            <Pressable
              key={meta.id}
              onPress={() => handleSwitchVersion(meta)}
              style={[
                kit.row,
                {
                  minHeight: 58,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderColor: theme.border,
                },
              ]}
              accessibilityRole="button"
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600' }}>{meta.name}</Text>
                <Text style={{ color: theme.textMuted }}>
                  {meta.language} · {meta.shortName}
                </Text>
              </View>
              {meta.id === versionId && <Glyph name="check" color={theme.primary} />}
            </Pressable>
          ))}
        </Sheet>
      )}
      {typeOpen && (
        <Sheet title="Reading settings" onClose={() => setTypeOpen(false)}>
          <AppearanceChoices />
          <Text
            numberOfLines={4}
            style={{
              color: theme.text,
              fontFamily: scriptureFont,
              fontSize,
              lineHeight: Math.ceil(fontSize * 1.64),
              textAlign: activeVersionIsRtl ? 'right' : 'left',
              paddingVertical: 10,
            }}
          >
            {verses[0]?.text ?? 'Selah'}
          </Text>
          <View style={[kit.row, { justifyContent: 'space-between' }]}>
            {[16, 19, 22, 26, 30].map((n) => (
              <Pressable
                key={n}
                style={[
                  kit.tap,
                  {
                    backgroundColor: n === fontSize ? theme.primary : theme.surfaceMuted,
                    borderRadius: 13,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={'Text size ' + n}
                onPress={() => {
                  setFontSize(n);
                  void AsyncStorage.setItem('reader.size', String(n)).catch(() => undefined);
                }}
              >
                <Text
                  style={{ fontSize: n, color: n === fontSize ? theme.primaryForeground : theme.text }}
                >
                  A
                </Text>
              </Pressable>
            ))}
          </View>
        </Sheet>
      )}
      {/* FIX 6 — "Chapter Not in Selected Version": the target version does
          not carry the open book/chapter. Continue on the current version or
          switch to the target's first book (chapter 1, verse 1). The reader
          never sees a "Chapter unavailable" error card for a version switch. */}
      <Modal
        visible={pendingVersionSwitch !== null}
        transparent
        animationType={motion ? 'fade' : 'none'}
        onRequestClose={() => setPendingVersionSwitch(null)}
      >
        <View style={[styles.switcherOverlay, { paddingTop: topModalInset }]}>
          <Pressable style={styles.switcherTouch} onPress={() => setPendingVersionSwitch(null)} />
          <View style={styles.switcherCard}>
            <Text style={styles.switcherTitle}>Chapter Not in Selected Version</Text>
            <Text style={styles.confirmSwitchText}>
              {`${pendingVersionSwitch?.targetShortName} does not include this book/chapter. Continue with ${pendingVersionSwitch?.currentShortName ?? 'the current version'} or switch to ${pendingVersionSwitch?.targetShortName ?? 'the new version'}?`}
            </Text>
            <ScalePressable
              style={styles.confirmSwitchStayButton}
              onPress={() => setPendingVersionSwitch(null)}
              accessibilityRole="button"
              accessibilityLabel={`Continue with ${pendingVersionSwitch?.currentShortName ?? 'the current version'}`}
            >
              <Text style={styles.confirmSwitchStayText}>
                {`Continue with ${pendingVersionSwitch?.currentShortName ?? 'the current version'}`}
              </Text>
            </ScalePressable>
            <ScalePressable
              style={styles.confirmSwitchGoButton}
              onPress={confirmPendingVersionSwitch}
              accessibilityRole="button"
              accessibilityLabel={`Switch to ${pendingVersionSwitch?.targetShortName ?? 'the new version'}`}
            >
              <Text style={styles.confirmSwitchGoText}>
                {`Switch to ${pendingVersionSwitch?.targetShortName ?? 'the new version'}`}
              </Text>
            </ScalePressable>
          </View>
        </View>
      </Modal>

      {/* First-launch setup overlay: materializes the 66-book Tamil BSI offline */}
      {setupState !== 'ready' ? (
        <View
          style={[
            styles.setupOverlay,
            {
              backgroundColor: theme.background,
              paddingTop: Math.max(insets.top, 28) + 8,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <SelahAppIconSvg size={84} color={theme.primary} />
          <Text style={[styles.setupTitle, { color: theme.text }]}>
            Setting up Tamil BSI Bible (66 Books) for Offline Reading...
          </Text>
          {setupState === 'error' ? (
            <View style={styles.setupErrorCard}>
              <Text style={styles.setupErrorText}>
                {setupError ?? 'Something went wrong while setting up the Bible.'}
              </Text>
              <ScalePressable
                style={styles.setupRetryButton}
                onPress={runSetup}
                accessibilityRole="button"
                accessibilityLabel="Retry Tamil BSI setup"
              >
                <Text style={styles.setupRetryText}>Retry</Text>
              </ScalePressable>
            </View>
          ) : (
            <>
              <View style={styles.setupProgressTrack}>
                <View style={[styles.setupProgressFill, { width: `${setupPct}%` }]} />
              </View>
              <View style={styles.setupMetaRow}>
                <Text style={styles.setupPctText}>{setupPct}%</Text>
                <ActivityIndicator size="small" color={theme.primary} />
              </View>
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
function makeStyles(theme: AppTheme) {
  return StyleSheet.create({
    screen: { flex: 1 },
    chapterProgressTrack: {
      height: 3,
      width: '100%',
      borderRadius: 99,
      overflow: 'hidden',
      backgroundColor: theme.surfaceMuted,
      marginTop: 6,
      marginBottom: 6,
    },
    chapterProgressFill: {
      height: '100%',
      borderRadius: 99,
      backgroundColor: theme.primary,
    },
    switcherOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'flex-start',
      padding: 16,
    },
    switcherTouch: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    switcherCard: {
      width: '100%',
      maxWidth: 380,
      borderRadius: 14,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 10,
      maxHeight: '70%',
    },
    switcherHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
      paddingBottom: 8,
    },
    switcherTitle: { color: theme.text, fontSize: 15, fontWeight: '700', lineHeight: 22 },
    switcherManageText: { color: theme.primary, fontSize: 13, fontWeight: '700' },
    // FIX 6 — "Chapter Not in Selected Version" confirmation
    confirmSwitchText: {
      color: theme.textMuted,
      fontSize: 13,
      lineHeight: 20,
      paddingHorizontal: 4,
      paddingVertical: 10,
    },
    confirmSwitchStayButton: {
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceMuted,
      alignItems: 'center',
      paddingVertical: 12,
      marginTop: 8,
      marginBottom: 10,
    },
    confirmSwitchStayText: { color: theme.text, fontSize: 14, fontWeight: '700' },
    confirmSwitchGoButton: {
      borderRadius: 12,
      backgroundColor: theme.primary,
      alignItems: 'center',
      paddingVertical: 12,
      marginBottom: 6,
    },
    confirmSwitchGoText: { color: theme.primaryForeground, fontSize: 14, fontWeight: '700' },
    switcherList: { flexGrow: 0 },
    switcherListContent: { paddingBottom: 8 },
    switcherRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceMuted,
      padding: 10,
      marginTop: 6,
    },
    versionRowActive: { borderColor: theme.primary },
    switcherLanguageBadge: {
      alignSelf: 'flex-start',
      flexShrink: 1,
      borderRadius: 6,
      backgroundColor: theme.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      paddingHorizontal: 6,
      paddingVertical: 3,
    },
    switcherLanguageText: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
    switcherMeta: { flex: 1, gap: 2 },
    switcherName: { color: theme.text, fontSize: 14, fontWeight: '700' },
    switcherSub: { color: theme.textMuted, fontSize: 12 },
    switcherTag: { color: theme.primary, fontSize: 12, fontWeight: '700' },
    switcherDownloadRow: {
      marginTop: 8,
      minHeight: 44,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.primary,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    switcherDownloadText: { color: theme.primary, fontSize: 14, fontWeight: '700' },
    verseList: { flex: 1, backgroundColor: theme.readingBackground },
    verseListContent: {
      width: '100%',
      maxWidth: 770,
      alignSelf: 'center',
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 122,
    },
    loadingCard: {
      marginTop: 32,
      alignItems: 'center',
      gap: 12,
    },
    loadingText: {
      color: theme.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    listEndNote: {
      color: theme.textMuted,
      fontSize: 12,
      fontWeight: '600',
      textAlign: 'center',
      paddingTop: 10,
    },
    errorCard: {
      marginTop: 24,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      padding: 16,
      gap: 8,
    },
    errorTitle: { color: theme.text, fontSize: 16, fontWeight: '700' },
    errorMessage: { color: theme.textMuted, fontSize: 14, lineHeight: 20 },
    errorButton: {
      marginTop: 4,
      alignSelf: 'flex-start',
      borderRadius: 10,
      backgroundColor: theme.primary,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    errorButtonText: { color: theme.primaryForeground, fontWeight: '600', fontSize: 14 },
    highlightBarOverlay: { position: 'absolute', left: 10, right: 10, alignItems: 'center' },
    highlightBar: {
      paddingHorizontal: 14,
      paddingBottom: 6,
      borderRadius: 22,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      elevation: 5,
      shadowColor: '#000',
      shadowOpacity: 0.12,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
    },
    colorDot: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    colorDotActive: {
      borderColor: theme.text,
      borderWidth: 2,
    },
    colorDotCheck: { fontSize: 14, fontWeight: '800', color: '#1B1F27' },
    setupOverlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 18,
      paddingHorizontal: 28,
    },
    setupTitle: {
      fontSize: 16,
      fontWeight: '700',
      lineHeight: 24,
      textAlign: 'center',
    },
    setupProgressTrack: {
      width: '86%',
      maxWidth: 320,
      height: 8,
      borderRadius: 99,
      overflow: 'hidden',
      backgroundColor: theme.surfaceMuted,
    },
    setupProgressFill: {
      height: '100%',
      borderRadius: 99,
      backgroundColor: theme.primary,
    },
    setupMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    setupPctText: {
      color: theme.textMuted,
      fontSize: 13,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
      minWidth: 42,
    },
    setupErrorCard: {
      width: '100%',
      maxWidth: 320,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      padding: 16,
      gap: 12,
    },
    setupErrorText: { color: theme.textMuted, fontSize: 13, lineHeight: 19 },
    setupRetryButton: {
      minHeight: 44,
      borderRadius: 10,
      backgroundColor: theme.primary,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
    },
    setupRetryText: { color: theme.primaryForeground, fontSize: 15, fontWeight: '700' },
  });
}
