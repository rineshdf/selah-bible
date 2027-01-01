import Overlay from '@/components/Overlay';
import Animated from 'react-native-reanimated';
import { Chevron, Fold, MovingCell, GroupAction } from '@/components/Disclosure';
import { Segments, useMotion, paneEntry } from '@/components/Motion';
import { tones } from '@/constants/colors';
import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
  ActivityIndicator,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
  Dimensions,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/constants/ThemeContext';
import { getHighlightStyle, HIGHLIGHT_COLORS, type AppTheme } from '@/constants/colors';
import {
  addDailyEntry,
  addPrayerPoint,
  deleteDailyEntry,
  deleteDailyVerse,
  deletePrayerPoint,
  getDailyDevotion,
  getDailyEntriesForDate,
  getDailyVersesForDate,
  getPrayerPointsForDate,
  getSavedDailyWalkDates,
  journalHistory,
  setPrayerPointAnswered,
  updateDailyDevotionFields,
  updateDailyEntry,
  updateDailyVerseNote,
  updatePrayerPoint,
  type DailyEntryRow,
  type DailyEntrySection,
  type DailyVerseRow,
  type PrayerPointRow,
} from '@/db/database';
import AppHeader from '@/components/AppHeader';
import { Glyph, kit, Action } from '@/components/FieldKit';

import PremiumCalendarModal, {
  dateToIso,
  isoToDate,
  todayIsoDate,
} from '@/components/PremiumCalendarModal';
import VersePickerModal, { type VersePickResult } from '@/components/VersePickerModal';
import {
  VerseRows,
  ParsedVerseRows,
  formatVersesForStorage,
  parseVerseRows,
} from '@/components/VerseRows';
import { isRtlVersionLabel } from '@/constants/books';
import SerialBadge from '@/components/SerialBadge';
import { ScalePressable } from '@/components/ScalePressable';
import {
  BibleBookSvg,
  ChecklistSvg,
  ChevronLeftSvg,
  ChevronRightSvg,
  PlusVerseSvg,
  PrayerHandsSvg,
  SparkleRhemaSvg,
} from '@/components/SvgIcons';

// ---------------------------------------------------------------------------
// Date helpers (device-local, 'YYYY-MM-DD' — matches the DB date format)
// ---------------------------------------------------------------------------

/** 'YYYY-MM-DD' shifted by N days on the same local calendar. */
function isoShifted(iso: string, days: number): string {
  const date = isoToDate(iso);
  date.setDate(date.getDate() + days);
  return dateToIso(date);
}

/** Monday-based start of the week containing `iso`. */
function startOfWeek(iso: string): string {
  const date = isoToDate(iso);
  const backToMonday = (date.getDay() + 6) % 7;
  return isoShifted(iso, -backToMonday);
}

const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Short weekday abbreviations for the selected-date badge (`Wed, Nov 4`). */
const WEEKDAY_ABBRS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Month abbreviations for header titles and Rewind date headers. */
const MONTH_ABBRS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Days of the week containing `weekStartIso` (Monday-first, 7 entries). */
function weekDates(weekStartIso: string): string[] {
  return Array.from({ length: 7 }, (_, index) => isoShifted(weekStartIso, index));
}

/** `Nov 6, 2026` — short local-calendar label for Rewind status pills and
 * timelines ('YYYY-MM-DD' parsed without UTC shifting). */
