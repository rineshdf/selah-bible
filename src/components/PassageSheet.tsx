import { Segments } from './Motion';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { loadChapterVerses, type VersionBookManifestEntry as Book } from '@/db/bibleLoader';
import { getVersionProgressSummary } from '@/db/database';
import { useAppTheme } from '@/constants/ThemeContext';
import { Action, NumberGrid, Sheet, Glyph, kit } from '@/components/FieldKit';

export type JumpStep = 'Book' | 'Chapter' | 'Verse';
export default function PassageSheet({
  initial,
  books,
  version,
  book,
  chapter,
  verse,
  onClose,
  onRead,
}: {
  initial: JumpStep;
  books: Book[];
  version: string;
  book: number;
  chapter: number;
  verse: number;
  onClose: () => void;
  onRead: (b: number, c: number, v: number) => void;
}) {
  const { theme: t } = useAppTheme();
  const [step, setStep] = useState<JumpStep>(initial);
  const [b, setB] = useState(book),
    [c, setC] = useState(chapter),
    [query, setQuery] = useState('');
  const [done, setDone] = useState<number[]>([]);
  const [result, setResult] = useState<{ key: string; nums: number[]; error?: string }>();
  const [retry, setRetry] = useState(0);
  const entry = books.find((x) => x.bookId === b);
  const key = `${version}/${b}/${c}`;
  useEffect(() => {
    let live = true;
    if (step === 'Verse')
      loadChapterVerses(version, b, c)
        .then((r) => {
          if (live) setResult({ key, nums: r.verses.map((v) => v.verse) });
        })
        .catch((e) => {
          if (live) setResult({ key, nums: [], error: e.message });
        });
    if (step === 'Chapter')
      getVersionProgressSummary(version)
        .then((data) => {
          if (live) setDone(data[b]?.readChapters ?? []);
        })
        .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [version, step, b, c, key, retry]);
  const match = /^(.+?)\s+(\d+)(?:[:.](\d+))?$/.exec(query.trim());
  const term = (match?.[1] ?? query).trim().toLowerCase();
  const filtered = books.filter((x) =>
    (x.nativeName + ' ' + x.englishName).toLowerCase().includes(term),
  );
  const tabs: JumpStep[] = ['Book', 'Chapter', 'Verse'];
  return (
    <Sheet
      title="Find a passage"
      scrollKey={step}
      pinned={<Segments labels={tabs} index={tabs.indexOf(step)} onSelect={(i) => setStep(tabs[i])} />}
      onClose={onClose}
      footer={
        step === 'Verse' ? (
          <Action
            solid
            icon="book"
            label={`Read ${entry?.nativeName} ${c} from start`}
            onPress={() => onRead(b, c, 1)}
          />
        ) : undefined
      }
    >
      <View style={{ gap: 10 }}>
        {step === 'Book' ? (
          <>
            <View style={[kit.row, { borderBottomWidth: 1, borderColor: t.border }]}>
              <Glyph name="search" color={t.primary} size={20} />
              <TextInput
                underlineColorAndroid="transparent"
                autoCorrect={false}
                value={query}
                onChangeText={setQuery}
                accessibilityLabel="Search books or references"
                style={{ flex: 1, minHeight: 46, fontSize: 16, color: t.text }}
                placeholder="Book or reference, e.g. John 3:16"
                placeholderTextColor={t.textMuted}
              />
            </View>
            {!filtered.length && (
              <Text style={{ color: t.textMuted }}>No matching book in this version.</Text>
            )}
            {filtered.map((x, i) => {
              const requested = Number(match?.[2]),
                valid = match && x.availableChapters.includes(requested);
              return (
                <View key={x.bookId}>
                  {filtered[i - 1]?.testament !== x.testament && (
                    <Text style={{ color: t.primary, fontWeight: '700', marginVertical: 6 }}>
                      {x.testament === 'OT' ? 'Old Testament' : 'New Testament'}
                    </Text>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setB(x.bookId);
                      setDone([]);
                      setC(valid ? requested : x.availableChapters[0]);
                      if (valid && match?.[3]) onRead(x.bookId, requested, Number(match[3]));
                      else setStep(valid ? 'Verse' : 'Chapter');
                    }}
                    style={[kit.row, { minHeight: 48 }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          color: x.bookId === book ? t.primary : t.text,
                          fontSize: 17,
                          fontWeight: '600',
                        }}
                      >
                        {x.nativeName}
                      </Text>
                      {x.englishName !== x.nativeName && (
                        <Text style={{ color: t.textMuted }}>{x.englishName}</Text>
                      )}
                    </View>
                    <Text style={{ color: t.textMuted }}>
                      {valid ? match[2] + (match[3] ? ':' + match[3] : '') : x.availableChapters.length}
                    </Text>
                    <Glyph size={18} color={t.primary} name="next" />
                  </Pressable>
                </View>
              );
            })}
          </>
        ) : !entry ? (
          <Action label="Choose a book in this version" onPress={() => setStep('Book')} />
        ) : (
          <>
            <Text style={[kit.title, { color: t.text }]}>
              {entry.nativeName} {step === 'Verse' ? c : ''}
            </Text>
            {step === 'Chapter' ? (
              <>
                <Text style={{ color: t.textMuted }}>
                  Pick a chapter, then a verse. Blue chapters are read.
                </Text>
                <NumberGrid
                  numbers={entry.availableChapters}
                  done={done}
                  selected={b === book ? [chapter] : []}
                  label="Chapter"
                  onPick={(n) => {
                    setC(n);
                    setStep('Verse');
                  }}
                />
              </>
            ) : result?.key !== key ? (
              <ActivityIndicator color={t.primary} />
            ) : result.error ? (
              <>
                <Text style={{ color: t.text }}>{result.error}</Text>
                <Action label="Retry" onPress={() => setRetry((v) => v + 1)} />
              </>
            ) : (
              <NumberGrid
                numbers={result.nums}
                selected={b === book && chapter === c ? [verse] : []}
                label="Verse"
                onPick={(v) => onRead(b, c, v)}
              />
            )}
          </>
        )}
      </View>
    </Sheet>
  );
}
