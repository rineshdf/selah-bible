// Node 24, TypeScript and an in-memory SQLite database. No app data is used.
const { DatabaseSync } = require('node:sqlite');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../src');
const sql = new DatabaseSync(':memory:');
const db = {
  execSync: (s) => sql.exec(s),
  runSync: (s, args = []) => {
    const r = sql.prepare(s).run(...args);
    return { ...r, lastInsertRowId: r.lastInsertRowid };
  },
  getAllAsync: async (s, args = []) => sql.prepare(s).all(...args),
  getAllSync: (s, args = []) => sql.prepare(s).all(...args),
  getFirstSync: (s, args = []) => sql.prepare(s).get(...args),
  withTransactionSync: (f) => {
    sql.exec('BEGIN');
    try {
      f();
      sql.exec('COMMIT');
    } catch (e) {
      sql.exec('ROLLBACK');
      throw e;
    }
  },
};
const files = new Map();
const mocks = {
  'react-native': { Platform: { os: 'test' } },
  'expo-sharing': {},
  'expo-document-picker': {},
  'expo-sqlite': { openDatabaseSync: () => db },
  '@react-native-async-storage/async-storage': { getItem: async () => null },
  'expo-file-system/legacy': {
    EncodingType: { UTF8: 'utf8' },
    documentDirectory: 'mock/',
    cacheDirectory: 'tmp/',
    getInfoAsync: async (file) => ({ exists: files.has(file) }),
    makeDirectoryAsync: async () => {},
    writeAsStringAsync: async (file, data) => files.set(file, data),
    readAsStringAsync: async (file) => files.get(file),
  },
};
function load(id) {
  if (mocks[id]) return mocks[id];
  const file = path.resolve(root, id.slice(2) + '.ts');
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  mocks[id] = exports;
  Function(
    'exports',
    'require',
    code,
  )(exports, (name) =>
    name.startsWith('.') ? require(path.resolve(path.dirname(file), name)) : load(name),
  );
  return exports;
}
async function test() {
  const d = load('@/db/database'),
    b = load('@/db/bibleLoader');
  d.initDatabase();
  await d.markVersesRead('a', 1, 1, [1, 3], 31);
  assert.equal((await d.getChapterReadState('b', 1, 1)).isChapterRead, false);
  sql.exec(
    "INSERT INTO reading_progress(book_id,chapter,is_read,read_date,read_at) VALUES(1,1,1,'2026-01-01','2026-01-01');PRAGMA user_version=5",
  );
  d.initDatabase();
  const state = await d.getVersionProgressSummary('a');
  assert.equal(state[1].readChapters.length, 0);
  assert.equal(state[1].partialTotalVerseCounts[1], 31);
  assert.equal(state[1].partialVerseCounts[1], 2);
  d.setChaptersRead('b', 1, [1, 2, 3], true, '2026-01-03');
  assert.equal(d.getAllReadingProgress('b')[0].read_date, '2026-01-03');
  assert.equal((await d.getVersionProgressSummary('a'))[1].readChapters.length, 3);
  await d.unmarkVersesRead('a', 1, 1, [2], [1, 2, 3]);
  assert.deepEqual((await d.getChapterReadState('b', 1, 1)).readVerses, [1, 3]);
  d.setChaptersRead('a', 1, [2, 3], false);
  d.initDatabase();
  assert.equal((await d.getVersionProgressSummary('a'))[1].readChapters.length, 0);
  assert.equal(sql.prepare('select count(*) n from verse_read_progress').get().n, 2);
  console.log('Progress migration, partial marks, bulk log, undo and restart passed');
  const versions = [b.TAMIL_BSI_ID];
  const catalog = load('@/constants/versionCatalog');
  const books = load('@/constants/books');
  assert.ok(books.isRtlVersionMeta({ id: 'urd_irv' }));
  assert.equal(new Set(catalog.DEFAULT_VERSIONS.map((v) => v.id)).size, catalog.DEFAULT_VERSIONS.length);
  assert.ok(catalog.filterVersions('اردو', catalog.DEFAULT_VERSIONS).some((v) => v.id === 'urd_irv'));
  assert.ok(catalog.filterVersions('中文', catalog.DEFAULT_VERSIONS).some((v) => v.id === 'gb_cut'));
  const day = '2026-01-03';
  for (const section of ['devotion', 'worship', 'rhema']) {
    const row = d.addDailyEntry({ entry_date: day, section, content: 'a' });
    d.updateDailyEntry(row, { content: 'a thought', highlight_color: '#F59E0B' });
  }
  const prayer = d.addPrayerPoint({ entry_date: day, request_text: 'p' });
  d.updatePrayerPoint(prayer, { request_text: 'prayer', verse_ref: 'John 1:1' });
  d.setPrayerPointAnswered(prayer, true);
  d.initDatabase();
  const archive = await d.journalHistory();
  assert.equal(archive.entries.get(day).length, 3);
  assert.equal(archive.points.get(day)[0].request_text, 'prayer');
  const passage = {
    version_id: 1,
    version_key: 'test',
    book_id: 1,
    book_name: 'Genesis',
    chapter: 1,
    created_date: day,
  };
  const selection = [
    { verse: 1, text: 'One' },
    { verse: 2, text: 'Two' },
  ];
  const firstMarks = d.editHighlights(passage, selection, '#38BDF8');
  assert.equal(firstMarks.length, 2);
  assert.deepEqual(
    d.editHighlights({ ...passage, created_date: '2026-01-04' }, selection, '#38BDF8'),
    firstMarks,
  );
  const recolored = d.editHighlights(passage, selection.slice(1), '#F59E0B');
  assert.equal(recolored[0].color_hex, '#38BDF8');
  assert.equal(recolored[1].color_hex, '#F59E0B');
  assert.throws(() => d.editHighlights(passage, [...selection, { verse: 3, text: null }], '#ffffff'));
  assert.deepEqual(d.getHighlightsForPassage(1, 1, 1), recolored);
  assert.equal(d.editHighlights(passage, selection, null).length, 0);
  console.log('Journal archive and multi-verse highlight edits, rollback and removal passed');
  const saved = d.getDailyEntriesForDate(day);
  assert.equal(saved.length, 3);
  assert.ok(saved.every((row) => row.content === 'a thought'));
  assert.deepEqual(d.getDailyEntriesForDate('2026-01-04'), []);
  assert.equal(d.getPrayerPointsForDate(day)[0].is_answered, 1);
  assert.equal(d.getPrayerPointsForDate(day)[0].verse_ref, 'John 1:1');
  console.log('Journal updates, date separation, prayer attachments and native search passed');
  // Exercise the same preview and restore paths as the app with isolated data.
  const backups = load('@/db/backupManager');
  sql.exec(
    "UPDATE daily_entries SET verse_ref='John 1:1', verse_version_id='a', verse_text='test', verse_note='note';",
  );
  const snapshot = backups.buildBackupFile();
  const decoded = backups.parseBackup(JSON.stringify(snapshot));
  assert.throws(() => backups.parseBackup('bad json'));
  assert.throws(() => backups.parseBackup(JSON.stringify({ ...snapshot, schemaVersion: 1000 })));
  sql.exec("UPDATE daily_entries SET content='newer draft';");
  const before = backups.buildBackupFile();
  const damaged = structuredClone(decoded);
  damaged.tables.daily_entries[0].section = 'invalid';
  assert.throws(() => backups.restoreBackup(damaged));
  assert.deepEqual(backups.buildBackupFile().tables, before.tables);
  const writer = mocks['expo-file-system/legacy'].writeAsStringAsync;
  mocks['expo-file-system/legacy'].writeAsStringAsync = async () => {
    throw Error('full');
  };
  await assert.rejects(backups.restoreWithRecovery(decoded), /full/);
  assert.deepEqual(backups.buildBackupFile().tables, before.tables);
  mocks['expo-file-system/legacy'].writeAsStringAsync = writer;
  await backups.restoreWithRecovery(decoded);
  const recovery = [...files.entries()].find(([name]) => name.includes('Before_restore_'));
  assert.ok(recovery);
  assert.deepEqual(backups.parseBackup(recovery[1]).tables, JSON.parse(JSON.stringify(before.tables)));
  assert.deepEqual(backups.buildBackupFile().tables, snapshot.tables);
  assert.deepEqual((await d.getChapterReadState('b', 1, 1)).readVerses, [1, 3]);
  console.log('Backup preview, write failure, rollback, recovery, attachments and partial marks passed');
  for (const file of process.argv.slice(2)) {
    const base = path.basename(file, '.json');
    const id = catalog.DEFAULT_VERSIONS.find((v) => v.id === 'gb_' + base)?.id ?? base;
    const local = b.normalizeAnyBiblePayload(id, JSON.parse(fs.readFileSync(file, 'utf8')));
    assert.ok(local.books.length);
    files.set(b.getVersionFileUri(id), JSON.stringify(local));
    versions.push(id);
  }
  global.fetch = () => {
    throw Error('unexpected network');
  };
  for (const id of versions) {
    const manifest = await b.getVersionBooksManifest(id);
    let chapters = 0,
      verses = 0;
    for (const item of manifest) {
      for (const n of item.availableChapters) {
        const data = await b.loadChapterVerses(id, item.bookId, n);
        assert.equal(data.actualBookId, item.bookId);
        assert.equal(data.actualChapter, n);
        assert.ok(data.verses.length);
        chapters++;
        verses += data.verses.length;
      }
    }
    const nt = id === 'grc_gtr' || id === 'san_tam',
      ot = id === 'heb_wlc' || id === 'heb_aleppo';
    if (catalog.findDefaultVersion(id)) {
      assert.equal(manifest.length, nt ? 27 : ot ? 39 : 66, id);
      assert.equal(chapters, nt ? 260 : ot ? 929 : 1189, id);
      assert.equal(manifest[0].bookId, nt ? 40 : 1, id);
    }
    console.log(id, manifest.length, chapters, verses);
    if (id === 'grc_gtr') assert.deepEqual([manifest.length, chapters], [27, 260]);
    if (['heb_wlc', 'heb_aleppo'].includes(id)) assert.deepEqual([manifest.length, chapters], [39, 929]);
    if (manifest.length === 66) assert.equal(chapters, 1189);
    if (id === b.TAMIL_BSI_ID || id === 'eng_kjv')
      assert.deepEqual([manifest.length, chapters, verses], [66, 1189, 31102]);
  }
  const partial = {
    versionId: 'partial',
    books: [
      {
        id: 40,
        helloaoBookId: 'MAT',
        name: 'Matthew',
        chapters: { 1: [{ verse: 1, text: 'A' }], 3: [{ verse: 5, text: 'B' }] },
      },
      { id: 41, helloaoBookId: 'MRK', name: 'Mark', chapters: { 1: [{ verse: 1, text: 'C' }] } },
    ],
  };
  files.set(b.getVersionFileUri('partial'), JSON.stringify(partial));
  const manifest = await b.getVersionBooksManifest('partial');
  assert.deepEqual(manifest[0].availableChapters, [1, 3]);
  await assert.rejects(b.loadChapterVerses('partial', 1, 1));
  assert.equal((await b.loadChapterVerses('partial', 40, 3)).verses[0].text, 'B');
  console.log('Sparse chapter and missing-book checks passed');
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
