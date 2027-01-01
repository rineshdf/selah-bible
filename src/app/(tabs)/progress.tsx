import { Fold } from '@/components/Disclosure';
import { Segments, useMotion } from '@/components/Motion';
import ReadingRings from '@/components/ReadingRings';
import { tones } from '@/constants/colors';
import Calendar from '@/components/PremiumCalendarModal';
import { useCallback, useMemo, useState, useRef } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  StyleSheet,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppTheme } from '@/constants/ThemeContext';
import AppHeader from '@/components/AppHeader';
import { Action, Sheet, Glyph, NumberGrid, kit } from '@/components/FieldKit';
import {
  getAllReadingProgress,
  getVersionProgressSummary,
  onProgressUpdated,
  setChaptersRead,
  type BookProgressSummary,
} from '@/db/database';
import {
  getInstalledVersions,
  getVersionBooksManifest,
  getActiveVersionId,
  setActiveVersionId,
  normalizeVersionId,
  type BibleVersionMeta,
  type VersionBookManifestEntry as Book,
} from '@/db/bibleLoader';

const trackingKey = '@progress_selected_version';
const filters = ['All', 'Started', 'Unread', 'Finished'] as const;
type Filter = (typeof filters)[number];
function dayKey(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
function summarize(book: Book, record?: BookProgressSummary) {
  const done = book.availableChapters.filter((n) => record?.readChapters.includes(n));
  const partial = book.availableChapters.filter(
    (n) => !done.includes(n) && record?.partialVerseCounts[n],
  );
  let weight = done.length;
  for (const n of partial) {
    const count = record?.partialVerseCounts[n] ?? 0,
      total = record?.partialTotalVerseCounts[n] ?? 0;
    if (total) weight += Math.min(0.999, count / total);
  }
  const total = book.availableChapters.length;
  const left = book.availableChapters.filter((n) => !done.includes(n));
  const status: Filter = !left.length
    ? 'Finished'
    : done.length || partial.length
      ? 'Started'
      : 'Unread';
  return { ...book, total, done, partial, weight, left, status };
}
type Row = ReturnType<typeof summarize>;
function percentage(value: number, total: number) {
  if (!total || !value) return '0%';
  if (value >= total) return '100%';
  const n = (value / total) * 100;
  return n < 0.1 ? '<0.1%' : Math.min(99.9, n).toFixed(1).replace(/\.0$/, '') + '%';
}
function Track({ value, total }: { value: number; total: number }) {
  const { theme: t } = useAppTheme();
  return (
    <View style={{ height: 6, borderRadius: 4, backgroundColor: t.border, overflow: 'hidden' }}>
      <View
        style={{
          backgroundColor: t.primary,
          height: '100%',
          borderRadius: 4,
          width: `${total ? (100 * value) / total : 0}%`,
        }}
      />
    </View>
  );
}

function BookLog({
  book,
  logDate,
  onClose,
  onOpen,
  onChange,
}: {
  book: Row;
  logDate: string;
  onClose: () => void;
  onOpen: (n: number) => void;
  onChange: (nums: number[], read: boolean) => void;
}) {
  const { theme: t } = useAppTheme();
  const [picked, setPicked] = useState<number[]>([]);
  const [range, setRange] = useState(false);
  const choose = (n: number) => {
    if (range) {
      if (picked.length !== 1) setPicked([n]);
      else
        setPicked(
          book.availableChapters.filter(
            (c) => c >= Math.min(n, picked[0]) && c <= Math.max(n, picked[0]),
          ),
        );
    } else setPicked((prev) => (prev.includes(n) ? prev.filter((c) => c !== n) : [...prev, n]));
  };
  const mark = (nums: number[], read: boolean) => {
    const apply = () => {
      onChange(nums, read);
      setPicked([]);
    };
    if (!read || nums.some((n) => book.partial.includes(n)))
      Alert.alert(
        read ? 'Finish selected chapters?' : 'Clear reading marks?',
        `This changes ${nums.length} chapter(s) across translations, including individual verse marks.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: read ? 'Finish' : 'Clear', style: read ? 'default' : 'destructive', onPress: apply },
        ],
      );
    else apply();
  };
  const unread = picked.filter((n) => !book.done.includes(n));
  const read = picked.filter((n) => book.done.includes(n) || book.partial.includes(n));
  const target = picked[0] ?? book.partial[0] ?? book.left[0] ?? book.availableChapters[0];
  return (
    <Sheet
      title={book.nativeName}
      onClose={onClose}
      footer={
        <View style={{ gap: 8 }}>
          {picked.length > 0 ? (
            <View style={kit.row}>
              {!!read.length && (
                <View style={{ flex: 1 }}>
                  <Action label={`Clear ${read.length}`} onPress={() => mark(read, false)} />
                </View>
              )}
              {!!unread.length && (
                <View style={{ flex: 1 }}>
                  <Action
                    solid
                    label={`Mark ${unread.length} read`}
                    onPress={() => mark(unread, true)}
                  />
                </View>
              )}
            </View>
          ) : (
            <Action
              solid
              label={book.left.length ? 'Mark remaining chapters read' : 'Clear book'}
              onPress={() =>
                Alert.alert(
                  book.left.length ? 'Finish this book?' : 'Clear this book?',
                  `Update all reading marks for ${book.englishName} across translations?`,
                  [
                    { text: 'Cancel' },
                    {
                      text: 'Confirm',
                      onPress: () =>
                        onChange(book.left.length ? book.left : book.done, !!book.left.length),
                    },
                  ],
                )
              }
            />
          )}
          {picked.length <= 1 && (
            <Action icon="book" label={`Open chapter ${target}`} onPress={() => onOpen(target)} />
          )}
        </View>
      }
    >
      <Text style={{ color: t.textMuted }}>
        {book.englishName} · {book.done.length} of {book.total} complete · {logDate}
      </Text>
      <Track value={book.weight} total={book.total} />
      <View style={kit.row}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontWeight: '600' }}>
            {range
              ? picked.length === 1
                ? 'Now tap the last chapter'
                : 'Choose a range'
              : 'Tap chapters to log'}
          </Text>
          <Text style={{ color: t.textMuted, fontSize: 13, marginTop: 4 }}>
            Blue = read · Gold = started
          </Text>
        </View>
        <Action
          label={range ? 'Pick separately' : 'Pick range'}
          onPress={() => {
            setRange(!range);
            setPicked([]);
          }}
        />
      </View>
      <NumberGrid
        numbers={book.availableChapters}
        selected={picked}
        done={book.done}
        partial={book.partial}
        onPick={choose}
        label="Chapter"
      />
    </Sheet>
  );
}

export default function ProgressScreen() {
  const { theme: t } = useAppTheme(),
    router = useRouter(),
    { width } = useWindowDimensions();
  const wide = width >= 820;
  const motion = useMotion();
  const listRef = useRef<FlatList<Row>>(null);
  const [showSummary, setShowSummary] = useState(true);
  const logOffset = useRef(0);
  const showLog = () => listRef.current?.scrollToOffset({ offset: logOffset.current, animated: motion });
  const [versions, setVersions] = useState<BibleVersionMeta[]>([]);
  const [id, setId] = useState('');
  const [books, setBooks] = useState<Book[]>([]);
  const [loaded, setLoaded] = useState('');
  const [summary, setSummary] = useState<Record<number, BookProgressSummary>>({});
  const [dates, setDates] = useState<ReturnType<typeof getAllReadingProgress>>([]);
  const [position, setPosition] = useState<{
    bookId: number;
    chapter: number;
    verse?: number;
    versionId?: string;
  }>();
  const [picker, setPicker] = useState(false);
  const [logDate, setLogDate] = useState<string>();
  const [calendar, setCalendar] = useState(false);
  const [open, setOpen] = useState(0);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [scope, setScope] = useState<'OT' | 'NT' | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const loadCatalog = useCallback(
    () =>
      Promise.all([
        getInstalledVersions(),
        getActiveVersionId(),
        AsyncStorage.getItem(trackingKey),
        AsyncStorage.getItem('bible.reader.lastPosition'),
      ]),
    [],
  );
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadCatalog()
        .then(([list, active, saved, last]) => {
          if (!alive) return;
          const chosen =
            list.find((v) => v.id === saved) ?? list.find((v) => v.id === active) ?? list[0];
          setVersions(list);
          setId(normalizeVersionId(chosen?.id));
          try {
            setPosition(JSON.parse(last || 'null'));
          } catch {
            setPosition(undefined);
          }
        })
        .catch(() => {
          if (alive) setError(true);
        });
      return () => {
        alive = false;
      };
    }, [loadCatalog]),
  );
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let alive = true;
      const refresh = () => {
        void getVersionProgressSummary(id)
          .then((result) => {
            if (alive) {
              setSummary(result);
              setDates(getAllReadingProgress(id));
            }
          })
          .catch(() => {
            if (alive) setError(true);
          });
      };
      refresh();
      const off = onProgressUpdated(refresh);
      if (retry > 0) setError(false);
      getVersionBooksManifest(id)
        .then((items) => {
          if (alive) {
            setBooks(items);
            setLoaded(id);
            setError(!items.length);
          }
        })
        .catch(() => {
          if (alive) setError(true);
        });
      return () => {
        alive = false;
        off();
      };
    }, [id, retry]),
  );
  const rows = useMemo(() => books.map((b) => summarize(b, summary[b.bookId])), [books, summary]);
  const visible = useMemo(
    () =>
      rows.filter(
        (b) =>
          (!scope || b.testament === scope) &&
          (filter === 'All' || filter === b.status) &&
          (b.nativeName + ' ' + b.englishName).toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [rows, scope, query, filter],
  );
  const opened = rows.find((r) => r.bookId === open);
  const version = versions.find((v) => v.id === id);
  const jump = async (b: Row, n: number, verse = 1) => {
    try {
      await setActiveVersionId(id);
      setOpen(0);
      router.navigate({
        pathname: '/(tabs)',
        params: {
          jumpBook: String(b.bookId),
          jumpChapter: String(n),
          resumeVerse: String(verse),
          jumpKey: String(Date.now()),
        },
      });
    } catch {
      Alert.alert('Could not open this version', 'Check your Library and retry.');
    }
  };
  const last = rows.find(
    (b) => b.bookId === position?.bookId && b.availableChapters.includes(position.chapter),
  );
  const resume =
    last ?? rows.find((r) => r.partial.length) ?? rows.find((r) => r.left.length) ?? rows[0];
  const chapter =
    last && position
      ? position.chapter
      : (resume?.partial[0] ?? resume?.left[0] ?? resume?.availableChapters[0]);
  const stats = (group?: string) =>
    rows.reduce(
      (a, b) =>
        group && b.testament !== group
          ? a
          : { weight: a.weight + b.weight, total: a.total + b.total, done: a.done + b.done.length },
      { weight: 0, total: 0, done: 0 },
    );
  const all = stats();
  const days = useMemo(() => {
    const byId = new Map(rows.map((r) => [r.bookId, r.availableChapters]));
    return new Set(
      dates.filter((d) => byId.get(d.book_id)?.includes(d.chapter)).map((d) => d.read_date.slice(0, 10)),
    );
  }, [dates, rows]);
  const today = new Date(),
    month = dayKey(today).slice(0, 7);
  const selectedDate = logDate ?? dayKey(today);
  const count = [...days].filter((d) => d.startsWith(month)).length;
  const palette = tones(t.isDark);
  const totals = [all, stats('OT'), stats('NT')];
  const overview = (
    <View style={{ gap: 18 }}>
      <View
        style={[
          kit.row,
          { alignItems: 'center', gap: 10, justifyContent: 'space-around', marginTop: 6 },
        ]}
      >
        <Pressable accessibilityLabel="Log a reading" accessibilityRole="button" onPress={showLog}>
          <ReadingRings
            fractions={totals.map((g) => (g.total ? g.weight / g.total : 0))}
            label={percentage(all.weight, all.total)}
          />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 5, gap: 6 }}>
          {totals.map((group, i) => {
            const key = i === 1 ? 'OT' : i === 2 ? 'NT' : null;
            const color = [palette.pink, palette.lime, palette.cyan][i];
            return group.total ? (
              <Pressable
                key={i}
                accessibilityRole="button"
                onPress={() => {
                  setScope(scope === key ? null : key);
                  setFilter('All');
                  setQuery('');
                  showLog();
                }}
                style={{ minHeight: 46, justifyContent: 'center' }}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{ fontSize: 14, fontWeight: '500', color: t.text }}
                >
                  {['Chapters', 'Old Testament', 'New Testament'][i]}
                </Text>
                <Text
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  style={{ fontSize: 23, fontWeight: '700', color, fontVariant: ['tabular-nums'] }}
                >
                  {group.done}
                  <Text style={{ fontSize: 16, fontWeight: '500' }}> / {group.total}</Text>
                </Text>
              </Pressable>
            ) : null;
          })}
        </View>
      </View>
      {resume && (
        <Pressable
          accessibilityRole="button"
          onPress={() => jump(resume, chapter, last && position?.versionId === id ? position.verse : 1)}
          style={({ pressed }) => [
            kit.row,
            {
              gap: 14,
              minHeight: 65,
              paddingVertical: 8,
              transform: [{ translateX: pressed && motion ? 2 : 0 }],
            },
          ]}
        >
          <View
            style={{
              height: 46,
              width: 38,
              backgroundColor: t.isDark ? '#214CFF' : '#305FF1',
              borderRadius: 5,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                position: 'absolute',
                left: 5,
                width: 1,
                height: '100%',
                backgroundColor: '#FFFFFF66',
              }}
            />
            <Glyph name="book" size={20} color="white" />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: t.textMuted, fontSize: 13, fontWeight: '500' }}>
              {last ? 'Continue reading' : 'Read next'}
            </Text>
            <Text numberOfLines={1} style={{ color: t.text, fontSize: 18, fontWeight: '600' }}>
              {resume.nativeName} {chapter}
            </Text>
          </View>
          <Glyph name="next" size={17} color={t.textMuted} />
        </Pressable>
      )}
      <View
        style={{
          borderTopWidth: StyleSheet.hairlineWidth,
          borderColor: t.border,
          paddingTop: 12,
          gap: 10,
        }}
      >
        <View style={[kit.row, { justifyContent: 'space-between' }]}>
          <Text style={{ color: t.text, fontWeight: '700' }}>Last 7 days</Text>
          <Text style={{ color: t.textMuted }}>
            {count} {count === 1 ? 'day' : 'days'} this month
          </Text>
        </View>
        <View style={[kit.row, { justifyContent: 'space-between' }]}>
          {Array.from({ length: 7 }, (_, i) => {
            const d = new Date(today);
            d.setDate(d.getDate() + i - 6);
            const read = days.has(dayKey(d));
            return (
              <Pressable
                key={i}
                onPress={() => {
                  setLogDate(dayKey(d));
                  showLog();
                }}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityHint="Log a reading for this date"
                accessibilityLabel={dayKey(d) + (read ? ' read' : '')}
                style={{ gap: 5, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 12, color: t.textMuted }}>
                  {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][d.getDay()]}
                </Text>
                <View
                  style={{
                    width: 30,
                    height: 30,
                    borderWidth: 1,
                    borderColor: dayKey(d) === selectedDate ? t.primary : 'transparent',
                    backgroundColor: read ? palette.pink : t.surfaceMuted,
                    borderRadius: 15,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {read ? (
                    <Glyph name="check" color="white" size={18} />
                  ) : (
                    <Text style={{ color: t.text }}>{d.getDate()}</Text>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
  const header = (
    <View style={{ gap: 10, paddingBottom: 10 }}>
      {!wide && <Fold open={showSummary}>{overview}</Fold>}
      <View
        onLayout={(e) => {
          logOffset.current = e.nativeEvent.layout.y;
        }}
        style={[kit.row, { marginTop: wide ? 0 : 12 }]}
      >
        <Text style={[kit.title, { color: t.text, flex: 1 }]}>
          Log a reading{scope ? ' · ' + scope : ''}
        </Text>
        <Action
          icon="calendar"
          label={selectedDate === dayKey(today) ? 'Today' : selectedDate}
          small
          onPress={() => setCalendar(true)}
        />
      </View>
      <Text style={{ color: t.textMuted, lineHeight: 20 }}>
        Select a book to log chapters you’ve read anywhere.
      </Text>
      <View
        style={[kit.row, { paddingHorizontal: 12, backgroundColor: t.surfaceMuted, borderRadius: 14 }]}
      >
        <Glyph name="search" color={t.textMuted} size={19} />
        <TextInput
          underlineColorAndroid="transparent"
          style={{ flex: 1, minHeight: 46, color: t.text, fontSize: 16 }}
          value={query}
          onChangeText={setQuery}
          placeholder="Find a book"
          placeholderTextColor={t.textMuted}
          accessibilityLabel="Find a book"
        />
        {!!query && (
          <Pressable style={kit.tap} onPress={() => setQuery('')} accessibilityLabel="Clear search">
            <Glyph name="close" color={t.primary} />
          </Pressable>
        )}
      </View>
      <Segments
        labels={filters}
        index={filters.indexOf(filter)}
        onSelect={(i) => {
          setFilter(filters[i]);
          if (i === 0) setScope(null);
        }}
      />
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: t.surface }}>
      <AppHeader
        title="Progress"
        disclosure={
          wide || error || !id || loaded !== id
            ? undefined
            : {
                expanded: showSummary,
                label: showSummary ? 'Collapse progress summary' : 'Expand progress summary',
                toggle: () => {
                  listRef.current?.scrollToOffset({ offset: 0, animated: false });
                  setShowSummary((v) => !v);
                },
              }
        }
        right={
          <Action
            small
            label={version?.shortName ?? 'Version'}
            icon="down"
            onPress={() => setPicker(true)}
          />
        }
      />
      {error ? (
        <View style={{ padding: 25, gap: 12 }}>
          <Text style={{ color: t.text }}>
            Could not read this translation. Check the download in Library.
          </Text>
          <Action
            label="Try again"
            onPress={() => {
              setError(false);
              setRetry((v) => v + 1);
              if (!id)
                void loadCatalog()
                  .then(([list, active]) => {
                    setVersions(list);
                    setId(active);
                  })
                  .catch(() => setError(true));
            }}
          />
          <Action label="Library" onPress={() => router.navigate('/bibles')} />
        </View>
      ) : !id || loaded !== id ? (
        <ActivityIndicator color={t.primary} style={{ marginTop: 40 }} />
      ) : (
        <View
          style={{ flex: 1, flexDirection: 'row', alignSelf: 'center', width: '100%', maxWidth: 1120 }}
        >
          {wide && (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 24 }}>
              {overview}
            </ScrollView>
          )}
          <FlatList
            ref={listRef}
            style={{ flex: wide ? 1.25 : 1 }}
            data={visible}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 6, paddingBottom: 36 }}
            ListHeaderComponent={header}
            keyExtractor={(b) => String(b.bookId)}
            ListEmptyComponent={
              <Action
                label="No matches · Show all books"
                onPress={() => {
                  setQuery('');
                  setFilter('All');
                  setScope(null);
                }}
              />
            }
            renderItem={({ item: b }) => (
              <Pressable
                onPress={() => setOpen(b.bookId)}
                accessibilityRole="button"
                accessibilityLabel={`${b.nativeName}, ${b.done.length} complete out of ${b.total}`}
                style={({ pressed }) => [
                  kit.row,
                  {
                    backgroundColor: t.surface,
                    transform: [{ translateX: pressed && motion ? 2 : 0 }],
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderColor: t.border,
                    paddingVertical: 14,
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>{b.nativeName}</Text>
                  {b.nativeName !== b.englishName && (
                    <Text style={{ color: t.textMuted, fontSize: 13 }}>{b.englishName}</Text>
                  )}
                  <View style={{ flexDirection: 'row', gap: 2, flexWrap: 'wrap' }}>
                    {b.availableChapters.map((n) => (
                      <View
                        key={n}
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 4,
                          backgroundColor: b.done.includes(n)
                            ? palette.lime
                            : b.partial.includes(n)
                              ? '#DA962E'
                              : t.border,
                        }}
                      />
                    ))}
                  </View>
                </View>
                <Text style={{ color: t.textMuted, fontVariant: ['tabular-nums'] }}>
                  {b.done.length} / {b.total}
                </Text>
                <Glyph name={b.left.length ? 'next' : 'check'} size={19} color={t.primary} />
              </Pressable>
            )}
          />
        </View>
      )}
      {opened && (
        <BookLog
          book={opened}
          logDate={selectedDate}
          onClose={() => setOpen(0)}
          onOpen={(n) => jump(opened, n)}
          onChange={(numbers, read) => {
            try {
              setChaptersRead(id, opened.bookId, numbers, read, selectedDate);
            } catch {
              Alert.alert('Could not save', 'Please try again.');
            }
          }}
        />
      )}
      <Calendar
        visible={calendar}
        selectedDate={selectedDate}
        onClose={() => setCalendar(false)}
        onSelectDate={(date) => {
          if (date > dayKey(new Date())) {
            Alert.alert('Choose today or an earlier date');
            return;
          }
          setLogDate(date);
          setCalendar(false);
        }}
        markedDates={[...days]}
        title="When did you read?"
      />
      {picker && (
        <Sheet title="Progress version" onClose={() => setPicker(false)}>
          {versions.map((v) => (
            <Pressable
              key={v.id}
              style={[kit.row, { minHeight: 52 }]}
              accessibilityRole="button"
              onPress={() => {
                setId(v.id);
                setPicker(false);
                setScope(null);
                setQuery('');
                setFilter('All');
                void AsyncStorage.setItem(trackingKey, v.id).catch(() => undefined);
              }}
            >
              <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>{v.name}</Text>
              {v.id === id && <Glyph name="check" color={t.primary} />}
            </Pressable>
          ))}
          <Action
            label="Manage versions"
            onPress={() => {
              setPicker(false);
              router.navigate('/bibles');
            }}
          />
        </Sheet>
      )}
    </View>
  );
}
