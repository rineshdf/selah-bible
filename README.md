# Selah Bible

[![Expo SDK](https://img.shields.io/badge/Expo-SDK%2058-000020?style=for-the-badge&logo=expo&logoColor=white)](https://expo.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SQLite](https://img.shields.io/badge/SQLite-expo--sqlite-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://docs.expo.dev/versions/latest/sdk/sqlite/)
[![Platform](https://img.shields.io/badge/Platform-Android%20%7C%20iOS-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://reactnative.dev)
[![Release v2.0.0](https://img.shields.io/badge/Release-v2.0.0-6D28D9?style=for-the-badge&logo=github&logoColor=white)](https://github.com/rineshdf/selah-bible/releases/tag/v2.0.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)

Read Scripture, track reading in a paper Bible, and keep notes and prayers together. Tamil BSI works offline from the first launch. Add other editions from Library.

## Install Selah Bible 2.0

> [!IMPORTANT]
> **Upgrading from Android v1? Save an external backup before uninstalling.** Version 2 uses a new private signing key. Android requires a one-time reinstall. Uninstalling can erase your entries and any backups still inside Selah.

1. In v1.1.1 open **Library → Backup → Save Backup to Device**.
2. Copy the dated JSON file to Downloads, a PC or your own private storage. If a share sheet opens, save a copy from there. Verify the copy opens and contains your entries. Keep your installed app until you have this copy.
3. Uninstall v1 and install the v2 APK. First-time users can install it directly.
4. Open **Library → My Bibles → Backups → Restore**. Choose the JSON, check the counts, then confirm. Check your entries and download any extra translations again.

| Device | File | Installation |
| --- | --- | --- |
| Android phones and tablets | [Signed APK](https://github.com/rineshdf/selah-bible/releases/download/v2.0.0/Selah-Bible-v2.0.0.apk) | Open the APK on Android and follow the installation prompt. |
| iPhone and iPad | [Unsigned device IPA](https://github.com/rineshdf/selah-bible/releases/download/v2.0.0/Selah-Bible-v2.0.0-ios-unsigned.ipa) | Requires Apple signing before installation. |

Android release signing certificate (SHA-256) for version 2 and later

`43D174196FDDC47D9897FAD2BAB9BEF8FFCA5FF885EFFAC8BC81D19A0DDF444C`

[Release notes and SHA-256 checksums](https://github.com/rineshdf/selah-bible/releases/tag/v2.0.0)

### Free iOS testing

Each tester signs their own copy. On Windows, follow the [AltStore Classic setup guide](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows). Transfer the IPA to Files on the iPhone or iPad. In AltStore, use **My Apps → +** to select it. [Refresh it within seven days](https://faq.altstore.io/altstore-classic/your-altstore) when using a free account. Keep a separate backup before reinstalling.

On a Mac, developers can build the project in Xcode with a free [Personal Team](https://developer.apple.com/help/account/basics/about-your-developer-account/). Public App Store distribution requires Apple Developer Program membership. No Apple credentials belong in this repository.

## Quick guide

| I want to… | Where to go |
| --- | --- |
| Read a specific verse | Tap the book name in **Read** and enter `John 3:16`, or choose the book, chapter and verse. Tap the version at the top to change translations. Swipe sideways for the next or previous chapter. **Aa** opens text size and appearance. |
| Track reading in my paper Bible | Open **Progress** and tap the rings. Pick a book, select chapters, then tap **Mark read**. For a range, choose its first and last chapters. Tap a day in the weekly strip or the date beside **Log a reading** to backdate it. |
| See what I’ve finished | The pink ring tracks the whole edition, lime tracks the Old Testament and cyan tracks the New Testament. The rings include partial readings. The chapter count includes completed chapters only. Progress follows the same book and chapter across translations. A partial edition shows its own available chapters. |
| Write a reflection or prayer | Choose a day and section in **Journal**. Type to save locally. **+ New** starts another entry. Tap the monthly strip for a calendar or **History** to search previous days. |
| Take sermon notes | Tap **Notes → New note**. Your first point is ready to type. The title, preacher, date and points save as you edit. |
| Save a verse | Tap verses to select them. Blue numbers show the selection. Pick a color to save or **Cancel** to clear the selection. To erase a highlight, select it and tap **Remove**. |
| Read in another language | Open **Library → Discover** or search by language in its own script. Download the edition, then select it in **My Bibles**. Use **Storage** for coverage, repair and space used. |
| Move to another device | Use **Library → My Bibles → Backups** and save a copy outside the app before uninstalling or changing phones. Keep the original until you’ve verified the restored notes. |

### Bible coverage

The curated set has 42 editions across 27 languages, including the bundled Tamil BSI. The other editions download on demand. Two Hebrew editions are Old Testament only and the Greek Textus Receptus and Sanskrit in Tamil script are New Testament only. The online catalog may offer additional partial translations. When only the book list is available, uncached chapters need a connection.

Sources include [GetBible](https://api.getbible.net/v2/translations.json) and the [HelloAO translation catalog](https://bible.helloao.org/api/available_translations.json). Each translation retains its own license. The app’s license covers the code.

### Run the preview locally

Use Node 24 and the locked dependencies. In the project directory run `npm ci`, then `npx expo start --go --lan`. Connect the phone to the same Wi-Fi and scan the printed code in a compatible Expo Go. Expo Go uses separate storage from the installed APK. Use test entries for the preview.

Run `npx tsc --noEmit`, `npx expo lint` and `node scripts/check-reader.cjs`. The reader test uses in-memory SQLite, the bundled Bible and a sparse fixture. Pass additional downloaded JSON file paths as arguments to check their chapters offline.

---

## Reading and notes

### 1. Library

**My Bibles** shows installed editions. **Discover** groups available editions by language. Search using a version name, short code or language. A check marks the active Bible.

### 2. High-Contrast Verse Highlighting & Context Reader
- The blue number marks a temporary selection. Highlighted text stays colored when you leave the reader. A check means you marked that verse read.
- In **Saved**, tap **Read** to view the verse or use the arrows to browse your saved verses. **Full chapter** opens the surrounding text. **Verse only** returns to the saved text.

### 3. Daily Walk Spiritual Journal
- **Structured Sections**:
  - *Rhema — Word from God*: Capture prophetic promises and scripture impressions with color badges.
  - *Daily Devotion*: Document insights and personal applications from daily reading.
  - *Prayer & Worship*: Dedicated space for worship notes, thanksgiving, and communion.
  - *Prayer Points*: Interactive prayer requests with answered checkboxes, dates, and linked thanksgiving scriptures.
- **7-Day Week Strip & Calendar Modal**: Seamless day-by-day navigation with an inline `↺ Today` jump button.
- Search **History** for past entries, verses or prayers. Tap the arrow next to a date to open the matching section.

### 4. Preached Messages Notebook
- **Structured Sermon Notes**: Organize message notes with serial-numbered blocks, headings, bullet lists, and reflection points.
- **Inline Multi-Version Scripture Cards**: Attach scripture citations directly into message blocks across any installed Bible translation.
- **Preacher & Date Metadata**: Filter and find past sermons quickly by speaker, topic, or date.

### 5. Progress

Track whole chapters or individual verses. The rings include partial readings. Use the calendar to log earlier readings, including time spent with a paper Bible.

### 6. Backup and restore

- Open **Library → My Bibles → Backups**. **Back up now** saves notes, journal, highlights and reading progress. Share the file to keep a copy outside the app.
- Tap a saved copy or **Restore** to review the counts before confirming. Restoring replaces the current data, including categories with zero entries. Selah makes a recovery copy first. Downloaded Bible files stay on the device.

---

## Build from source

Use Node 24 and `npm ci`. GitHub Actions builds the two release candidates on the [mobile workflow](.github/workflows/mobile-build.yml). Run it manually from **Actions** for a new commit. The build jobs have read access and never receive signing keys.

- **Android** uses JDK 17, Android SDK CMake 3.31.6 and the checked-in Android project. From `android/`, run `./gradlew :app:assembleRelease` (Windows `.\gradlew.bat :app:assembleRelease`). Sign `app/build/outputs/apk/release/app-release-unsigned.apk` using [Android Build Tools](https://developer.android.com/tools/apksigner) and verify the signing certificate before publishing. Preserve the release key for all future updates. When changing native configuration, sync the Android project and review any generated signing changes.
- **iOS** uses macOS, Xcode and CocoaPods. Run `npx expo prebuild --platform ios --no-install`, then `pod install` from `ios/`. Open the generated workspace to select your team. The workflow also packages an unsigned Release build for physical devices.
- For backup compatibility checks with a local `v1.1.1` tag, run `node scripts/check-v1-migration.cjs`. The test uses in-memory databases.

## 🗂️ On-Device Data Layout (v1.1.1+)

All app-managed files live in one sandbox root (`<App Documents>/SelahBible/`), migrated automatically from the legacy `bibles/` layout on first launch:

```text
<App Documents>/
└── SelahBible/
    ├── bibles/                  # Downloaded Bible JSONs + per-chapter caches
    ├── manifests/               # Downloadable-catalog manifests
    └── backups/                 # <YYYY-MM-DD>/SelahBible_Backup_<date>_<time>.json

<Cache>/
└── SelahBible/tmp/              # Scratch space (safe to purge)

Android public (app-owned media folder):
└── Android/media/com.rinesh.selahbible/Backups/<YYYY-MM-DD>/
```

---

See the [changelog](CHANGELOG.md) for version history and [contributing guide](CONTRIBUTING.md) for development conventions.

## 📄 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for more information.

Copyright (c) 2026 **Rinesh D F**.
