// Run from a clone that includes the v1.1.1 commit. The previous exporter
// writes a real JSON document and the new importer starts with empty storage.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { createFixture } = require('./test-db.cjs');
const repo = path.resolve(__dirname, '..');
const release = '44f27c8925714d5151097519a5d7ca68f2419c7c';
async function verify() {
  const legacy = createFixture((file) =>
    execFileSync('git', ['show', release + ':' + path.relative(repo, file).split(path.sep).join('/')], {
      cwd: repo,
      encoding: 'utf8',
    }),
  );
  const old = legacy.load('@/db/database'),
    previous = legacy.load('@/db/backupManager');
  old.initDatabase();
  old.addHighlight({
    version_id: 1,
    book_id: 1,
    book_name: 'Genesis',
    chapter: 1,
    verse: 1,
    verse_text: 'v1 saved text',
    color_hex: '#F59E0B',
  });
  old.createMessage({ title: 'A note', message_date: '2026-12-20', preacher: 'Speaker' });
  old.addDailyEntry({ entry_date: '2026-12-25', section: 'rhema', content: 'A word' });
  old.addPrayerPoint({ entry_date: '2026-12-25', request_text: 'Reach out' });
  await old.markVersesRead('a', 1, 1, [1, 3], 31);
  const raw = JSON.stringify(previous.buildBackupFile());
  legacy.sql.close();
  const { load, sql } = createFixture();
  const current = load('@/db/database'),
    bk = load('@/db/backupManager');
  current.initDatabase();
  await bk.restoreWithRecovery(bk.parseBackup(raw));
  const result = bk.buildBackupFile().tables;
  for (const name of ['highlights', 'messages', 'daily_entries', 'prayer_points']) {
    assert.equal(result[name].length, 1);
    for (const [key, value] of Object.entries(JSON.parse(raw).tables[name][0]))
      assert.equal(result[name][0][key], value);
  }
  assert.deepEqual((await current.getChapterReadState('a', 1, 1)).readVerses, [1, 3]);
  sql.close();
  console.log(
    '1.1.1 export to clean 2.0 restore passed: highlight, sermon, prayer, journal, partial verses',
  );
}
verify().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
