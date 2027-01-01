import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  Text,
  View,
  StyleSheet,
  ScrollView,
} from 'react-native';
import Animated, { FadeInRight, FadeOutRight, Easing } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useMotion, SelectionLine, paneEntry } from './Motion';
import { Action, Glyph, kit } from './FieldKit';
import { VerseRow, scriptureFont } from './ScriptureLine';
import { useAppTheme } from '@/constants/ThemeContext';
import { getHighlightStyle } from '@/constants/colors';
import type { HighlightRow } from '@/db/database';
import { DEFAULT_VERSIONS, getMergedCatalogVersions } from '@/constants/versionCatalog';
import {
  loadChapterVerses,
  normalizeVersionId,
  isVersionDownloaded,
  downloadBibleVersion,
  type ChapterVerse,
} from '@/db/bibleLoader';

const enter = FadeInRight.duration(205)
  .withInitialValues({ transform: [{ translateX: 18 }], opacity: 0 })
  .easing(Easing.bezier(0.2, 0.76, 0.2, 1));
const exit = FadeOutRight.duration(145).withTargetValues({
  transform: [{ translateX: 14 }],
  opacity: 0,
});
type Props = {
  row: HighlightRow;
  book: string;
  versionId: string;
  label: string;
  rtl: boolean;
  marks: Map<number, HighlightRow>;
  close: () => void;
  previous?: () => void;
  next?: () => void;
  position: string;
};
export default function SavedPassage({
  row,
  book,
  versionId,
  label,
  rtl,
  marks,
  close,
  previous,
  next,
  position,
}: Props) {
  const { theme: t } = useAppTheme(),
    motion = useMotion(),
    safe = useSafeAreaInsets();
  const accent = getHighlightStyle(row.color_hex, t.isDark).borderColor;
  const [expanded, setExpanded] = useState(false);
  const chapterOpen = expanded || !row.verse_text?.trim();
  const date = new Date(row.created_date + 'T12:00:00');
  const dateText = Number.isNaN(date.getTime())
    ? row.created_date
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const [size, setSize] = useState(19);
  const [verses, setVerses] = useState<ChapterVerse[]>([]);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [attempt, retry] = useState(0);
  const list = useRef<FlatList<ChapterVerse>>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const retries = useRef(0);
  useFocusEffect(
    useCallback(() => {
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      void AsyncStorage.getItem('reader.size')
        .then((v) => {
          if (Number(v) >= 16 && Number(v) <= 30) setSize(Number(v));
        })
        .catch(() => {});
      return () => back.remove();
    }, [close]),
  );
  useEffect(() => {
    if (!chapterOpen || verses.length) return;
    let live = true;
    async function load() {
      const installed = await isVersionDownloaded(versionId);
      if (!live) return;
      if (!installed) {
        setMissing(true);
        setError('Download this translation to see the full chapter.');
        return;
      }
      const data = await loadChapterVerses(versionId, row.book_id, row.chapter);
      if (!live) return;
      if (data.actualBookId !== row.book_id || data.actualChapter !== row.chapter || !data.verses.length)
        throw new Error('This edition does not contain the saved passage.');
      setVerses(data.verses);
    }
    void load().catch((e) => {
      if (live) setError(e instanceof Error ? e.message : 'Unable to open this chapter.');
    });
    return () => {
      live = false;
      clearTimeout(pending.current);
    };
  }, [row.book_id, row.chapter, versionId, attempt, chapterOpen, verses.length]);
  const reload = () => {
    setError('');
    setMissing(false);
    retry((n) => n + 1);
  };
  const download = async () => {
    setProgress(0);
    try {
      const match = (v: { id: string }) => normalizeVersionId(v.id) === versionId;
      const item = DEFAULT_VERSIONS.find(match) ?? (await getMergedCatalogVersions()).find(match);
      if (!item) throw new Error('This translation is unavailable for download.');
      await downloadBibleVersion(item, (e) => setProgress(e.percent));
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download this translation.');
    } finally {
      setProgress(undefined);
    }
  };
  const lastJump = useRef<number | null>(null);
  const target = verses.findIndex((v) => v.verse === row.verse);
  const problem =
    error || (verses.length && target < 0 ? 'This edition does not contain the saved verse.' : '');
  const jump = useCallback(
    (animated: boolean) => {
      const index = verses.findIndex((v) => v.verse === row.verse);
      if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.2, animated });
    },
    [verses, row.verse],
  );
  useEffect(() => {
    if (!chapterOpen || !verses.length) return;
    retries.current = 0;
    const frame = requestAnimationFrame(() => {
      jump(motion && lastJump.current !== null && lastJump.current !== row.verse);
      lastJump.current = row.verse;
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(pending.current);
    };
  }, [jump, motion, row.verse, verses, size, chapterOpen]);
  return (
    <Animated.View
      entering={motion ? enter : undefined}
      exiting={motion ? exit : undefined}
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { paddingTop: safe.top, backgroundColor: t.readingBackground }]}
    >
      <View style={{ alignSelf: 'center', width: '100%', maxWidth: 770, flex: 1 }}>
        <View style={[kit.row, { paddingHorizontal: 16, minHeight: 52 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Saved"
            onPress={close}
            style={[kit.row, { height: 44, gap: 2 }]}
          >
            <Glyph name="back" color={accent} />
            <Text style={{ color: accent, fontSize: 17, fontWeight: '600' }}>Saved</Text>
          </Pressable>
          <Text
            style={{ flex: 1, textAlign: 'right', color: t.textMuted, fontSize: 14 }}
            numberOfLines={1}
          >
            {label}
          </Text>
        </View>
        {!chapterOpen ? (
          <Animated.View key={row.id} entering={motion ? paneEntry : undefined} style={{ flex: 1 }}>
            <ScrollView
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: 'center',
                paddingVertical: 24,
                paddingHorizontal: 26,
                gap: 22,
              }}
            >
              <View style={[kit.row, { flexDirection: rtl ? 'row-reverse' : 'row' }]}>
                <Glyph name="mark" color={accent} active size={20} />
                <Text style={{ color: t.textMuted, fontSize: 15, fontWeight: '500' }}>{dateText}</Text>
              </View>
              <Text
                selectable
                style={{
                  fontSize: size + 6,
                  lineHeight: Math.ceil((size + 6) * 1.6),
                  letterSpacing: 0.05,
                  color: t.text,
                  fontFamily: scriptureFont,
                  writingDirection: rtl ? 'rtl' : 'ltr',
                  textAlign: rtl ? 'right' : 'left',
                }}
              >
                {row.verse_text}
              </Text>
              <Text
                accessibilityRole="header"
                style={{
                  color: accent,
                  fontWeight: '600',
                  fontSize: 19,
                  textAlign: rtl ? 'right' : 'left',
                }}
              >
                {book} {row.chapter}:{row.verse}
              </Text>
            </ScrollView>
          </Animated.View>
        ) : (
          <>
            <View style={{ paddingHorizontal: 20, paddingTop: 5, paddingBottom: 15 }}>
              <Text
                accessibilityRole="header"
                numberOfLines={2}
                adjustsFontSizeToFit
                style={{ fontFamily: scriptureFont, color: t.text, fontSize: 30, fontWeight: '600' }}
              >
                {book}{' '}
                <Text style={{ color: accent }}>
                  {row.chapter}:{row.verse}
                </Text>
              </Text>
            </View>
            <SelectionLine color={accent} value={verses.length ? (target + 1) / verses.length : 0} />
            {problem ? (
              <ScrollView contentContainerStyle={{ padding: 22, gap: 20 }}>
                <Text
                  selectable
                  style={{
                    fontSize: size,
                    fontFamily: scriptureFont,
                    lineHeight: size * 1.64,
                    color: t.text,
                    textAlign: rtl ? 'right' : 'left',
                  }}
                >
                  {row.verse_text}
                </Text>
                <Text style={{ color: t.textMuted, fontSize: 16, lineHeight: 23 }}>{problem}</Text>
                {progress !== undefined ? (
                  <SelectionLine color={accent} value={progress / 100} />
                ) : (
                  <Action
                    label={missing ? 'Download Bible' : 'Try again'}
                    onPress={missing ? download : reload}
                  />
                )}
              </ScrollView>
            ) : !verses.length ? (
              <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 12, gap: 16 }}>
                <VerseRow
                  verseNumber={row.verse}
                  verseText={row.verse_text}
                  fontSize={size}
                  rtl={rtl}
                  target
                  highlightColor={row.color_hex}
                />
                <ActivityIndicator color={accent} />
              </View>
            ) : (
              <FlatList
                ref={list}
                data={verses}
                keyExtractor={(item) => String(item.verse)}
                contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 56 }}
                onScrollBeginDrag={() => clearTimeout(pending.current)}
                onScrollToIndexFailed={({ averageItemLength, index }) => {
                  if (retries.current++ >= 5) return;
                  list.current?.scrollToOffset({
                    offset: Math.max(0, averageItemLength * index),
                    animated: false,
                  });
                  clearTimeout(pending.current);
                  pending.current = setTimeout(() => jump(false), 90);
                }}
                renderItem={({ item }) => (
                  <VerseRow
                    verseNumber={item.verse}
                    verseText={item.text}
                    fontSize={size}
                    rtl={rtl}
                    target={item.verse === row.verse}
                    highlightColor={marks.get(item.verse)?.color_hex}
                  />
                )}
              />
            )}
          </>
        )}
        {row.verse_text?.trim() ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={chapterOpen ? 'Show verse only' : 'Read full chapter'}
            onPress={() => setExpanded((v) => !v)}
            style={[kit.row, { minHeight: 48, justifyContent: 'center' }]}
          >
            <Glyph name={chapterOpen ? 'mark' : 'book'} color={accent} size={20} />
            <Text style={{ fontSize: 16, color: accent, fontWeight: '600' }}>
              {chapterOpen ? 'Verse only' : 'Full chapter'}
            </Text>
          </Pressable>
        ) : null}
        <View style={[kit.row, { paddingHorizontal: 16, paddingVertical: 4 }]}>
          <Pressable
            accessibilityLabel="Previous saved verse"
            accessibilityRole="button"
            disabled={!previous}
            onPress={previous}
            style={kit.tap}
          >
            <Glyph name="back" color={previous ? accent : t.border} />
          </Pressable>
          <Pressable
            accessibilityLabel={chapterOpen ? 'Return to highlighted verse' : position}
            disabled={!chapterOpen}
            accessibilityRole="button"
            onPress={() => {
              retries.current = 0;
              jump(motion);
            }}
            style={[kit.row, { flex: 1, minHeight: 44, justifyContent: 'center' }]}
          >
            {chapterOpen && <Glyph name="mark" color={accent} size={17} />}
            <Text style={{ color: t.text, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
              {position}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Next saved verse"
            accessibilityRole="button"
            disabled={!next}
            onPress={next}
            style={kit.tap}
          >
            <Glyph name="next" color={next ? accent : t.border} />
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}
