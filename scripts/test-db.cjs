// Node 24, TypeScript and an in-memory SQLite database. No app data is used.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs'),
  path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../src');
// Each instance owns a fresh SQLite database, virtual file system and module cache.
function createFixture(readSource = (file) => fs.readFileSync(file, 'utf8')) {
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
    const code = ts.transpileModule(readSource(file), {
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
  return { sql, files, load, mocks };
}
module.exports = { createFixture };