function formatShortDate(iso: string): string {
  const date = isoToDate(iso);
  if (!date || Number.isNaN(date.getTime())) return iso;
  return `${MONTH_ABBRS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

/** Accordion card keys — strictly one card open at a time. */
type CardKey = DailyEntrySection | 'prayer';

type PrayerFilter = 'all' | 'answered';

/** One pending verse-insert target: a serial entry point or a prayer point. */
type VerseTarget =
  | { kind: 'entry'; entryId: number }
  | { kind: 'prayer'; pointId: number }
  /** Rhema composer: a picked Word attaches to (or auto-creates) the draft. */
  | { kind: 'rhema-draft' }
  /** Verse that will be attached when the next prayer request is added. */
  | { kind: 'new-prayer' }
  /** Thanksgiving verse attached while marking a prayer answered. */
  | { kind: 'answered-verse'; pointId: number };

/** Display label persisted in `verse_version_id` for every picker result. */
function versionLabelFor(result: VersePickResult): string {
  return `${result.languageName || '—'} • ${result.versionShortName}`;
}

/**
 * Storage shape for `verse_text`: tagged per-verse text ("[1] … \n[2] …")
 * so scripture cards can render number-badge rows; legacy combined text is
 * the fallback shape.
 */
function verseTextForStorage(result: VersePickResult): string {
  return result.verses.length > 0 ? formatVersesForStorage(result.verses) : result.text;
}

/** One archive row inside a History date group. */
type RewindItem = {
  kind: 'entry' | 'verse' | 'prayer';
  id: number;
  tag: string;
  text: string;
  verseRef: string | null;
  verseText: string | null;
  verseVersion: string | null;
  /** Saved "Note on this scripture" attached to the verse, if any. */
  verseNote: string | null;
  highlightColor: string | null;
  /** Owning section — drives the symmetrical section icon in the card header. */
  section: DailyEntrySection | 'prayer';
  /** Prayer points only: 0 = pending, 1 = answered; 0 for entries/verses. */
  isAnswered: number;
  /** Prayer points only: 'YYYY-MM-DD' the request was marked answered. */
  answeredDate: string | null;
  /** 'YYYY-MM-DD' the row was saved (the Rewind date group itself). */
  requestedDate: string;
};

/** One Rewind section: all matching notes saved on one date. */
type RewindSection = {
  date: string;
  dateIso: string;
  dateLabel: string;
  totalCount: number;
  data: RewindItem[];
};

/** Section labels shown next to every Rewind serial badge (icon is rendered
 * separately by `rewindSectionIcon`, replacing the old emoji tags). */
const REWIND_TAGS: Record<DailyEntrySection | 'prayer', string> = {
  rhema: 'Rhema',
  devotion: 'Devotion',
  worship: 'Worship',
  prayer: 'Prayer',
};

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function DailyWalkScreen() {
  const motion = useMotion();
  const { theme, colors } = useAppTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const insets = useSafeAreaInsets();
  // A keyboard resize must never move the active text field by a whole week.
  const [showWeek, setShowWeek] = useState(() => Dimensions.get('screen').height >= 610);

  const H_PAD = 18;
  const editorScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const answerActions = useRef<React.ComponentRef<typeof View>>(null);
  const scrollY = useRef(0);
  const showAnswerActions = () => {
    answerActions.current?.measureInWindow((_, y, __, height) => {
      editorScroll.current?.measureInWindow((_, top, __, viewport) => {
        const overflow = y + height + 12 - top - viewport;
        if (overflow > 0)
          editorScroll.current?.scrollTo({ y: scrollY.current + overflow, animated: motion });
      });
    });
  };
  const today = todayIsoDate();
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIsoDate());
  const weekStart = useMemo(() => startOfWeek(selectedDate), [selectedDate]);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [rewindOpen, setRewindOpen] = useState(false);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof journalHistory>> | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const closeHistory = useCallback(() => {
    setRewindOpen(false);
    setHistory(null);
  }, []);
  const [savedDates, setSavedDates] = useState<string[]>([]);
  /** Rewind archive live-search + optional single-date filter. */
  const [rewindSearch, setRewindSearch] = useState('');
  const [rewindDateFilter, setRewindDateFilter] = useState<string | null>(null);
  const [rewindCalendarOpen, setRewindCalendarOpen] = useState(false);
  const [collapsedRewindDates, setCollapsedRewindDates] = useState<Record<string, boolean>>({});

  /** Which accordion card is expanded (single-open at a time). */
  const [openCard, setOpenCard] = useState<CardKey>('rhema');
  const [interacted, setInteracted] = useState(false);

  const [editingEntry, setEditingEntry] = useState<number | null>(null);
  const [editingPrayer, setEditingPrayer] = useState<number | null>(null);
  const [storedEntries, setEntries] = useState<DailyEntryRow[]>([]);
  const [verseRows, setVerseRows] = useState<DailyVerseRow[]>([]);
  const [storedPoints, setPoints] = useState<PrayerPointRow[]>([]);
  const entries = useMemo(
    () => storedEntries.filter((r) => r.id !== editingEntry),
    [editingEntry, storedEntries],
  );
  const points = useMemo(
    () => storedPoints.filter((r) => r.id !== editingPrayer),
    [editingPrayer, storedPoints],
  );
  const dayRef = useRef(selectedDate);

  /** Verse pending attachment to the next prayer request the user adds. */
  const [pendingPrayerVerse, setPendingPrayerVerse] = useState<VersePickResult | null>(null);
  /** Prayer intercepted by the "Mark Prayer as Answered" modal. */
  const [answeredPoint, setAnsweredPoint] = useState<PrayerPointRow | null>(null);

  const [prayerFilter, setPrayerFilter] = useState<PrayerFilter>('all');
  const [newSectionText, setNewSectionText] = useState<Record<DailyEntrySection, string>>({
    rhema: '',
    devotion: '',
    worship: '',
  });
  /** Composer-level highlight color per section (5-dot selector). */
  const [newSectionColor, setNewSectionColor] = useState<Record<DailyEntrySection, string | null>>({
    rhema: null,
    devotion: null,
    worship: null,
  });
  /** Highlight color staged for the next prayer request the user adds. */
  const [prayerDraftColor, setPrayerDraftColor] = useState<string | null>(null);
  const [newRequest, setNewRequest] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<number | null>(null);
  const [verseTarget, setVerseTarget] = useState<VerseTarget | null>(null);

  // --- Rhema composer draft ("What God Spoke to Me") -------------------------
  // The composer ALWAYS shows both controls: "Choose scripture" (+ the
  // attached ScriptureBox once a verse is picked) and "2. What God Spoke to Me
  // Through This Word" with the five highlight dots. Everything auto-saves:
  // typing (350ms debounce), colour taps, verse picks and notes write
  // straight to SQLite — no Save button exists.
  /** SQLite row id currently backing the composer draft (null = none yet). */
  const [activeRhemaDraftId, setActiveRhemaDraftId] = useState<number | null>(null);
  const [rhemaDraftText, setRhemaDraftText] = useState('');
  const [rhemaDraftColor, setRhemaDraftColor] = useState<string | null>(null);
  /** Verse currently attached to the composer's draft ScriptureBox. */
  const [rhemaDraftVerse, setRhemaDraftVerse] = useState<VersePickResult | null>(null);
  /** True for ~1.8s after every successful auto-save ("✓ Auto-saved" chip). */

  // Refs mirror the draft so debounce timers, insert callbacks and the flush
  // path always write the LATEST values regardless of stale closures.
  const activeRhemaDraftIdRef = useRef<number | null>(null);
  const rhemaDraftTextRef = useRef('');
  const rhemaDraftColorRef = useRef<string | null>(null);
  const rhemaSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Commit a pending debounced reflection so timer edits are never lost. */
  const flushRhemaDraft = useCallback(() => {
    if (rhemaSaveTimerRef.current) {
      clearTimeout(rhemaSaveTimerRef.current);
      rhemaSaveTimerRef.current = null;
      if (activeRhemaDraftIdRef.current !== null) {
        updateDailyEntry(activeRhemaDraftIdRef.current, { content: rhemaDraftTextRef.current });
      }
    }
  }, []);

  /**
   * Hand the composer to a fresh draft: stop the debounce, drop the verse,
   * colour and reflection, and unbind the SQLite row (it already lives in the
   * list as its own card). Called by "+ New Rhema" and on date changes.
   */
  const resetRhemaDraft = useCallback(() => {
    if (rhemaSaveTimerRef.current) {
      clearTimeout(rhemaSaveTimerRef.current);
      rhemaSaveTimerRef.current = null;
    }
    activeRhemaDraftIdRef.current = null;
    setActiveRhemaDraftId(null);
    rhemaDraftTextRef.current = '';
    setRhemaDraftText('');
    rhemaDraftColorRef.current = null;
    setRhemaDraftColor(null);
    setRhemaDraftVerse(null);
  }, []);

  /** Finalize the composer's entry ("+ New Rhema") and start a fresh draft. */
  const handleStartNewRhema = useCallback(() => {
    flushRhemaDraft();
    resetRhemaDraft();
    setEntries(getDailyEntriesForDate(selectedDate));
  }, [flushRhemaDraft, resetRhemaDraft, selectedDate, setEntries]);

  // --- Day loading ---------------------------------------------------------

  /** One-time legacy import: move `daily_devotions` text into serial entries. */
  const importLegacyDraft = useCallback((dateIso: string): DailyEntryRow[] => {
    const devotion = getDailyDevotion(dateIso);
    let rows = getDailyEntriesForDate(dateIso);
    const has = (section: DailyEntrySection) => rows.some((row) => row.section === section);
    if (devotion) {
      if (devotion.god_spoke_word?.trim() && !has('rhema')) {
        addDailyEntry({
          entry_date: dateIso,
          section: 'rhema',
          content: devotion.god_spoke_word,
          highlight_color: devotion.god_spoke_color,
        });
      }
      if (devotion.understanding_today?.trim() && !has('devotion')) {
        addDailyEntry({
          entry_date: dateIso,
          section: 'devotion',
          content: devotion.understanding_today,
        });
      }
      if (devotion.worship_prayer?.trim() && !has('worship')) {
        addDailyEntry({
          entry_date: dateIso,
          section: 'worship',
          content: devotion.worship_prayer,
        });
      }
      // Clear the legacy text so the import never repeats after a user delete.
      updateDailyDevotionFields(dateIso, {
        god_spoke_word: '',
        understanding_today: '',
        worship_prayer: '',
      });
      rows = getDailyEntriesForDate(dateIso);
    }
    return rows;
  }, []);

  // A composer owns a single row until New, a date change, or History.
  const draftIds = useRef<Partial<Record<DailyEntrySection, number>>>({});
  const prayerId = useRef<number | null>(null);
  const finishDrafts = useCallback(() => {
    draftIds.current = {};
    setEditingEntry(null);
    prayerId.current = null;
    setEditingPrayer(null);
    setNewSectionText({ devotion: '', worship: '', rhema: '' });
    setNewSectionColor({ devotion: null, worship: null, rhema: null });
    setNewRequest('');
    setPendingPrayerVerse(null);
    setPrayerDraftColor(null);
  }, []);
  const loadDay = useCallback(
    (dateIso: string) => {
      // The Rhema composer draft belongs to the day being left: commit its
      // pending reflection, then hand the composer to the new day.
      flushRhemaDraft();
      resetRhemaDraft();
      finishDrafts();
      setEntries(importLegacyDraft(dateIso));
      setVerseRows(getDailyVersesForDate(dateIso));
      setPoints(getPrayerPointsForDate(dateIso));
      setSelectedEntryId(null);
    },
    [
      flushRhemaDraft,
      importLegacyDraft,
      finishDrafts,
      resetRhemaDraft,
      setEntries,
      setPoints,
      setSelectedEntryId,
      setVerseRows,
    ],
  );

  const refreshSavedDates = useCallback(() => {
    setSavedDates(getSavedDailyWalkDates());
  }, []);

  /** Switching dates (chip tap / calendar): load the new day synchronously.
   *  Future dates are blocked everywhere — the walk is only writable for
   *  days up to and including today. */
  const changeDate = useCallback(
    (dateIso: string) => {
      if (dateIso > todayIsoDate()) return;
      dayRef.current = dateIso;
      setAnsweredPoint(null);
      setSelectedDate(dateIso);
      loadDay(dateIso);
      setCalendarOpen(false);
      closeHistory();
    },
    [loadDay, setCalendarOpen, setSelectedDate, closeHistory],
  );

  /**
   * Auto-save the Rhema composer to SQLite. If the draft already owns a row
   * (`activeRhemaDraftId`) the patch updates that exact row; otherwise the
   * patch INSERTS the row now — an empty reflection is fine — and stores the
   * new id so every later keystroke, colour tap or verse pick lands on the
   * SAME Rhema entry.
   */
  const upsertRhemaDraft = useCallback(
    (fields: {
      content?: string;
      highlight_color?: string | null;
      verse_ref?: string | null;
      verse_text?: string | null;
      verse_note?: string | null;
      verse_version_id?: string | null;
    }): number => {
      const draftId = activeRhemaDraftIdRef.current;
      if (draftId !== null) {
        updateDailyEntry(draftId, fields);
        return draftId;
      }
      const newId = addDailyEntry({
        entry_date: selectedDate,
        section: 'rhema',
        content: fields.content ?? rhemaDraftTextRef.current,
        highlight_color:
          'highlight_color' in fields ? (fields.highlight_color ?? null) : rhemaDraftColorRef.current,
        verse_ref: fields.verse_ref ?? null,
        verse_text: fields.verse_text ?? null,
        verse_note: fields.verse_note ?? null,
        verse_version_id: fields.verse_version_id ?? null,
      });
      activeRhemaDraftIdRef.current = newId;
      setActiveRhemaDraftId(newId);
      setSavedDates((prev) => (prev.includes(selectedDate) ? prev : [selectedDate, ...prev]));
      setEntries(getDailyEntriesForDate(selectedDate));
      return newId;
    },
    [selectedDate, setEntries],
  );

  /** 350ms-debounced auto-save of the draft reflection while typing. */
  const handleRhemaDraftTextChange = useCallback(
    (text: string) => {
      setRhemaDraftText(text);
      rhemaDraftTextRef.current = text;
      if (!text.trim() && !rhemaDraftVerse) {
        if (activeRhemaDraftIdRef.current !== null) {
          deleteDailyEntry(activeRhemaDraftIdRef.current, selectedDate, 'rhema');
          resetRhemaDraft();
          setEntries(getDailyEntriesForDate(selectedDate));
          refreshSavedDates();
        }
        return;
      }
      // Give the first keystroke a row immediately so a fast change of day
      // or an unmount can flush the draft to the correct date.
      if (activeRhemaDraftIdRef.current === null && text.trim()) {
        upsertRhemaDraft({ content: text });
        return;
      }
      if (rhemaSaveTimerRef.current) clearTimeout(rhemaSaveTimerRef.current);
      rhemaSaveTimerRef.current = setTimeout(() => {
        rhemaSaveTimerRef.current = null;
        upsertRhemaDraft({ content: text });
      }, 350);
    },
    [upsertRhemaDraft, resetRhemaDraft, selectedDate, rhemaDraftVerse, refreshSavedDates],
  );

  /** Tap a highlight dot: toggle the colour on the composer's draft row. */
  const handleRhemaDraftColor = useCallback(
    (hex: string) => {
      const nextColor = rhemaDraftColorRef.current === hex ? null : hex;
      rhemaDraftColorRef.current = nextColor;
      setRhemaDraftColor(nextColor);
      // With no row yet the stored colour rides along at insert time; once a
      // draft row exists the colour is persisted immediately.
      if (activeRhemaDraftIdRef.current !== null) {
        upsertRhemaDraft({ highlight_color: nextColor });
      }
    },
    [upsertRhemaDraft],
  );

  /** ScriptureBox note on the composer's attached verse (auto-persisted). */
  const handleRhemaDraftNoteChange = useCallback(
    (note: string) => {
      setRhemaDraftVerse((current) => (current ? { ...current, note } : current));
      upsertRhemaDraft({ verse_note: note });
    },
    [upsertRhemaDraft],
  );

  /** Detach the verse shown on the composer's draft ScriptureBox. */
  const detachRhemaDraftVerse = useCallback(() => {
    setRhemaDraftVerse(null);
    const draftId = activeRhemaDraftIdRef.current;
    if (draftId !== null) {
      updateDailyEntry(draftId, {
        verse_ref: null,
        verse_text: null,
        verse_note: null,
        verse_version_id: null,
      });
    }
  }, []);

  // Screen teardown: commit a pending debounced reflection so closing the
  // tab mid-keystroke never loses text.
  useEffect(() => {
    return () => {
      if (rhemaSaveTimerRef.current) {
        clearTimeout(rhemaSaveTimerRef.current);
        rhemaSaveTimerRef.current = null;
        if (activeRhemaDraftIdRef.current !== null) {
          updateDailyEntry(activeRhemaDraftIdRef.current, { content: rhemaDraftTextRef.current });
        }
      }
    };
  }, []);

  // One read per focus. A direct date change already calls loadDay.
  useFocusEffect(
    useCallback(() => {
      const day = dayRef.current;
      const frame = requestAnimationFrame(() => {
        if (dayRef.current !== day) return;
        setEntries(importLegacyDraft(day));
        setVerseRows(getDailyVersesForDate(day));
        setPoints(getPrayerPointsForDate(day));
        refreshSavedDates();
      });
      return () => {
        cancelAnimationFrame(frame);
        flushRhemaDraft();
      };
    }, [importLegacyDraft, refreshSavedDates, flushRhemaDraft]),
  );

  // --- Serial section points (Rhema / Devotion / Worship) --------------------

  const saveSection = (section: DailyEntrySection, text: string) => {
    setNewSectionText((prev) => ({ ...prev, [section]: text }));
    const id = draftIds.current[section];
    if (!text.trim()) {
      if (id != null) {
        deleteDailyEntry(id, selectedDate, section);
        delete draftIds.current[section];
        setEditingEntry(null);
        setEntries(getDailyEntriesForDate(selectedDate));
        refreshSavedDates();
      }
    } else if (id != null) updateDailyEntry(id, { content: text });
    else {
      draftIds.current[section] = addDailyEntry({
        entry_date: selectedDate,
        section,
        content: text,
        highlight_color: newSectionColor[section],
      });
      setEditingEntry(draftIds.current[section] ?? null);
      refreshSavedDates();
    }
  };
  const addSectionEntry = (section: DailyEntrySection) => {
    if (draftIds.current[section] == null) return;
    delete draftIds.current[section];
    setEditingEntry(null);
    setNewSectionText((prev) => ({ ...prev, [section]: '' }));
    setNewSectionColor((prev) => ({ ...prev, [section]: null }));
    setEntries(getDailyEntriesForDate(selectedDate));
  };

  /** Toggle a highlight dot on a section composer (5-color palette). */
  const toggleComposerColor = useCallback(
    (section: DailyEntrySection, hex: string) => {
      const id = draftIds.current[section];
      if (id != null)
        updateDailyEntry(id, { highlight_color: newSectionColor[section] === hex ? null : hex });
      setNewSectionColor((previous) => ({
        ...previous,
        [section]: previous[section] === hex ? null : hex,
      }));
    },
    [newSectionColor],
  );

  /** Toggle the highlight dot staged for the next prayer request. */
  const togglePrayerDraftColor = useCallback(
    (colorId: string) => {
      if (prayerId.current != null)
        updatePrayerPoint(prayerId.current, { color: prayerDraftColor === colorId ? null : colorId });
      setPrayerDraftColor((current) => (current === colorId ? null : colorId));
    },
    [prayerDraftColor],
  );

  const changeEntryContent = useCallback(
    (entry: DailyEntryRow, content: string) => {
      setEntries((previous) => previous.map((row) => (row.id === entry.id ? { ...row, content } : row)));
      updateDailyEntry(entry.id, { content });
    },
    [setEntries],
  );

  const toggleEntryColor = useCallback(
    (entry: DailyEntryRow, hex: string) => {
      const next = entry.highlight_color === hex ? null : hex;
      setEntries((previous) =>
        previous.map((row) => (row.id === entry.id ? { ...row, highlight_color: next } : row)),
      );
      updateDailyEntry(entry.id, { highlight_color: next });
    },
    [setEntries],
  );

  const removeEntry = useCallback(
    (entry: DailyEntryRow) => {
      deleteDailyEntry(entry.id, entry.entry_date, entry.section);
      setEntries(getDailyEntriesForDate(selectedDate));
      setSelectedEntryId(null);
    },
    [selectedDate, setEntries, setSelectedEntryId],
  );

  // --- Point-level verse attachment (all sections) ---------------------------

  const handleInsertVerse = useCallback(
    (result: VersePickResult) => {
      if (!verseTarget) return;
      const ref = `${result.bookName} ${result.chapter}:${result.verse}`;
      const fields = {
        verse_ref: ref,
        verse_text: verseTextForStorage(result),
        verse_note: result.note,
        verse_version_id: versionLabelFor(result),
      };
      if (verseTarget.kind === 'entry') {
        updateDailyEntry(verseTarget.entryId, fields);
        setEntries(getDailyEntriesForDate(selectedDate));
      } else if (verseTarget.kind === 'prayer') {
        updatePrayerPoint(verseTarget.pointId, fields);
        setPoints(getPrayerPointsForDate(selectedDate));
      } else if (verseTarget.kind === 'rhema-draft') {
        // Rhema composer flow: the picked Word auto-saves onto the composer's
        // draft — creating the SQLite row instantly when the reflection is
        // still empty, or attaching to the exact same entry when the user
        // typed first (`activeRhemaDraftId`). No Save button involved.
        setRhemaDraftVerse(result);
        const draftId = activeRhemaDraftIdRef.current;
        if (draftId !== null) {
          updateDailyEntry(draftId, fields);
        } else {
          const newId = addDailyEntry({
            entry_date: selectedDate,
            section: 'rhema',
            content: rhemaDraftTextRef.current,
            highlight_color: rhemaDraftColorRef.current,
            verse_ref: ref,
            verse_text: verseTextForStorage(result),
            verse_note: result.note || null,
            verse_version_id: versionLabelFor(result),
          });
          activeRhemaDraftIdRef.current = newId;
          setActiveRhemaDraftId(newId);
          setSavedDates((prev) => (prev.includes(selectedDate) ? prev : [selectedDate, ...prev]));
        }
        setEntries(getDailyEntriesForDate(selectedDate));
      } else if (verseTarget.kind === 'new-prayer') {
        setPendingPrayerVerse(result);
        if (prayerId.current != null) updatePrayerPoint(prayerId.current, fields);
        else {
          prayerId.current = addPrayerPoint({
            entry_date: selectedDate,
            request_text: newRequest,
            answered_date: null,
            color: prayerDraftColor,
            ...fields,
          });
          setEditingPrayer(prayerId.current);
          refreshSavedDates();
        }
      } else if (verseTarget.kind === 'answered-verse') {
        // Attach the thanksgiving verse AND stamp the prayer as answered.
        updatePrayerPoint(verseTarget.pointId, fields);
        setPrayerPointAnswered(verseTarget.pointId, true);
        setPoints(getPrayerPointsForDate(selectedDate));
      }
      setVerseTarget(null);
    },
    [
      newRequest,
      prayerDraftColor,
      refreshSavedDates,
      selectedDate,
      setEntries,
      setPoints,
      setPendingPrayerVerse,
      setVerseTarget,
      verseTarget,
    ],
  );

  const detachEntryVerse = useCallback(
    (entry: DailyEntryRow) => {
      updateDailyEntry(entry.id, {
        verse_ref: null,
        verse_text: null,
        verse_note: null,
        verse_version_id: null,
      });
      setEntries(getDailyEntriesForDate(selectedDate));
    },
    [selectedDate, setEntries],
  );

  const changeEntryVerseNote = useCallback(
    (entry: DailyEntryRow, note: string) => {
      setEntries((previous) =>
        previous.map((row) => (row.id === entry.id ? { ...row, verse_note: note } : row)),
      );
      updateDailyEntry(entry.id, { verse_note: note });
    },
    [setEntries],
  );

  // --- Legacy section-level verse cards (daily_verses rows) ------------------

  const changeVerseNote = useCallback(
    (verse: DailyVerseRow, note: string) => {
      setVerseRows((previous) => previous.map((row) => (row.id === verse.id ? { ...row, note } : row)));
      updateDailyVerseNote(verse.id, note);
    },
    [setVerseRows],
  );

  const removeVerseRow = useCallback(
    (verse: DailyVerseRow) => {
      deleteDailyVerse(verse.id);
      setVerseRows(getDailyVersesForDate(selectedDate));
    },
    [selectedDate, setVerseRows],
  );

  // --- Prayer points -----------------------------------------------------------

  const filteredPoints =
    prayerFilter === 'answered' ? points.filter((point) => point.is_answered === 1) : points;

  const answeredCount = points.filter((point) => point.is_answered === 1).length;

  function savePrayer(text: string, verse = pendingPrayerVerse) {
    setNewRequest(text);
    const id = prayerId.current;
    if (!text.trim() && !verse) {
      if (id != null) {
        deletePrayerPoint(id);
        prayerId.current = null;
        setEditingPrayer(null);
        setPoints(getPrayerPointsForDate(selectedDate));
        refreshSavedDates();
      }
    } else if (id != null)
      updatePrayerPoint(id, {
        request_text: text,
        ...(!verse
          ? { verse_ref: null, verse_note: null, verse_version_id: null, verse_text: null }
          : {}),
      });
    else {
      prayerId.current = addPrayerPoint({
        entry_date: selectedDate,
        request_text: text,
        answered_date: null,
        color: prayerDraftColor,
      });
      setEditingPrayer(prayerId.current);
      refreshSavedDates();
    }
  }
  const handleAddPoint = () => {
    if (prayerId.current == null) return;
    prayerId.current = null;
    setEditingPrayer(null);
    setNewRequest('');
    setPendingPrayerVerse(null);
    setPrayerDraftColor(null);
    setPoints(getPrayerPointsForDate(selectedDate));
  };

  const handleTogglePoint = useCallback(
    (point: PrayerPointRow) => {
      // Toggling ON asks about a thanksgiving verse first; OFF clears the stamp.
      if (point.is_answered !== 1) {
        Keyboard.dismiss();
        setAnsweredPoint((prev) => (prev?.id === point.id ? null : point));
        return;
      }
      setPrayerPointAnswered(point.id, false);
      setPoints(getPrayerPointsForDate(selectedDate));
    },
    [selectedDate, setAnsweredPoint, setPoints],
  );

  /** "Skip & Mark Answered" — answer without attaching a verse. */
  const handleSkipAnswered = useCallback(() => {
    if (answeredPoint) {
      setPrayerPointAnswered(answeredPoint.id, true);
      setPoints(getPrayerPointsForDate(selectedDate));
    }
    setAnsweredPoint(null);
  }, [answeredPoint, selectedDate, setAnsweredPoint, setPoints]);

  /** "📖 + Add Bible Verse & Mark Answered" — open the picker for the verse. */
  const handleAttachAnsweredVerse = useCallback(() => {
    const point = answeredPoint;
    setAnsweredPoint(null);
    if (point) setVerseTarget({ kind: 'answered-verse', pointId: point.id });
  }, [answeredPoint, setAnsweredPoint, setVerseTarget]);

  const handleDeletePoint = useCallback(
    (point: PrayerPointRow) => {
      deletePrayerPoint(point.id);
      setPoints(getPrayerPointsForDate(selectedDate));
    },
    [selectedDate, setPoints],
  );

  const detachPointVerse = useCallback(
    (point: PrayerPointRow) => {
      updatePrayerPoint(point.id, {
        verse_ref: null,
        verse_text: null,
        verse_note: null,
        verse_version_id: null,
      });
      setPoints(getPrayerPointsForDate(selectedDate));
    },
    [selectedDate, setPoints],
  );

  const changePointVerseNote = useCallback(
    (point: PrayerPointRow, note: string) => {
      setPoints((previous) =>
        previous.map((row) => (row.id === point.id ? { ...row, verse_note: note } : row)),
      );
      updatePrayerPoint(point.id, { verse_note: note });
    },
    [setPoints],
  );

  const changePointText = useCallback(
    (point: PrayerPointRow, requestText: string) => {
      setPoints((previous) =>
        previous.map((row) => (row.id === point.id ? { ...row, request_text: requestText } : row)),
      );
      updatePrayerPoint(point.id, { request_text: requestText });
    },
    [setPoints],
  );

  /** Toggle a highlight dot on a saved prayer point card (5-color palette). */
  const changePointColor = useCallback(
    (point: PrayerPointRow, colorId: string) => {
      const next = point.color === colorId ? null : colorId;
      setPoints((previous) =>
        previous.map((row) => (row.id === point.id ? { ...row, color: next } : row)),
      );
      updatePrayerPoint(point.id, { color: next });
    },
    [setPoints],
  );

  // --- Week strip -----------------------------------------------------------

  /** Fixed compact 7-day row for the week containing the selected date. */

  const selectedEntries = (section: DailyEntrySection) =>
    entries.filter((entry) => entry.section === section);
  const legacyVersesOf = (section: DailyEntrySection) =>
    verseRows.filter((row) => row.section === section);

  const placeholders: Record<DailyEntrySection, string> = {
    rhema: 'What stood out?',
    devotion: 'How will you live this out?',
    worship: 'What are you thankful for?',
  };

  // --- History archive + two-row header title -----------------------

  /**
   * Date-grouped archive backing History: every saved day holds its
   * serial points, legacy verse cards and prayer points, filtered by the live
   * search (content/verse_ref) and the optional calendar date filter.
   */
  useEffect(() => {
    if (!rewindOpen) return;
    let current = true;
    void journalHistory()
      .then((result) => {
        if (current) startTransition(() => setHistory(result));
      })
      .catch(() => {
        if (current) setHistoryFailed(true);
      });
    return () => {
      current = false;
    };
  }, [rewindOpen]);
  const searchTerm = useDeferredValue(rewindSearch.trim().toLowerCase());
  const rewindSections = useMemo<RewindSection[]>(() => {
    const query = searchTerm;
    const sections: RewindSection[] = [];
    if (!history || !rewindOpen) return [];
    const dates = [
      ...new Set([...history.entries.keys(), ...history.verses.keys(), ...history.points.keys()]),
    ]
      .filter((date) => !rewindDateFilter || date === rewindDateFilter)
      .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    for (const date of dates) {
      const items: RewindItem[] = [];
      for (const entry of history.entries.get(date) ?? []) {
        items.push({
          kind: 'entry',
          id: entry.id,
          tag: REWIND_TAGS[entry.section],
          text: entry.content,
          verseRef: entry.verse_ref,
          verseText: entry.verse_text,
          verseVersion: entry.verse_version_id,
          verseNote: entry.verse_note,
          highlightColor: entry.highlight_color,
          section: entry.section,
          isAnswered: 0,
          answeredDate: null,
          requestedDate: entry.entry_date,
        });
      }
      for (const verse of history.verses.get(date) ?? []) {
        items.push({
          kind: 'verse',
          id: verse.id,
          tag: REWIND_TAGS[verse.section],
          text: verse.verse_text ?? '',
          verseRef: verse.verse_ref,
          verseText: verse.verse_text,
          verseVersion: verse.version_short_name ?? null,
          verseNote: verse.note,
          highlightColor: null,
          section: verse.section,
          isAnswered: 0,
          answeredDate: null,
          requestedDate: verse.entry_date,
        });
      }
      for (const point of history.points.get(date) ?? []) {
        items.push({
          kind: 'prayer',
          id: point.id,
          tag: REWIND_TAGS.prayer,
          text: point.request_text,
          verseRef: point.verse_ref,
          verseText: point.verse_text,
          verseVersion: point.verse_version_id,
          verseNote: point.verse_note,
          // Task 5 — prayer colors tint the Rewind archives too ('amber' ids).
          highlightColor: point.color,
          section: 'prayer',
          // Task 3 — answered status + dates drive the Rewind status pill.
          isAnswered: point.is_answered,
          answeredDate: point.answered_at ?? point.answered_date,
          requestedDate: point.entry_date,
        });
      }
      const matches = query
        ? items.filter(
            (item) =>
              item.text.toLowerCase().includes(query) ||
              [item.verseRef, item.verseNote, item.verseText, item.tag].some((value) =>
                value?.toLowerCase().includes(query),
              ),
          )
        : items;
      if (matches.length === 0) continue;
      sections.push({
        date,
        dateIso: date,
        dateLabel: formatShortDate(date),
        totalCount: matches.length,
        data: matches,
      });
    }
    return sections;
  }, [rewindOpen, rewindDateFilter, searchTerm, history]);
  const rewindDateGroups = rewindSections;
  const monthActivity = useMemo(() => {
    const date = isoToDate(selectedDate);
    const prefix = selectedDate.slice(0, 8);
    const days = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    const logged = new Set(savedDates.filter((d) => d.startsWith(prefix)));
    const month = date.toLocaleDateString(undefined, {
      month: 'long',
      year: date.getFullYear() !== isoToDate(today).getFullYear() ? 'numeric' : undefined,
    });
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${month}, ${logged.size} journal days. Open calendar`}
        onPress={() => setCalendarOpen(true)}
        style={{ paddingVertical: 14, gap: 12 }}
      >
        <View style={kit.row}>
          <Text style={{ fontSize: 17, fontWeight: '600', color: theme.text, flex: 1 }}>{month}</Text>
          <Text style={{ fontSize: 14, color: theme.textMuted }}>
            {logged.size} {logged.size === 1 ? 'day' : 'days'} journaled
          </Text>
          <Glyph name="next" color={theme.textMuted} size={15} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 28 }}>
          {Array.from({ length: days }, (_, i) => {
            const iso = prefix + String(i + 1).padStart(2, '0');
            const filled = logged.has(iso);
            return (
              <View
                key={iso}
                style={{
                  flex: 1,
                  borderRadius: 4,
                  height: filled ? 26 : iso === selectedDate ? 19 : 9,
                  backgroundColor: filled
                    ? theme.primary
                    : iso === selectedDate
                      ? theme.text
                      : theme.border,
                  opacity: iso > today ? 0.45 : 1,
                }}
              />
            );
          })}
        </View>
      </Pressable>
    );
  }, [selectedDate, savedDates, theme, today]);
  const allDaysOpen = rewindDateGroups.every((g) => !collapsedRewindDates[g.dateIso]);
  const rewindItemTotal = rewindSections.reduce((sum, section) => sum + section.data.length, 0);

  const renderedRewindSections = useMemo(() => {
    return rewindSections.map((section) => ({
      ...section,
      key: section.dateIso,
      data: collapsedRewindDates[section.dateIso] ? [] : section.data,
    }));
  }, [rewindSections, collapsedRewindDates]);

  /** Row-1 badge label: `Today • Wed, Nov 4` or `Mon, Nov 2, 2026`. */
  const dateBadgeLabel = useMemo(() => {
    const date = isoToDate(selectedDate);
    if (selectedDate === today) {
      return `Today • ${WEEKDAY_ABBRS[date.getDay()]}, ${MONTH_ABBRS[date.getMonth()]} ${date.getDate()}`;
    }
    return `${WEEKDAY_ABBRS[date.getDay()]}, ${MONTH_ABBRS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  }, [selectedDate, today]);

  /** Week navigation can never move past the current week. */
  const weekContainsToday = weekDates(weekStart).includes(today);

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: theme.surface, width: '100%', maxWidth: 820, alignSelf: 'center' },
      ]}
    >
      <AppHeader
        title="Journal"
        right={
          <Action
            label="History"
            small
            icon="history"
            onPress={() => {
              Keyboard.dismiss();
              flushRhemaDraft();
              setHistoryFailed(false);
              setRewindOpen(true);
            }}
          />
        }
      />
      <View style={{ backgroundColor: theme.surface }}>
        <View style={[styles.weekSwitcher, { marginHorizontal: H_PAD }]}>
          <ScalePressable
            style={styles.weekSwitcherArrow}
            onPress={() => changeDate(isoShifted(selectedDate, -7))}
            accessibilityRole="button"
            accessibilityLabel="Previous week"
          >
            <ChevronLeftSvg size={20} color={theme.text} />
          </ScalePressable>
          <View style={styles.weekSwitcherCenter}>
            <Pressable
              style={[kit.row, { minHeight: 44, flexShrink: 1 }]}
              onPress={() => setCalendarOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Choose journal date"
            >
              <Glyph name="calendar" size={18} color={theme.primary} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.weekSwitcherLabel, { flexShrink: 1 }]}
              >
                {dateBadgeLabel}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showWeek ? 'Collapse week' : 'Expand week'}
              accessibilityState={{ expanded: showWeek }}
              onPress={() => setShowWeek((v) => !v)}
              style={{
                width: 44,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Chevron open={showWeek} />
            </Pressable>
            {Boolean(selectedDate !== today) ? (
              <ScalePressable
                style={styles.todayPill}
                onPress={() => changeDate(today)}
                accessibilityRole="button"
                accessibilityLabel="Jump to today"
              >
                <Text style={styles.todayPillText}>↺ Today</Text>
              </ScalePressable>
            ) : null}
          </View>
          <ScalePressable
            style={[
              styles.weekSwitcherArrow,
              weekContainsToday ? styles.weekSwitcherArrowDisabled : null,
            ]}
            onPress={() => {
              const nextDate = isoShifted(selectedDate, 7);
              changeDate(nextDate <= today ? nextDate : today);
            }}
            disabled={weekContainsToday}
            accessibilityRole="button"
            accessibilityLabel="Next week"
          >
            <ChevronRightSvg size={20} color={theme.text} />
          </ScalePressable>
        </View>
        <Fold open={showWeek}>
          <View style={[styles.strip, { marginHorizontal: H_PAD, gap: 3 }]}>
            {weekDates(weekStart).map((dateIso) => {
              const active = dateIso === selectedDate;
              const isToday = dateIso === today;
              const isFuture = dateIso > today;
              const date = isoToDate(dateIso);
              return (
                <ScalePressable
                  key={dateIso}
                  style={[
                    styles.dayCard,
                    { flex: 1 },
                    active ? styles.dayCardActive : null,
                    isFuture ? styles.dayCardDisabled : null,
                  ]}
                  onPress={() => changeDate(dateIso)}
                  disabled={isFuture}
                  accessibilityRole="button"
                  accessibilityLabel={`Select date ${dateIso}`}
                >
                  <Text
                    style={[
                      styles.dayCardWeekday,
                      active ? styles.dayCardTextActive : null,
                      !active && isToday ? styles.dayCardWeekdayToday : null,
                    ]}
                  >
                    {WEEKDAY_NAMES[(date.getDay() + 6) % 7]}
                  </Text>
                  <Text
                    style={[
                      styles.dayCardNumber,
                      active ? styles.dayCardTextActive : null,
                      !active && isToday ? styles.dayCardNumberToday : null,
                    ]}
                  >
                    {date.getDate()}
                  </Text>
                  {savedDates.includes(dateIso) && (
                    <View
                      style={{
                        width: 4,
                        height: 4,
                        borderRadius: 2,
                        backgroundColor: active ? theme.primaryForeground : theme.primary,
                        marginTop: 2,
                      }}
                    />
                  )}
                </ScalePressable>
              );
            })}
          </View>
        </Fold>
        <View style={{ marginHorizontal: H_PAD, marginVertical: 6 }}>
          <Segments
            labels={['Rhema', 'Devotion', 'Worship', 'Prayer']}
            index={['rhema', 'devotion', 'worship', 'prayer'].indexOf(openCard)}
            onSelect={(i) => {
              const k: CardKey = (['rhema', 'devotion', 'worship', 'prayer'] as const)[i];
              if (k === openCard) return;
              if (openCard === 'prayer') handleAddPoint();
              else addSectionEntry(openCard);
              setInteracted(true);
              setAnsweredPoint(null);
              setOpenCard(k);
            }}
          />
        </View>
      </View>
      <Animated.View
        entering={interacted && motion ? paneEntry : undefined}
        key={openCard + selectedDate}
        style={{ flex: 1 }}
      >
        <ScrollView
          ref={editorScroll}
          scrollEventThrottle={64}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
          }}
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={styles.cards}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Card 1: Rhema — sparkle icon + 5 pastel color dots */}
          {openCard === 'rhema' && (
            <JournalSection
              styles={styles}
              icon={<SparkleRhemaSvg size={18} color={theme.primary} />}
              title="What did God speak to you?"
              badge={selectedEntries('rhema').length}
            >
              {/* Rhema composer — "Choose scripture" and "2. What God Spoke to
            Me Through This Word" are ALWAYS visible together. The reflection,
            verse picks, note and colour auto-save to SQLite (350ms typing
            debounce; verse/colour/note persist instantly) — no Save button.
            "+ New Rhema" finalizes the draft so several entries per day are
            effortless. */}
              <View style={styles.rhemaComposer}>
                {/* 1 — Word of God (+ attached ScriptureBox while a verse is picked) */}
                <ScalePressable
                  style={styles.attachChipPrompt}
                  onPress={() => setVerseTarget({ kind: 'rhema-draft' })}
                  accessibilityRole="button"
                  accessibilityLabel="Select Word of God — pick a Bible verse for this Rhema"
                >
                  <Text numberOfLines={1} style={styles.attachChipPromptText}>
                    ＋ Choose scripture
                  </Text>
                </ScalePressable>
                {Boolean(rhemaDraftVerse) ? (
                  <ScriptureBox
                    theme={theme}
                    styles={styles}
                    reference={
                      rhemaDraftVerse
                        ? `${rhemaDraftVerse.bookName} ${rhemaDraftVerse.chapter}:${rhemaDraftVerse.verse}`
                        : ''
                    }
                    versionLabel={rhemaDraftVerse ? versionLabelFor(rhemaDraftVerse) : ''}
                    text={rhemaDraftVerse ? verseTextForStorage(rhemaDraftVerse) : ''}
                    note={rhemaDraftVerse?.note ?? ''}
                    onNoteChange={handleRhemaDraftNoteChange}
                    onDetach={detachRhemaDraftVerse}
                    onChangeVerse={() => setVerseTarget({ kind: 'rhema-draft' })}
                  />
                ) : null}
                {/* 2 — What God Spoke to Me (auto-saved while typing) */}

                <TextInput
                  underlineColorAndroid="transparent"
                  style={[
                    styles.pointInput,
                    {
                      minHeight: 110,
                      borderWidth: 0,
                      backgroundColor: 'transparent',
                      paddingHorizontal: 0,
                      lineHeight: 28,
                      fontSize: 19,
                    },
                  ]}
                  value={rhemaDraftText}
                  onChangeText={handleRhemaDraftTextChange}
                  placeholder="Write a thought…"
                  placeholderTextColor={theme.textMuted}
                  multiline
                />
                <View style={styles.composerActionBar}>
                  <View style={styles.composerDots}>
                    {HIGHLIGHT_COLORS.map((color) => {
                      const active = rhemaDraftColor === color.hex;
                      return (
                        <ScalePressable
                          key={color.key}
                          style={[
                            styles.composerColorDot,
                            { backgroundColor: color.hex },
                            active ? styles.colorDotActive : null,
                          ]}
                          onPress={() => handleRhemaDraftColor(color.hex)}
                          accessibilityRole="button"
                          accessibilityLabel={`Highlight Rhema draft in ${color.englishName}`}
                        />
                      );
                    })}
                  </View>
                  <View style={styles.composerActions}>
                    {Boolean(rhemaDraftText.trim().length > 0 || rhemaDraftVerse) ? (
                      <ScalePressable
                        style={styles.composerAddButton}
                        onPress={handleStartNewRhema}
                        accessibilityRole="button"
                        accessibilityLabel="Add a new Rhema entry"
                      >
                        <Text style={styles.composerAddText}>+ New</Text>
                      </ScalePressable>
                    ) : null}
                  </View>
                </View>
              </View>
              {/* Saved cards for the day — the composer's own draft row stays inside
            the composer above (never duplicated below it). */}
              <EntrySectionBody
                theme={theme}
                styles={styles}
                section="rhema"
                entries={selectedEntries('rhema').filter((entry) => entry.id !== activeRhemaDraftId)}
                legacyVerses={legacyVersesOf('rhema')}
                newEntryText={newSectionText.rhema}
                placeholder={placeholders.rhema}
                composerColor={newSectionColor.rhema}
                onComposerColorChange={(hex) => toggleComposerColor('rhema', hex)}
                selectedEntryId={selectedEntryId}
                onSelectEntry={(id) => setSelectedEntryId(id)}
                onAddEntry={addSectionEntry}
                onNewEntryTextChange={(text) =>
                  setNewSectionText((previous) => ({ ...previous, rhema: text }))
                }
                onEntryContentChange={changeEntryContent}
                onEntryColorToggle={toggleEntryColor}
                onRemoveEntry={removeEntry}
                onAttachVerse={(entry) => setVerseTarget({ kind: 'entry', entryId: entry.id })}
                onDetachEntryVerse={detachEntryVerse}
                onEntryVerseNoteChange={changeEntryVerseNote}
                onNoteChange={changeVerseNote}
                onRemoveVerse={removeVerseRow}
                hideComposer
              />
            </JournalSection>
          )}

          {/* Card 2: Daily Devotion */}
          {openCard === 'devotion' && (
            <JournalSection
              styles={styles}
              icon={<BibleBookSvg size={18} color={theme.primary} />}
              title="What did you learn?"
              badge={selectedEntries('devotion').length}
            >
              <EntrySectionBody
                theme={theme}
                styles={styles}
                section="devotion"
                entries={selectedEntries('devotion')}
                legacyVerses={legacyVersesOf('devotion')}
                newEntryText={newSectionText.devotion}
                placeholder={placeholders.devotion}
                composerColor={newSectionColor.devotion}
                onComposerColorChange={(hex) => toggleComposerColor('devotion', hex)}
                selectedEntryId={selectedEntryId}
                onSelectEntry={(id) => setSelectedEntryId(id)}
                onAddEntry={addSectionEntry}
                onNewEntryTextChange={(text) => saveSection('devotion', text)}
                onEntryContentChange={changeEntryContent}
                onEntryColorToggle={toggleEntryColor}
                onRemoveEntry={removeEntry}
                onAttachVerse={(entry) => setVerseTarget({ kind: 'entry', entryId: entry.id })}
                onDetachEntryVerse={detachEntryVerse}
                onEntryVerseNoteChange={changeEntryVerseNote}
                onNoteChange={changeVerseNote}
                onRemoveVerse={removeVerseRow}
              />
            </JournalSection>
          )}

          {/* Card 3: Prayer & Worship — heart to God */}
          {openCard === 'worship' && (
            <JournalSection
              styles={styles}
              icon={<PrayerHandsSvg size={18} color={theme.primary} />}
              title="Prayer and thanksgiving"
              badge={selectedEntries('worship').length}
            >
              <EntrySectionBody
                theme={theme}
                styles={styles}
                section="worship"
                entries={selectedEntries('worship')}
                legacyVerses={legacyVersesOf('worship')}
                newEntryText={newSectionText.worship}
                placeholder={placeholders.worship}
                composerColor={newSectionColor.worship}
                onComposerColorChange={(hex) => toggleComposerColor('worship', hex)}
                selectedEntryId={selectedEntryId}
                onSelectEntry={(id) => setSelectedEntryId(id)}
                onAddEntry={addSectionEntry}
                onNewEntryTextChange={(text) => saveSection('worship', text)}
                onEntryContentChange={changeEntryContent}
                onEntryColorToggle={toggleEntryColor}
                onRemoveEntry={removeEntry}
                onAttachVerse={(entry) => setVerseTarget({ kind: 'entry', entryId: entry.id })}
                onDetachEntryVerse={detachEntryVerse}
                onEntryVerseNoteChange={changeEntryVerseNote}
                onNoteChange={changeVerseNote}
                onRemoveVerse={removeVerseRow}
              />
            </JournalSection>
          )}

          {/* Card 4: Prayer requests (checklist + Answered) */}
          {openCard === 'prayer' && (
            <JournalSection
              styles={styles}
              icon={<ChecklistSvg size={18} color={theme.primary} />}
              title="Prayer requests"
              badge={points.length}
            >
              {/* Add a request for this date (optional verse attached at add time) */}
              {pendingPrayerVerse ? (
                <View style={styles.scriptureBox}>
                  <View style={styles.scriptureHeader}>
                    <Text numberOfLines={1} style={styles.scriptureRef}>
                      📖 {pendingPrayerVerse.bookName} {pendingPrayerVerse.chapter}:
                      {pendingPrayerVerse.verse}
                    </Text>
                    <Pressable
                      hitSlop={6}
                      onPress={() => {
                        setPendingPrayerVerse(null);
                        savePrayer(newRequest, null);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Remove the verse attached to this new prayer"
                    >
                      <Text style={styles.scriptureRemove}>✕</Text>
                    </Pressable>
                  </View>
                  <VerseRows
                    rows={
                      pendingPrayerVerse.verses.length > 0
                        ? pendingPrayerVerse.verses.map((verse) => ({
                            verse: verse.verse,
                            text: verse.text,
                          }))
                        : [{ verse: null, text: pendingPrayerVerse.text }]
                    }
                    rtl={isRtlVersionLabel(
                      pendingPrayerVerse.languageName || pendingPrayerVerse.versionShortName,
                    )}
                  />
                  <View style={styles.languageBadge}>
                    <Text numberOfLines={1} style={styles.languageBadgeText}>
                      {pendingPrayerVerse.languageName || '—'} • {pendingPrayerVerse.versionShortName}
                    </Text>
                  </View>
                </View>
              ) : null}
              <View style={styles.addRow}>
                <TextInput
                  underlineColorAndroid="transparent"
                  multiline
                  style={[
                    styles.addInput,
                    {
                      minHeight: 142,
                      fontSize: 19,
                      lineHeight: 28,
                      paddingHorizontal: 0,
                      borderWidth: 0,
                      backgroundColor: 'transparent',
                      textAlignVertical: 'top',
                    },
                  ]}
                  placeholder="What are you praying for?"
                  placeholderTextColor={theme.textMuted}
                  value={newRequest}
                  onChangeText={(v) => savePrayer(v)}
                />
              </View>
              {editingPrayer !== null && (
                <Pressable
                  style={[styles.attachChip, { minHeight: 42, justifyContent: 'center' }]}
                  accessibilityRole="button"
                  onPress={() => {
                    const active = getPrayerPointsForDate(selectedDate).find(
                      (p) => p.id === editingPrayer,
                    );
                    if (active) {
                      handleAddPoint();
                      handleTogglePoint(active);
                    }
                  }}
                >
                  <Text style={{ color: theme.primary }}>Mark answered</Text>
                </Pressable>
              )}
              <View style={styles.composerActionBar}>
                <View style={styles.composerDots}>
                  {HIGHLIGHT_COLORS.map((color) => {
                    const active = prayerDraftColor === color.id;
                    return (
                      <ScalePressable
                        key={color.key}
                        style={[
                          styles.composerColorDot,
                          { backgroundColor: color.hex },
                          active ? styles.colorDotActive : null,
                        ]}
                        onPress={() => togglePrayerDraftColor(color.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Highlight new prayer requests in ${color.englishName}`}
                      />
                    );
                  })}
                </View>
                <View style={styles.composerActions}>
                  {(!!newRequest.trim() || !!pendingPrayerVerse) && (
                    <ScalePressable
                      style={styles.composerAddButton}
                      onPress={handleAddPoint}
                      accessibilityRole="button"
                      accessibilityLabel="Start another prayer request"
                    >
                      <Text style={styles.composerAddText}>+ New</Text>
                    </ScalePressable>
                  )}
                </View>
              </View>
              <ScalePressable
                style={styles.attachChip}
                onPress={() => setVerseTarget({ kind: 'new-prayer' })}
                accessibilityRole="button"
                accessibilityLabel={
                  pendingPrayerVerse
                    ? 'Change the verse attached to this new prayer'
                    : 'Attach a Bible verse to this new prayer'
                }
              >
                <PlusVerseSvg size={13} color={theme.primary} />
                <Text style={styles.attachChipText}>
                  {pendingPrayerVerse ? 'Change verse' : 'Attach verse'}
                </Text>
              </ScalePressable>

              {points.length > 0 && (
                <Segments
                  labels={[`All (${points.length})`, `Answered (${answeredCount})`]}
                  index={prayerFilter === 'all' ? 0 : 1}
                  onSelect={(i) => setPrayerFilter(i === 0 ? 'all' : 'answered')}
                />
              )}
              {filteredPoints.length === 0 ? (
                points.length > 0 && prayerFilter === 'answered' ? (
                  <Text style={styles.emptyPoints}>No answered prayers for this day yet.</Text>
                ) : null
              ) : (
                filteredPoints.map((point, index) => {
                  const answered = point.is_answered === 1;
                  // Task 5 — the picked highlight color tints the saved prayer
                  // card (bg / border / badge / text) just like the other
                  // sections, in both the main view and Rewind.
                  const pointHighlight = point.color
                    ? getHighlightStyle(point.color, theme.isDark)
                    : null;
                  // Narrowed verse locals keep the Boolean(...) child gates both
                  // crash-proof (empty strings never leak into <View>) and
                  // type-safe for the strictly-typed ScriptureBox props.
                  const pointVerseText = point.verse_text ?? '';
                  const pointVerseRef = point.verse_ref ?? '';
                  const hasPointVerse = Boolean(
                    pointVerseText.trim().length > 0 && pointVerseRef.trim().length > 0,
                  );
                  return (
                    <View key={point.id} style={styles.pointStack}>
                      <View
                        style={[
                          styles.pointBlock,
                          answered ? styles.pointBlockAnswered : null,
                          pointHighlight
                            ? {
                                backgroundColor: pointHighlight.backgroundColor,
                                borderColor: pointHighlight.borderColor,
                                borderLeftWidth: 3,
                              }
                            : null,
                        ]}
                      >
                        <View style={styles.pointTopRow}>
                          <SerialBadge
                            number={index + 1}
                            color={pointHighlight?.backgroundColor}
                            textColor={pointHighlight?.textColor}
                            borderColor={pointHighlight?.borderColor}
                          />
                          <TextInput
                            underlineColorAndroid="transparent"
                            style={[
                              styles.pointInput,
                              pointHighlight ? { color: pointHighlight.textColor } : null,
                            ]}
                            value={point.request_text}
                            onChangeText={(text) => changePointText(point, text)}
                            placeholder="What are you praying for?"
                            placeholderTextColor={theme.textMuted}
                            multiline
                          />
                          <ScalePressable
                            style={[styles.checkBox, answered ? styles.checkBoxActive : null]}
                            onPress={() => handleTogglePoint(point)}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: answered }}
                            accessibilityLabel={`Mark "${point.request_text}" as ${answered ? 'pending' : 'answered'}`}
                          >
                            {answered ? <Text style={styles.checkMark}>✓</Text> : null}
                          </ScalePressable>
                          <Pressable
                            style={styles.pointRemove}
                            hitSlop={8}
                            onPress={() => handleDeletePoint(point)}
                            accessibilityRole="button"
                            accessibilityLabel={`Delete prayer point "${point.request_text}"`}
                          >
                            <Text style={styles.pointRemoveIcon}>✕</Text>
                          </Pressable>
                        </View>
                        {answeredPoint?.id === point.id && (
                          <Animated.View
                            ref={answerActions}
                            onLayout={showAnswerActions}
                            entering={motion ? paneEntry : undefined}
                            style={{ paddingVertical: 8, gap: 8 }}
                          >
                            <View style={[kit.row, { justifyContent: 'space-between' }]}>
                              <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600' }}>
                                Mark as answered?
                              </Text>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Cancel marking answered"
                                style={kit.tap}
                                onPress={() => setAnsweredPoint(null)}
                              >
                                <Glyph name="close" size={17} color={theme.textMuted} />
                              </Pressable>
                            </View>
                            <Action label="Mark answered" solid onPress={handleSkipAnswered} />
                            <Action
                              label="Attach a verse and mark answered"
                              icon="book"
                              onPress={handleAttachAnsweredVerse}
                            />
                          </Animated.View>
                        )}
                        {/* Task 5 — always-visible 5-color dots on each saved
                        prayer card (color applies in this view + Rewind). */}
                        <View style={styles.rhemaInlineColorRow}>
                          {HIGHLIGHT_COLORS.map((color) => {
                            const active = point.color === color.id;
                            return (
                              <ScalePressable
                                key={color.key}
                                style={[
                                  styles.colorDot,
                                  { backgroundColor: color.hex },
                                  active ? styles.colorDotActive : null,
                                ]}
                                onPress={() => changePointColor(point, color.id)}
                                accessibilityRole="button"
                                accessibilityLabel={`Highlight prayer point ${index + 1} in ${color.englishName}`}
                              />
                            );
                          })}
                        </View>
                        {Boolean(answered && point.answered_date) ? (
                          <Text style={styles.pointAnsweredDate}>
                            ✓ Answered · {point.answered_date}
                          </Text>
                        ) : null}
                        {hasPointVerse ? (
                          <ScriptureBox
                            theme={theme}
                            styles={styles}
                            reference={pointVerseRef}
                            versionLabel={point.verse_version_id ?? ''}
                            text={pointVerseText}
                            note={point.verse_note ?? ''}
                            onNoteChange={(note) => changePointVerseNote(point, note)}
                            onDetach={() => detachPointVerse(point)}
                            onChangeVerse={() => setVerseTarget({ kind: 'prayer', pointId: point.id })}
                          />
                        ) : (
                          <ScalePressable
                            style={styles.attachChipPrompt}
                            onPress={() => setVerseTarget({ kind: 'prayer', pointId: point.id })}
                            accessibilityRole="button"
                            accessibilityLabel={`Add supporting Bible verse to Point ${index + 1}`}
                          >
                            <Text numberOfLines={1} style={styles.attachChipPromptText}>
                              ＋ Attach verse
                            </Text>
                          </ScalePressable>
                        )}
                      </View>
                    </View>
                  );
                })
              )}
            </JournalSection>
          )}
          {monthActivity}
        </ScrollView>
      </Animated.View>

      {/* Journal archive */}
      <Overlay visible={rewindOpen} onClose={closeHistory}>
        <View style={[styles.rewindScreen, { backgroundColor: colors.background }]}>
          <AppHeader
            title="History"
            left={
              <Pressable
                style={kit.tap}
                onPress={closeHistory}
                accessibilityRole="button"
                accessibilityLabel="Close saved days archive"
              >
                <Glyph name="back" color={theme.primary} size={26} />
              </Pressable>
            }
            right={
              <Pressable
                style={kit.tap}
                accessibilityLabel="Filter the archive by date"
                accessibilityRole="button"
                onPress={() => setRewindCalendarOpen(true)}
              >
                <Glyph name="calendar" size={22} color={rewindDateFilter ? theme.primary : theme.text} />
              </Pressable>
            }
          />
          <View style={{ flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
            {/* Live search over Rhema / Devotion / Worship / Prayer notes */}
            <View style={styles.rewindSearchRow}>
              <TextInput
                underlineColorAndroid="transparent"
                style={styles.rewindSearchInput}
                placeholder="Search journal"
                placeholderTextColor={theme.textMuted}
                value={rewindSearch}
                onChangeText={setRewindSearch}
                returnKeyType="search"
              />
              {Boolean(rewindSearch) ? (
                <Pressable
                  onPress={() => setRewindSearch('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <Text style={styles.rewindSearchClearIcon}>✕</Text>
                </Pressable>
              ) : null}
            </View>

            {rewindDateGroups.length > 1 && (
              <View style={styles.rewindControlBar}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.rewindControlBarLabel}>
                  {rewindDateGroups.length} days · {rewindItemTotal} entries
                </Text>
                <GroupAction
                  noun="entries"
                  open={allDaysOpen}
                  toggle={() => {
                    if (!allDaysOpen) {
                      setCollapsedRewindDates({});
                      return;
                    }
                    setCollapsedRewindDates(
                      Object.fromEntries(rewindDateGroups.map((g) => [g.dateIso, true])),
                    );
                  }}
                />
              </View>
            )}

            {/* Single-date calendar filter chip */}
            {Boolean(rewindDateFilter) ? (
              <ScalePressable
                style={styles.rewindFilterChip}
                onPress={() => setRewindDateFilter(null)}
                accessibilityRole="button"
                accessibilityLabel="Clear the date filter"
              >
                <View style={kit.row}>
                  <Text style={styles.rewindFilterChipText}>{formatShortDate(rewindDateFilter!)}</Text>
                  <Glyph name="close" size={15} color={theme.primary} />
                </View>
              </ScalePressable>
            ) : null}

            {/* Date-grouped archive list with collapsible accordion headers */}
            <SectionList
              style={styles.rewindList}
              contentContainerStyle={[styles.rewindListContent, { paddingBottom: insets.bottom + 28 }]}
              initialNumToRender={7}
              maxToRenderPerBatch={6}
              windowSize={5}
              CellRendererComponent={MovingCell}
              sections={renderedRewindSections}
              extraData={collapsedRewindDates}
              keyExtractor={(item) => `${item.kind}-${item.id}`}
              renderSectionHeader={({ section }) => {
                const isCollapsed = Boolean(collapsedRewindDates[section.dateIso]);
                return (
                  <View style={styles.rewindSectionHeader}>
                    <ScalePressable
                      style={styles.rewindSectionAccordion}
                      onPress={() => {
                        // Default state is expanded: an untouched key (undefined)
                        // means expanded, first tap collapses it explicitly.
                        setCollapsedRewindDates((prev) => {
                          const currentIsCollapsed =
                            prev[section.dateIso] !== undefined ? prev[section.dateIso] : false;
                          return { ...prev, [section.dateIso]: !currentIsCollapsed };
                        });
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: !isCollapsed }}
                      accessibilityLabel={`${isCollapsed ? 'Expand' : 'Collapse'} ${section.dateLabel}`}
                    >
                      <Chevron open={!isCollapsed} />
                      <Text numberOfLines={2} style={styles.rewindSectionDate}>
                        {section.dateLabel}
                      </Text>
                      <View style={styles.rewindGroupBadge}>
                        <Text style={styles.rewindGroupBadgeText}>{section.totalCount}</Text>
                      </View>
                    </ScalePressable>
                    <ScalePressable
                      style={styles.rewindOpenDayButton}
                      onPress={() => {
                        const first = rewindSections.find((group) => group.date === section.date)
                          ?.data[0];
                        changeDate(section.date);
                        if (first) {
                          setOpenCard(first.section);
                          if (first.section === 'prayer') setPrayerFilter('all');
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Open day ${section.dateLabel}`}
                    >
                      <Glyph name="next" size={15} color={theme.primary} />
                    </ScalePressable>
                  </View>
                );
              }}
              renderItem={({ item }) => <RewindItemCard item={item} theme={theme} styles={styles} />}
              ListEmptyComponent={
                historyFailed ? (
                  <Text style={styles.rewindEmpty}>Couldn’t load history. Reopen to try again.</Text>
                ) : !history ? (
                  <ActivityIndicator style={{ marginTop: 36 }} color={theme.primary} />
                ) : savedDates.length === 0 ? (
                  <Text style={styles.rewindEmpty}>Your saved days will appear here.</Text>
                ) : (
                  <Text style={styles.rewindEmpty}>No saved notes match your search.</Text>
                )
              }
            />
          </View>
        </View>
      </Overlay>

      {/* Calendar filter inside Rewind (does not change the main date) */}
      <PremiumCalendarModal
        visible={rewindCalendarOpen}
        selectedDate={rewindDateFilter ?? todayIsoDate()}
        onSelectDate={(picked) => {
          setRewindDateFilter(picked);
          setRewindCalendarOpen(false);
        }}
        onClose={() => setRewindCalendarOpen(false)}
        markedDates={savedDates}
        title="Filter history by date"
      />

      {/* Premium calendar selector (month + year picker) */}
      <PremiumCalendarModal
        visible={calendarOpen}
        selectedDate={selectedDate}
        onSelectDate={changeDate}
        onClose={() => setCalendarOpen(false)}
        markedDates={savedDates}
        title="Journal date"
      />

      {/* Universal 4-step verse picker for ALL point attachments */}
      <VersePickerModal
        visible={verseTarget !== null}
        onInsert={handleInsertVerse}
        onClose={() => setVerseTarget(null)}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// JournalSection — collapsible section card (single-open behavior upstream)
// ---------------------------------------------------------------------------

function JournalSection({
  styles,
  icon,
  title,
  badge,
  children,
}: {
  styles: ReturnType<typeof makeStyles>;
  icon: React.ReactNode;
  title: string;
  badge: number;
  children: React.ReactNode;
}) {
  return (
    <View style={{ paddingVertical: 8 }}>
      <View style={styles.cardHeaderRow}>
        {icon}
        <Text style={[styles.cardTitle, { flex: 1 }]}>{title}</Text>
        {badge > 0 && (
          <View style={styles.cardBadge}>
            <Text style={styles.cardBadgeText}>{badge}</Text>
          </View>
        )}
      </View>
      <View style={styles.cardBody}>{children}</View>
    </View>
  );
}

// RewindItemCard — one archive row with its section tag and
// any attached verse (highlight-tinted like the Highlights cards)
// ---------------------------------------------------------------------------

/** Symmetrical section icon + compact badge rendered in every Rewind header
 * row (Task 2 — replaces the old raw emoji tags). */
function rewindSectionIcon(section: DailyEntrySection | 'prayer', color: string): React.JSX.Element {
  switch (section) {
    case 'rhema':
      return <SparkleRhemaSvg size={16} color={color} />;
    case 'devotion':
      return <BibleBookSvg size={16} color={color} />;
    case 'worship':
      return <PrayerHandsSvg size={16} color={color} />;
    case 'prayer':
      return <ChecklistSvg size={16} color={color} />;
  }
}

function RewindItemCard({
  item,
  theme,
  styles,
}: {
  item: RewindItem;
  theme: AppTheme;
  styles: ReturnType<typeof makeStyles>;
}) {
  const highlight = item.highlightColor ? getHighlightStyle(item.highlightColor, theme.isDark) : null;
  // Task 4 — no empty reflection gap: the body <Text> renders only when the
  // entry actually carries text, so the verse block sits right beneath the
  // badge row when "What God Spoke to Me" was left empty.
  const hasMainText = item.kind !== 'verse' && Boolean(item.text && String(item.text).trim().length > 0);
  // Task 4 — "Note on this scripture" persisted with the verse renders in a
  // dedicated read-only note box at the bottom of every Rewind card.
  const scriptureNote = item.verseNote ?? '';
  const hasScriptureNote = Boolean(scriptureNote && scriptureNote.trim().length > 0);
  const hasVerseBlock = Boolean(
    item.verseText &&
    String(item.verseText).trim().length > 0 &&
    item.verseRef &&
    String(item.verseRef).trim().length > 0,
  );
  const isPrayer = item.kind === 'prayer';
  const answered = isPrayer && item.isAnswered === 1;
  return (
    <View
      style={[
        styles.rewindItem,
        highlight
          ? { backgroundColor: highlight.backgroundColor, borderColor: highlight.borderColor }
          : null,
      ]}
    >
      <View style={styles.rewindItemTopRow}>
        <View style={styles.rewindItemHeaderLeft}>
          {rewindSectionIcon(item.section, highlight?.textColor ?? theme.primary)}
          <Text style={[styles.rewindTag, { color: highlight?.textColor ?? theme.primary }]}>
            {item.tag}
          </Text>
        </View>
        {isPrayer && (
          <Text
            style={{
              fontSize: 13,
              fontWeight: '500',
              color: highlight?.textColor ?? (answered ? theme.primary : theme.textMuted),
            }}
          >
            {answered ? 'Answered' : 'Pending'}
          </Text>
        )}
      </View>
      {hasMainText ? (
        <Text style={[styles.rewindItemText, highlight ? { color: highlight.textColor } : null]}>
          {item.text}
        </Text>
      ) : null}
      {hasVerseBlock ? (
        <View style={[styles.rewindVerseBox, !hasMainText ? styles.rewindVerseBoxFirst : null]}>
          <View style={styles.languageBadge}>
            <Text numberOfLines={1} style={styles.languageBadgeText}>
              {item.verseRef} ({item.verseVersion || '—'})
            </Text>
          </View>
          {/* Task 4 — structured [5]-badge verse rows, identical to the main
              Daily Walk scripture cards (never one unreadable blob). */}
          <ParsedVerseRows
            text={String(item.verseText)}
            rtl={isRtlVersionLabel(item.verseVersion ?? '')}
            textColor={highlight?.textColor}
          />
        </View>
      ) : null}
      {hasScriptureNote ? (
        <View style={styles.rewindNoteBox}>
          <Text style={styles.rewindNoteLabel}>Note on this scripture</Text>
          <Text style={styles.rewindNoteText}>{scriptureNote.trim()}</Text>
        </View>
      ) : null}
      {/* Task 3 — full prayer timeline footer once a request is answered, so
          the user sees exactly when it was asked and when God answered. */}
      {isPrayer && answered && item.answeredDate ? (
        <View
          style={[
            styles.rewindTimelineRow,
            highlight ? { borderTopColor: highlight.borderColor } : null,
          ]}
        >
          <Text style={[styles.rewindTimelineText, highlight ? { color: highlight.textColor } : null]}>
            {`Requested: ${formatShortDate(item.requestedDate)}`}
          </Text>
          <Text style={[styles.rewindTimelineText, highlight ? { color: highlight.textColor } : null]}>
            {`Answered: ${formatShortDate(item.answeredDate)}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// ScriptureBox — indented scripture card shown directly beneath a point
// ---------------------------------------------------------------------------

function ScriptureBox({
  theme,
  styles,
  reference,
  versionLabel,
  text,
  note,
  onNoteChange,
  onDetach,
  onChangeVerse,
}: {
  theme: AppTheme;
  styles: ReturnType<typeof makeStyles>;
  reference: string;
  versionLabel: string;
  text: string;
  note: string;
  onNoteChange: (note: string) => void;
  onDetach: () => void;
  onChangeVerse: () => void;
}) {
  const verseRows = useMemo(() => parseVerseRows(text), [text]);
  // Hebrew codices render Right-to-Left: the persisted version label
  // (`"Hebrew (עברית) • WLC"`) carries the verdict.
  const isRtlVerse = isRtlVersionLabel(versionLabel);
  return (
    <View style={styles.scriptureBox}>
      <View style={styles.scriptureHeader}>
        <Text numberOfLines={1} style={styles.scriptureRef}>
          📖 {reference}
        </Text>
        <Pressable
          hitSlop={6}
          onPress={onDetach}
          accessibilityRole="button"
          accessibilityLabel="Remove attached verse"
        >
          <Text style={styles.scriptureRemove}>✕</Text>
        </Pressable>
      </View>
      {Boolean(versionLabel && String(versionLabel).trim().length > 0) ? (
        <View style={styles.languageBadge}>
          <Text numberOfLines={1} style={styles.languageBadgeText}>
            {versionLabel}
          </Text>
        </View>
      ) : null}
      <VerseRows rows={verseRows} rtl={isRtlVerse} />
      <TextInput
        underlineColorAndroid="transparent"
        style={styles.noteInput}
        value={note}
        onChangeText={onNoteChange}
        placeholder="Note on this scripture..."
        placeholderTextColor={theme.textMuted}
        multiline
      />
      <ScalePressable
        style={styles.attachChip}
        onPress={onChangeVerse}
        accessibilityRole="button"
        accessibilityLabel="Change attached verse"
      >
        <PlusVerseSvg size={13} color={theme.primary} />
        <Text style={styles.attachChipText}>Change Verse</Text>
      </ScalePressable>
    </View>
  );
}

// ---------------------------------------------------------------------------
// EntrySectionBody — serial-numbered points for Rhema / Devotion / Worship
// ---------------------------------------------------------------------------

function EntrySectionBody({
  theme,
  styles,
  section,
  entries,
  legacyVerses,
  newEntryText,
  placeholder,
  composerColor,
  onComposerColorChange,
  selectedEntryId,
  onSelectEntry,
  onAddEntry,
  onNewEntryTextChange,
  onEntryContentChange,
  onEntryColorToggle,
  onRemoveEntry,
  onAttachVerse,
  onDetachEntryVerse,
  onEntryVerseNoteChange,
  onNoteChange,
  onRemoveVerse,
  hideComposer = false,
}: {
  theme: AppTheme;
  styles: ReturnType<typeof makeStyles>;
  section: DailyEntrySection;
  entries: DailyEntryRow[];
  legacyVerses: DailyVerseRow[];
  newEntryText: string;
  placeholder: string;
  /** Highlight color staged in the section composer (5-dot selector). */
  composerColor: string | null;
  /** Toggle a highlight dot on the section composer. */
  onComposerColorChange: (hex: string) => void;
  selectedEntryId: number | null;
  onSelectEntry: (id: number | null) => void;
  onAddEntry: (section: DailyEntrySection) => void;
  onNewEntryTextChange: (text: string) => void;
  onEntryContentChange: (entry: DailyEntryRow, content: string) => void;
  onEntryColorToggle: (entry: DailyEntryRow, hex: string) => void;
  onRemoveEntry: (entry: DailyEntryRow) => void;
  onAttachVerse: (entry: DailyEntryRow) => void;
  onDetachEntryVerse: (entry: DailyEntryRow) => void;
  onEntryVerseNoteChange: (entry: DailyEntryRow, note: string) => void;
  onNoteChange: (verse: DailyVerseRow, note: string) => void;
  onRemoveVerse: (verse: DailyVerseRow) => void;
  /** Rhema: the standalone add-composer is replaced by the verse-first flow. */
  hideComposer?: boolean;
}) {
  return (
    <>
      {/* Serial-numbered points: 1 2 3 … with per-point verse chips */}
      {entries.map((entry, index) => {
        const selected = selectedEntryId === entry.id;
        const highlightStyle = entry.highlight_color
          ? getHighlightStyle(entry.highlight_color, theme.isDark)
          : null;
        // Narrowed verse locals — Boolean(...) keeps empty strings out of
        // <View> children while keeping ScriptureBox props type-safe.
        const entryVerseText = entry.verse_text ?? '';
        const entryVerseRef = entry.verse_ref ?? '';
        const hasEntryVerse = Boolean(
          entryVerseText.trim().length > 0 && entryVerseRef.trim().length > 0,
        );
        // Rhema cards are a dedicated inline pattern: debounced reflection,
        // always-visible colour dots, auto-saved verse — no Save button.
        if (section === 'rhema') {
          return (
            <RhemaEntryCard
              key={entry.id}
              entry={entry}
              index={index}
              theme={theme}
              styles={styles}
              selected={selected}
              highlightStyle={highlightStyle}
              onSelectEntry={onSelectEntry}
              onCommitContent={onEntryContentChange}
              onColorToggle={onEntryColorToggle}
              onRemoveEntry={onRemoveEntry}
              onAttachVerse={onAttachVerse}
              onDetachEntryVerse={onDetachEntryVerse}
              onEntryVerseNoteChange={onEntryVerseNoteChange}
            />
          );
        }
        return (
          <View key={entry.id} style={styles.pointStack}>
            <View
              style={[
                styles.pointBlock,
                highlightStyle
                  ? {
                      backgroundColor: highlightStyle.backgroundColor,
                      borderColor: highlightStyle.borderColor,
                      borderLeftWidth: 3,
                    }
                  : null,
              ]}
            >
              <View style={styles.pointTopRow}>
                <Pressable
                  onPress={() => onSelectEntry(selected ? null : entry.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Select Point ${index + 1}`}
                >
                  <SerialBadge
                    number={index + 1}
                    color={highlightStyle?.backgroundColor}
                    textColor={highlightStyle?.textColor}
                    borderColor={highlightStyle?.borderColor}
                  />
                </Pressable>
                <TextInput
                  underlineColorAndroid="transparent"
                  style={[
                    styles.pointInput,
                    highlightStyle ? { color: highlightStyle.textColor } : null,
                  ]}
                  value={entry.content}
                  onChangeText={(text) => onEntryContentChange(entry, text)}
                  placeholder={placeholder}
                  placeholderTextColor={theme.textMuted}
                  multiline
                />
                <Pressable
                  style={styles.pointRemove}
                  hitSlop={8}
                  onPress={() => onRemoveEntry(entry)}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete Point ${index + 1}`}
                >
                  <Text style={styles.pointRemoveIcon}>✕</Text>
                </Pressable>
              </View>
              {Boolean(hasEntryVerse) ? (
                <>
                  <ScriptureBox
                    theme={theme}
                    styles={styles}
                    reference={entryVerseRef}
                    versionLabel={entry.verse_version_id ?? ''}
                    text={entryVerseText}
                    note={entry.verse_note ?? ''}
                    onNoteChange={(note) => onEntryVerseNoteChange(entry, note)}
                    onDetach={() => onDetachEntryVerse(entry)}
                    onChangeVerse={() => onAttachVerse(entry)}
                  />
                </>
              ) : (
                <ScalePressable
                  style={styles.attachChipPrompt}
                  onPress={() => onAttachVerse(entry)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add supporting Bible verse to Point ${index + 1}`}
                >
                  <Text numberOfLines={1} style={styles.attachChipPromptText}>
                    ＋ Attach verse
                  </Text>
                </ScalePressable>
              )}
            </View>
            {selected ? (
              <View style={styles.pointPalette}>
                {HIGHLIGHT_COLORS.map((color) => {
                  const active = entry.highlight_color === color.hex;
                  return (
                    <ScalePressable
                      key={color.key}
                      style={[
                        styles.colorDot,
                        { backgroundColor: color.hex },
                        active ? styles.colorDotActive : null,
                      ]}
                      onPress={() => onEntryColorToggle(entry, color.hex)}
                      accessibilityRole="button"
                      accessibilityLabel={`Highlight Point ${index + 1} in ${color.englishName}`}
                    />
                  );
                })}
                <ScalePressable
                  style={styles.paletteDone}
                  onPress={() => onSelectEntry(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Done highlighting point"
                >
                  <Text style={styles.paletteDoneText}>Done</Text>
                </ScalePressable>
              </View>
            ) : null}
          </View>
        );
      })}

      {/* Legacy section-level verse cards (attached via earlier versions) */}
      {legacyVerses.map((verse) => (
        <View key={verse.id} style={styles.scriptureBox}>
          <View style={styles.scriptureHeader}>
            {Boolean(verse.version_short_name && String(verse.version_short_name).trim().length > 0) ? (
              <Text style={styles.scriptureVersion}>{verse.version_short_name}</Text>
            ) : null}
            <Text numberOfLines={1} style={styles.scriptureRef}>
              📖 {verse.verse_ref}
            </Text>
            <Pressable
              hitSlop={6}
              onPress={() => onRemoveVerse(verse)}
              accessibilityRole="button"
              accessibilityLabel="Remove attached verse"
            >
              <Text style={styles.scriptureRemove}>✕</Text>
            </Pressable>
          </View>
          <ParsedVerseRows
            text={verse.verse_text ?? ''}
            rtl={isRtlVersionLabel(verse.version_short_name ?? '')}
          />
          <TextInput
            underlineColorAndroid="transparent"
            style={styles.noteInput}
            value={verse.note ?? ''}
            onChangeText={(text) => onNoteChange(verse, text)}
            placeholder="Note on this scripture..."
            placeholderTextColor={theme.textMuted}
            multiline
          />
        </View>
      ))}

      {/* Add point row: aligned input, then the unified action/color bar —
          the 5 highlight dots on the left and the Add button on the right. */}
      {!hideComposer ? (
        <>
          <View style={styles.addRow}>
            <TextInput
              underlineColorAndroid="transparent"
              multiline
              style={[
                styles.addInput,
                {
                  minHeight: 142,
                  fontSize: 19,
                  lineHeight: 28,
                  paddingHorizontal: 0,
                  borderWidth: 0,
                  backgroundColor: 'transparent',
                  textAlignVertical: 'top',
                },
              ]}
              placeholder={placeholder}
              placeholderTextColor={theme.textMuted}
              value={newEntryText}
              onChangeText={onNewEntryTextChange}
            />
          </View>
          <View style={styles.composerActionBar}>
            <View style={styles.composerDots}>
              {HIGHLIGHT_COLORS.map((color) => {
                const active = composerColor === color.hex;
                return (
                  <ScalePressable
                    key={color.key}
                    style={[
                      styles.composerColorDot,
                      { backgroundColor: color.hex },
                      active ? styles.colorDotActive : null,
                    ]}
                    onPress={() => onComposerColorChange(color.hex)}
                    accessibilityRole="button"
                    accessibilityLabel={`Set ${section} composer highlight to ${color.englishName}`}
                  />
                );
              })}
            </View>
            <View style={styles.composerActions}>
              {!!newEntryText.trim() && (
                <ScalePressable
                  style={styles.composerAddButton}
                  onPress={() => onAddEntry(section)}
                  accessibilityRole="button"
                  accessibilityLabel="Add new point"
                >
                  <Text style={styles.composerAddText}>+ New</Text>
                </ScalePressable>
              )}
            </View>
          </View>
        </>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// RhemaEntryCard — auto-saved Rhema point with an inline, 400ms-debounced
// reflection input and always-visible colour dots. No Save button: the entry
// row (and its picked verse) already lives in SQLite when the card shows.
// ---------------------------------------------------------------------------

function RhemaEntryCard({
  entry,
  index,
  theme,
  styles,
  selected,
  highlightStyle,
  onSelectEntry,
  onCommitContent,
  onColorToggle,
  onRemoveEntry,
  onAttachVerse,
  onDetachEntryVerse,
  onEntryVerseNoteChange,
}: {
  entry: DailyEntryRow;
  index: number;
  theme: AppTheme;
  styles: ReturnType<typeof makeStyles>;
  selected: boolean;
  highlightStyle: ReturnType<typeof getHighlightStyle> | null;
  onSelectEntry: (id: number | null) => void;
  onCommitContent: (entry: DailyEntryRow, content: string) => void;
  onColorToggle: (entry: DailyEntryRow, hex: string) => void;
  onRemoveEntry: (entry: DailyEntryRow) => void;
  onAttachVerse: (entry: DailyEntryRow) => void;
  onDetachEntryVerse: (entry: DailyEntryRow) => void;
  onEntryVerseNoteChange: (entry: DailyEntryRow, note: string) => void;
}) {
  const [reflection, setReflection] = useState(entry.content);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRef = useRef(entry.content);
  const commitRef = useRef(onCommitContent);
  // Narrowed verse locals — Boolean(...) keeps empty strings out of <View>
  // children while keeping ScriptureBox props strictly typed (string).
  const verseText = entry.verse_text ?? '';
  const verseRef = entry.verse_ref ?? '';
  const hasVerse = Boolean(verseText.trim().length > 0 && verseRef.trim().length > 0);

  // Keep the commit callback mirror current (refs are written in effects,
  // never during render).
  useEffect(() => {
    commitRef.current = onCommitContent;
  });

  // NOTE: the card is keyed by `entry.id` upstream, so an entry swap re-mounts
  // and the initializer picks the fresh content — no sync effect required.

  /** Debounced inline save — 400ms after the last keystroke. */
  const commitSoon = useCallback(
    (value: string) => {
      latestRef.current = value;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        commitRef.current(entry, value);
      }, 400);
    },
    [entry],
  );

  useEffect(() => {
    return () => {
      // Flush on unmount/entry swap so the last edits are never lost.
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
        if (latestRef.current !== entry.content) {
          commitRef.current(entry, latestRef.current);
        }
      }
    };
  }, [entry]);

  return (
    <View style={styles.pointStack}>
      <View
        style={[
          styles.pointBlock,
          highlightStyle
            ? {
                backgroundColor: highlightStyle.backgroundColor,
                borderColor: highlightStyle.borderColor,
                borderLeftWidth: 3,
              }
            : null,
        ]}
      >
        <View style={styles.pointTopRow}>
          <Pressable
            onPress={() => onSelectEntry(selected ? null : entry.id)}
            accessibilityRole="button"
            accessibilityLabel={`Select Rhema point ${index + 1}`}
          >
            <SerialBadge
              number={index + 1}
              color={highlightStyle?.backgroundColor}
              textColor={highlightStyle?.textColor}
              borderColor={highlightStyle?.borderColor}
            />
          </Pressable>
          <TextInput
            underlineColorAndroid="transparent"
            style={[styles.pointInput, highlightStyle ? { color: highlightStyle.textColor } : null]}
            value={reflection}
            onChangeText={(text) => {
              setReflection(text);
              commitSoon(text);
            }}
            placeholder="What God spoke to me..."
            placeholderTextColor={theme.textMuted}
            multiline
          />
          <Pressable
            style={styles.pointRemove}
            hitSlop={8}
            onPress={() => onRemoveEntry(entry)}
            accessibilityRole="button"
            accessibilityLabel={`Delete Rhema point ${index + 1}`}
          >
            <Text style={styles.pointRemoveIcon}>✕</Text>
          </Pressable>
        </View>
        {Boolean(selected) ? (
          <View style={styles.rhemaInlineColorRow}>
            {HIGHLIGHT_COLORS.map((color) => {
              const active = entry.highlight_color === color.hex;
              return (
                <ScalePressable
                  key={color.key}
                  style={[
                    styles.colorDot,
                    { backgroundColor: color.hex },
                    active ? styles.colorDotActive : null,
                  ]}
                  onPress={() => onColorToggle(entry, color.hex)}
                  accessibilityRole="button"
                  accessibilityLabel={`Highlight Rhema point ${index + 1} in ${color.englishName}`}
                />
              );
            })}
            <ScalePressable
              style={styles.paletteDone}
              onPress={() => onSelectEntry(null)}
              accessibilityRole="button"
              accessibilityLabel="Done highlighting Rhema point"
            >
              <Text style={styles.paletteDoneText}>Done</Text>
            </ScalePressable>
          </View>
        ) : null}
        {Boolean(hasVerse) ? (
          <ScriptureBox
            theme={theme}
            styles={styles}
            reference={verseRef}
            versionLabel={entry.verse_version_id ?? ''}
            text={verseText}
            note={entry.verse_note ?? ''}
            onNoteChange={(note) => onEntryVerseNoteChange(entry, note)}
            onDetach={() => onDetachEntryVerse(entry)}
            onChangeVerse={() => onAttachVerse(entry)}
          />
        ) : (
          <ScalePressable
            style={styles.attachChipPrompt}
            onPress={() => onAttachVerse(entry)}
            accessibilityRole="button"
            accessibilityLabel={`Change or add Bible verse to Rhema point ${index + 1}`}
          >
            <Text numberOfLines={1} style={styles.attachChipPromptText}>
              ＋ Attach verse
            </Text>
          </ScalePressable>
        )}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles — every TextInput is aligned per the design spec:
// textAlignVertical top · padding 14/12 · lineHeight 22 · radius 10 ·
// 1px border · subtle contrasting fill.
// ---------------------------------------------------------------------------

function makeStyles(theme: AppTheme) {
  // Explicit dark/light adaptive input palette — typed text in Prayer Points,
  // Rhema notes and scripture notes is NEVER blacked out in Dark Mode.
  const inputPalette = {
    color: theme.text,
    backgroundColor: theme.surfaceMuted,
    borderColor: theme.border,
    borderWidth: 1,
  };
  return StyleSheet.create({
    screen: { flex: 1 },
    weekSwitcher: {
      minHeight: 46,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    weekSwitcherArrow: {
      width: 44,
      height: 44,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    weekSwitcherArrowDisabled: { opacity: 0.28 },
    weekSwitcherCenter: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 1,
    },
    weekSwitcherLabel: {
      color: theme.text,
      fontSize: 13.5,
      fontWeight: '700',
      textAlign: 'center',
    },
    todayPill: {
      borderRadius: 12,
      backgroundColor: theme.primary,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    todayPillText: {
      color: theme.primaryForeground,
      fontSize: 11.5,
      fontWeight: '800',
    },
    // Row 4: 7 exact-width day cards span the full inner width.
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 56,
      marginBottom: 10,
    },
    dayCard: {
      minHeight: 54,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surface,
    },
    dayCardActive: {
      backgroundColor: tones(theme.isDark).violet,
    },
    dayCardDisabled: { opacity: 0.3 },
    dayCardWeekday: {
      color: theme.textMuted,
      fontSize: 11.5,
      fontWeight: '600',
      includeFontPadding: false,
    },
    dayCardNumber: {
      color: theme.text,
      fontSize: 16,
      fontWeight: '800',
      marginTop: 2,
      includeFontPadding: false,
    },
    dayCardTextActive: { color: theme.primaryForeground },
    dayCardWeekdayToday: { color: theme.primary },
    dayCardNumberToday: { color: theme.primary },
    // FIX 5 — accordion cards share the exact 14px left/right edges as the
    // header rows and the 7-day strip.
    cards: {
      paddingHorizontal: 20,
      paddingTop: 12,
      paddingBottom: 28,
      gap: 10,
    },
    card: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      padding: 12,
    },
    cardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 4,
    },
    // Task 2 — uniform 32x32 rounded badge every accordion section icon
    // renders inside, so all four headers align identically.
    sectionIconBadge: {
      width: 32,
      height: 32,
      borderRadius: 9,
      backgroundColor: theme.primary + '18',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    cardTitle: {
      flex: 1,
      color: theme.text,
      fontSize: 20,
      letterSpacing: -0.45,
      fontWeight: '700',
    },
    cardBadge: {
      minWidth: 22,
      height: 22,
      borderRadius: 999,
      backgroundColor: theme.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    cardBadgeText: { color: theme.textMuted, fontSize: 11, fontWeight: '800' },
    cardChevron: { color: theme.textMuted, fontSize: 15, fontWeight: '700' },
    cardBody: { gap: 14, marginTop: 4 },
    colorRow: { flexDirection: 'row', gap: 10 },
    colorDot: {
      width: 26,
      height: 26,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
    },
    colorDotActive: { borderWidth: 2, borderColor: theme.text },
    pointStack: { gap: 4 },
    pointBlock: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      paddingVertical: 12,
      gap: 8,
    },
    pointBlockAnswered: { opacity: 0.85 },
    pointTopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
    },
    serialBadge: {
      width: 26,
      height: 26,
      borderRadius: 999,
      backgroundColor: theme.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },
    serialBadgeText: {
      color: theme.primaryForeground,
      fontSize: 12,
      fontWeight: '800',
    },
    // THE aligned multiline textbox (all inputs share this recipe).
    pointInput: {
      flex: 1,
      minHeight: 54,
      textAlignVertical: 'top',
      lineHeight: 24,
      fontSize: 16,
      backgroundColor: 'transparent',
      color: theme.text,
      paddingHorizontal: 4,
      paddingVertical: 7,
    },
    pointRemove: { padding: 6, marginTop: 4 },
    pointRemoveIcon: { color: theme.textMuted, fontSize: 13, fontWeight: '600' },
    attachChipPrompt: { alignSelf: 'flex-start', minHeight: 42, justifyContent: 'center' },
    attachChipPromptText: { fontSize: 16, fontWeight: '500', color: theme.primary },
    attachChip: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      minHeight: 44,
      alignItems: 'center',
      gap: 6,
    },
    attachChipText: {
      color: theme.primary,
      fontSize: 13,
      fontWeight: '700',
      lineHeight: 22,
    },
    scriptureBox: {
      marginLeft: 34,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.primary,
      backgroundColor: theme.readingBackground,
      padding: 10,
      gap: 6,
    },
    scriptureHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    scriptureVersion: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '700',
    },
    scriptureRef: {
      flex: 1,
      color: theme.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    scriptureRemove: { color: theme.textMuted, fontSize: 13, fontWeight: '600' },
    scriptureText: {
      color: theme.text,
      fontSize: 14,
      lineHeight: 22,
    },
    // Aligned note box inside scripture cards (same recipe, compact min height).
    noteInput: {
      minHeight: 60,
      textAlignVertical: 'top',
      lineHeight: 22,
      fontSize: 13,
      borderRadius: 10,
      borderWidth: inputPalette.borderWidth,
      borderColor: inputPalette.borderColor,
      backgroundColor: inputPalette.backgroundColor,
      color: inputPalette.color,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    pointPalette: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    paletteDone: {
      marginLeft: 'auto',
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    paletteDoneText: {
      color: theme.primary,
      fontSize: 13,
      fontWeight: '700',
      lineHeight: 22,
    },
    // Rhema composer — "Choose scripture" + "2. What God Spoke to Me"
    // always visible together, with the five highlight dots, the subtle
    // auto-save chip and the "+ New Rhema" pill in one bottom row.
    rhemaComposer: { gap: 10 },
    rhemaComposerLabel: {
      color: theme.text,
      fontSize: 13.5,
      fontWeight: '700',
      lineHeight: 20,
      marginTop: 2,
    },
    // Task 5 — unified bottom action/color bar for ALL section composers:
    // the 5 highlight dots left, the auto-save status + Add button right.
    composerActionBar: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      paddingTop: 16,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 12,
      gap: 8,
      width: '100%',
    },
    composerDots: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      flexShrink: 0,
    },
    composerColorDot: {
      width: 25,
      height: 25,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    composerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 8,
      flex: 1,
    },
    composerAddButton: {
      paddingHorizontal: 10,
      height: 44,
      borderRadius: 22,
      backgroundColor: theme.primary,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    composerAddText: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.primaryForeground,
      includeFontPadding: false,
    },
    addRow: { flexDirection: 'row', gap: 8 },
    addInput: {
      flex: 1,
      minHeight: 48,
      textAlignVertical: 'center',
      lineHeight: 22,
      fontSize: 14,
      borderRadius: 10,
      borderWidth: inputPalette.borderWidth,
      borderColor: inputPalette.borderColor,
      backgroundColor: inputPalette.backgroundColor,
      color: inputPalette.color,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    addButtonDisabled: { opacity: 0.4 },
    filterRow: { flexDirection: 'row', gap: 8 },
    filterPill: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceMuted,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    filterPillActive: { backgroundColor: theme.primary, borderColor: theme.primary },
    filterPillText: { color: theme.text, fontSize: 13, fontWeight: '700', lineHeight: 22 },
    filterPillTextActive: { color: theme.primaryForeground },
    emptyPoints: { color: theme.textMuted, fontSize: 13 },
    checkBox: {
      width: 24,
      height: 24,
      borderRadius: 7,
      borderWidth: 2,
      borderColor: theme.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },
    checkBoxActive: { backgroundColor: theme.primary },
    checkMark: {
      color: theme.primaryForeground,
      fontSize: 14,
      fontWeight: '700',
      lineHeight: 16,
    },
    pointAnsweredDate: { color: theme.primary, fontSize: 12, fontWeight: '600' },
    // History archive (Highlights-style full screen)
    rewindScreen: { flex: 1 },
    rewindSearchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 8,
    },
    rewindSearchInput: {
      flex: 1,
      height: 42,
      lineHeight: 22,
      fontSize: 14,
      borderRadius: 10,
      borderWidth: inputPalette.borderWidth,
      borderColor: inputPalette.borderColor,
      backgroundColor: inputPalette.backgroundColor,
      color: inputPalette.color,
      paddingHorizontal: 14,
    },
    rewindSearchClearIcon: { color: theme.textMuted, fontSize: 15, fontWeight: '700', padding: 6 },
    rewindControlBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      gap: 10,
      minHeight: 44,
    },
    rewindControlBarLabel: {
      flex: 1,
      color: theme.textMuted,
      fontSize: 16,
      fontWeight: '600',
      includeFontPadding: false,
    },
    rewindFilterChip: {
      alignSelf: 'flex-start',
      marginLeft: 16,
      marginBottom: 4,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.primary,
      backgroundColor: theme.surfaceMuted,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    rewindFilterChipText: {
      color: theme.primary,
      fontSize: 12,
      fontWeight: '700',
      lineHeight: 18,
    },
    rewindList: { flex: 1 },
    rewindListContent: { paddingHorizontal: 18, paddingBottom: 40 },
    rewindSectionHeader: {
      backgroundColor: theme.background,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingVertical: 8,
    },
    rewindSectionAccordion: {
      minHeight: 44,
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 4,
    },
    rewindSectionDate: { flexShrink: 1, color: theme.text, fontSize: 19, fontWeight: '600' },
    rewindGroupBadge: {
      minWidth: 20,
      height: 20,
      borderRadius: 999,
      backgroundColor: theme.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    rewindGroupBadgeText: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '700',
    },
    rewindOpenDayButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      minWidth: 58,
      minHeight: 44,
      gap: 3,
    },
    rewindItem: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      paddingVertical: 14,
      paddingHorizontal: 4,
      marginBottom: 8,
    },
    // Task 3 — space-between header: index badge + icon + label on the left,
    // Answered / Not Answered status pill on the right (prayer cards).
    rewindItemTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 8,
    },
    rewindItemHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexShrink: 1,
    },
    rewindTag: { color: theme.textMuted, fontSize: 14, fontWeight: '700', flexShrink: 1 },
    rewindItemText: { color: theme.text, fontSize: 17, lineHeight: 26 },
    // Task 4 — verse block inside a Rewind card: sits directly beneath the
    // badge row (marginTop 0) when the reflection text itself is empty so no
    // hollow gap is left where "What God Spoke to Me" was never written.
    rewindVerseBox: { gap: 6, marginTop: 8 },
    rewindVerseBoxFirst: { marginTop: 0 },
    // Task 3 — subtle requested/answered timeline under answered prayers.
    rewindTimelineRow: {
      marginTop: 8,
      paddingTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 12,
    },
    rewindTimelineText: {
      fontSize: 11,
      fontWeight: '600',
      color: theme.subtext,
    },
    // Task 4 — read-only "Note on this scripture" box at the bottom of a
    // Rewind scripture card.
    rewindNoteBox: {
      marginTop: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: theme.isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.75)',
      borderWidth: 1,
      borderColor: theme.border,
    },
    rewindNoteLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.subtext,
      marginBottom: 2,
    },
    rewindNoteText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: theme.text,
      lineHeight: 19,
    },
    rewindEmpty: { color: theme.textMuted, textAlign: 'center', marginTop: 40, fontSize: 14 },
    // Rhema entry cards: always-visible inline colour dots under reflection
    rhemaInlineColorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
      marginTop: 4,
      marginBottom: 8,
    },
    languageBadge: {
      alignSelf: 'flex-start',
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceMuted,
      paddingHorizontal: 10,
      paddingVertical: 4,
      maxWidth: '100%',
    },
    languageBadgeText: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '700',
      lineHeight: 16,
    },
    // Mark-answered intercept modal (attach thanksgiving verse or skip)
  });
}
