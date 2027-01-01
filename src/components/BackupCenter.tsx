import Animated from 'react-native-reanimated';
import { useMotion, paneEntry } from './Motion';
import { useState, useEffect, useRef } from 'react';
import { View, Text, Alert, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import * as Sharing from 'expo-sharing';

import { useAppTheme } from '@/constants/ThemeContext';
import { tones } from '@/constants/colors';
import {
  exportBackup,
  listLocalBackups,
  pickBackup,
  parseBackup,
  readPickedBackupUri,
  restoreWithRecovery,
  type SavedBackupItem,
  type BackupFile,
} from '@/db/backupManager';
import { Action, Glyph, kit } from './FieldKit';

function dateLabel(item: SavedBackupItem) {
  return item.modificationTime
    ? new Date(item.modificationTime * 1000).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : item.dateFolder || item.fileName;
}
function summary(file: BackupFile) {
  const d = file.tables;
  return [
    ['Saved verses', d.highlights.length],
    ['Notes', d.messages.length],
    ['Journal entries', d.daily_entries?.length || d.daily_devotions?.length || 0],
    ['Prayer points', d.prayer_points?.length ?? 0],
    ['Chapter records', d.reading_progress_v2?.length || d.reading_progress?.length || 0],
    ['Verse marks', d.verse_read_progress?.length ?? 0],
  ] as const;
}
export default function BackupCenter({
  onBusy,
  onClose,
  onRestored,
}: {
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  onRestored: () => void;
}) {
  const { theme: t } = useAppTheme(),
    c = tones(t.isDark);
  const [items, setItems] = useState<SavedBackupItem[]>();
  const [limit, setLimit] = useState(5);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState<{ file: BackupFile; name: string } | null>(null);
  const motion = useMotion();
  const lock = useRef(false);
  useEffect(() => {
    let live = true;
    void listLocalBackups()
      .then((list) => {
        if (live) setItems(list);
      })
      .catch(() => {
        if (live) setItems([]);
      });
    return () => {
      live = false;
    };
  }, []);
  async function run(task: string, fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    onBusy(true);
    setBusy(task);
    setStatus('');
    try {
      await fn();
    } catch (e) {
      Alert.alert('Could not finish', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      lock.current = false;
      onBusy(false);
      setBusy('');
    }
  }
  const create = () =>
    run('Saving backup', async () => {
      const result = await exportBackup();
      setStatus('Saved to ' + result.displayPath);
      setItems(await listLocalBackups());
    });
  const select = (item?: SavedBackupItem) =>
    run('Checking file', async () => {
      const candidate = item
        ? { file: parseBackup(await readPickedBackupUri(item.uri)), name: item.fileName }
        : await pickBackup();
      if (candidate) setPreview(candidate);
    });
  const confirm = () => {
    if (!preview) return;
    Alert.alert(
      'Replace current data?',
      'Saved verses, notes, journal and progress will be replaced by this file. Selah will save a recovery copy on this device first.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Replace and restore',
          style: 'destructive',
          onPress: () =>
            void run('Saving recovery copy and restoring', async () => {
              await restoreWithRecovery(preview.file);
              setPreview(null);
              setStatus('Restored. Your previous data is saved under Before restore.');
              onRestored();
              setItems(await listLocalBackups());
            }),
        },
      ],
    );
  };
  const share = (item: SavedBackupItem) =>
    run('Opening share options', async () => {
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is unavailable on this device.');
      await Sharing.shareAsync(item.uri, {
        mimeType: 'application/json',
        dialogTitle: 'Share a backup',
      });
    });
  const latest = items?.[0];
  const muted = [kit.body, { color: t.textMuted }];
  const back = () => {
    if (lock.current) return;
    if (preview) setPreview(null);
    else onClose();
  };
  return (
    <Animated.View
      entering={motion ? paneEntry : undefined}
      style={{
        borderTopWidth: StyleSheet.hairlineWidth,
        borderColor: t.border,
        paddingBottom: 18,
        gap: 8,
      }}
    >
      <View style={[kit.row, { minHeight: 48 }]}>
        <Text accessibilityRole="header" style={{ flex: 1, fontSize: 15, color: t.textMuted }}>
          {preview
            ? 'Review backup'
            : latest
              ? dateLabel(latest)
              : items
                ? 'No backups yet'
                : 'Checking…'}
        </Text>
        <Pressable
          accessibilityLabel={preview ? 'Back to backups' : 'Close'}
          accessibilityRole="button"
          disabled={!!busy}
          onPress={back}
          style={kit.tap}
        >
          <Glyph name={preview ? 'back' : 'close'} color={t.textMuted} size={19} />
        </Pressable>
      </View>
      {busy && (
        <View style={[kit.row, { paddingVertical: 6 }]}>
          <ActivityIndicator color={t.primary} />
          <Text accessibilityLiveRegion="polite" style={{ color: t.text, flex: 1 }}>
            {busy}…
          </Text>
        </View>
      )}
      {preview ? (
        <View style={{ gap: 15 }}>
          <Text style={{ fontSize: 17, fontWeight: '600', color: t.text }}>{preview.name}</Text>
          {Number.isFinite(Date.parse(preview.file.exportedAt)) && (
            <Text style={muted}>{new Date(preview.file.exportedAt).toLocaleString()}</Text>
          )}
          {summary(preview.file).map(([label, count]) => (
            <View key={label} style={[kit.row, { minHeight: 31 }]}>
              <Text style={{ color: t.text, fontSize: 16, flex: 1 }}>{label}</Text>
              <Text
                style={{
                  fontSize: 18,
                  fontVariant: ['tabular-nums'],
                  fontWeight: '600',
                  color: c.cyan,
                }}
              >
                {count.toLocaleString()}
              </Text>
            </View>
          ))}
          <Text style={[kit.body, { color: c.red }]}>
            Restoring replaces current data, including categories with zero items. Your downloaded Bibles
            stay on this device.
          </Text>
          <Action label="Restore this backup" solid icon="restore" disabled={!!busy} onPress={confirm} />
        </View>
      ) : (
        <View style={{ gap: 13 }}>
          <View style={[kit.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
            <Action small icon="archive" solid label="Back up now" onPress={create} disabled={!!busy} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Restore from file"
              disabled={!!busy}
              onPress={() => select()}
              style={[kit.row, { minHeight: 44, paddingHorizontal: 8 }]}
            >
              <Glyph name="restore" color={t.primary} size={18} />
              <Text style={{ color: t.primary, fontWeight: '600', fontSize: 15 }}>Restore</Text>
            </Pressable>
          </View>
          {!!status && (
            <Text accessibilityLiveRegion="polite" selectable style={[kit.body, { color: c.lime }]}>
              {status}
            </Text>
          )}
          {!!latest && (
            <>
              <Text style={[kit.title, { color: t.text, marginTop: 12 }]}>On this device</Text>

              {items?.slice(0, limit).map((item) => (
                <View
                  key={item.uri}
                  style={[
                    kit.row,
                    {
                      paddingBottom: 10,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: t.border,
                    },
                  ]}
                >
                  <Pressable
                    disabled={!!busy}
                    accessibilityRole="button"
                    accessibilityLabel={'Review ' + item.fileName}
                    onPress={() => select(item)}
                    style={{
                      flex: 1,
                      gap: 5,
                      minHeight: 46,
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>
                      {dateLabel(item)}
                    </Text>
                    <Text style={{ color: t.textMuted, fontSize: 13 }}>
                      {item.fileName.startsWith('Before_restore_') ? 'Before restore' : 'Backup'}
                      {item.size != null
                        ? '  ·  ' +
                          (item.size < 1048576
                            ? Math.ceil(item.size / 1024) + ' KB'
                            : (item.size / 1048576).toFixed(1) + ' MB')
                        : ''}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'Share ' + item.fileName}
                    style={kit.tap}
                    onPress={() => share(item)}
                    disabled={!!busy}
                  >
                    <Glyph name="upload" color={t.primary} size={21} />
                  </Pressable>
                </View>
              ))}
              {items && items.length > limit && (
                <Action label="Show more" onPress={() => setLimit((v) => v + 10)} />
              )}
            </>
          )}
        </View>
      )}
    </Animated.View>
  );
}
