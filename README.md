<div align="center">

<img src="docs/app-icon.png" width="128" alt="Deezer Lite logo">

# Deezer Lite · Desktop

![Version](https://img.shields.io/badge/version-3.2.1-a238ff)
![Windows](https://img.shields.io/badge/Windows-WebView2-0078D4)
![macOS](https://img.shields.io/badge/macOS-13%2B-black?logo=apple)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8D8?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/engine-Rust-B7410E?logo=rust&logoColor=white)
![License](https://img.shields.io/badge/license-AGPL--3.0-blue)

</div>

A lightweight Deezer client for **Windows and macOS**: networking, audio and the play queue run in **Rust**, and the
interface is a thin layer of plain HTML, CSS and JavaScript, without any framework.

<p align="center">
  <a href="https://discord.gg/fusjNAugST"><img src="https://img.shields.io/badge/Join_our_Discord-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Join our Discord"></a><br>
  Found a bug? <b>Don't hesitate to tell us!</b>
</p>

> 🐛 **Bugs and ideas**: open an [issue](https://github.com/Hippxrr/DeezerLite-Desktop/issues) (see [Contributing](#-contributing)).
>
> 📱 **On iPhone**: see [DeezerLite](https://github.com/Hippxrr/DeezerLite).
>
> 🤖 **Vibe-coded project**: largely written with AI.
>
> ⚠️ **Unofficial app**, not affiliated with Deezer: see the [Disclaimer](#%EF%B8%8F-disclaimer).

| | |
|---|---|
| **Runs on** | Windows, with Microsoft's WebView2 (the installer adds it if it is missing). macOS 13 or later, Intel and Apple silicon |
| **Needs** | A Deezer account. FLAC requires a subscription that includes lossless |
| **Get it** | [Latest release](https://github.com/Hippxrr/DeezerLite-Desktop/releases/latest) (recommended), or [build it yourself](#-building) (newest code, may have bugs) |
| **Install** | Windows installer or macOS `.dmg`. Neither is signed: see [Install](#-install) for the first launch |
| **Language** | English and French |
| **Version** | 3.2.1, the same on both systems |
| **Identifier** | `dev.local.deezerlite` |
| **Built with** | Rust, Tauri 2, HTML, CSS and JavaScript |

---

## Contents

1. [Install](#-install)
2. [Features](#-features)
3. [Privacy](#-privacy)
4. [Architecture](#-architecture)
5. [Custom theme](#-custom-theme)
6. [Building](#-building)
7. [Contributing](#-contributing)
8. [Credits](#-credits)
9. [Disclaimer](#%EF%B8%8F-disclaimer)
10. [License](#-license)

---

## 📲 Install

The apps are not signed with a paid certificate, so each system shows a warning the first time. Only go past it for a file that
comes from this repository, or that you built yourself.

### Windows

1. Download `DeezerLite-x.x.x-setup.exe` from the [latest release](https://github.com/Hippxrr/DeezerLite-Desktop/releases/latest) and run it.
2. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**.

It installs for your user only, without administrator rights. A newer installer updates the app and keeps your settings and your
session.

### macOS

1. Download `DeezerLite-x.x.x.dmg` from the [latest release](https://github.com/Hippxrr/DeezerLite-Desktop/releases/latest), open it and drag **Deezer Lite** to **Applications**.
2. Open the app. macOS blocks it: go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.
3. If macOS says that the app is damaged, run this in the Terminal, then open it again:

```bash
xattr -dr com.apple.quarantine "/Applications/Deezer Lite.app"
```

The same `.dmg` works on Intel and Apple silicon Macs.

---

## ✨ Features

### Playback

- **Selectable quality**: FLAC, MP3 320 kbps or MP3 128 kbps, depending on the subscription.
- **Gapless playback**, plus an adjustable **crossfade** from 0 to 10 s.
- **5-band equalizer** (60 Hz, 230 Hz, 910 Hz, 3.6 kHz, 14 kHz) with 13 presets and a custom mode.
- **Adjustable gain**.
- **Output device** of your choice.
- **Volume slider** linked to the system volume on macOS; on Windows, for the app alone or linked to the system, as you prefer.
- **Weak networks**: after a cut, the stream resumes where it stopped instead of restarting the track. After a longer one, up to
  10 minutes, the music starts again on its own once the network is back.
- **Resume on launch**: the last session comes back (can be turned off).

### Browsing and library

- **Home**: Flow, liked tracks, playlists, then Deezer's recommendations by category, each one can be hidden or reordered.
  What is already pinned at the top can be left out of "Recently played" (off by default).
- **Sidebar** on the left or on the right, with the pages, playlists, albums and artists you choose, in your order.
- **Search** on Deezer or in your own library, with history. A pasted Deezer link, short links included, opens what it points to.
- **Library**: playlists, albums, artists, your own MP3s, podcasts (when turned on) and stats.
- **Playlists**: create, rename or delete yours, add, remove or reorder tracks, change their cover on Deezer. Playlists of more
  than 2,000 tracks load in full.
- **Several tracks at once**: select them to play them next, add them to a playlist, like or remove them. Ctrl-click (⌘ on a Mac)
  and Shift-click work too.
- **Sort** a list by title, artist, album, duration, release date or date added, in both directions.
- **Track credits**: performers, writers, producers, label.
- **Your own MP3s**: upload them to your Deezer account, trim them, edit their title, artist, album and cover.
- **Flow**: choose the styles it plays, stop recommending a track or an artist, and undo it from the list of what you refused. It is saved on your Deezer
  account.
- **AI-generated music filter**, saved on your Deezer account.
- **Official stats**: Deezer's monthly recap, My Deezer Year and your latest listens.
- **Stats since the beginning**: every listen Deezer has kept. The app requests your data file from Deezer, fetches it once it is
  ready (often several days), or imports the one received by email, then works everything out on your computer: listening time,
  rankings, habits by hour, day and month, record day and longest streak.
- **Explicit content**: an option (off by default) shows an "E" on explicit tracks, like in Deezer.
- **Podcasts** (off by default): episodes resume where you stopped, even when that was on your other computer or your
  iPhone (the position is kept on your Deezer account), with -15 s / +30 s buttons.

### Player

- **Full-screen player** with synced lyrics (Deezer, plus LRCLIB and Genius as optional sources, in the order you choose; right-click the
  lyrics button to switch source for a track), a background taken from the cover, and buttons you can show, hide and align.
- **Queue** to rearrange by drag and drop, with the tracks already played.
- **Floating cover**: the cover alone in a small window you can move and resize, with the playback buttons.
- **Ten plain themes**, plus a [theme file](#-custom-theme) of your own.
- **Four app icons** on Windows, for the window, the taskbar and the shortcuts.

### On your computer

- **Family accounts**: choose who is listening, switch profile at any time.
- **New versions**: a window tells you when one is out, with what changed (can be turned off).
- **Media keys and system media controls**.
- **Tray icon** on Windows, **menu bar icon** on macOS, with a small player.
- **Keeps playing with the window closed**: the app stays in the tray or the menu bar. On Windows, the interface is also removed
  from memory after 5 minutes, once the music is paused.
- **Keyboard**: space to play or pause, left and right arrows to move by 10 s, up and down for the volume, Esc to go back.
- **macOS only**: playback and volume in the menu bar, with their shortcuts, and ⌃⌘F for full screen (F11 on Windows).
- **Windows only**: a warning when Bluetooth headphones fall back to phone quality, and which app caused it when Windows knows.

---

## 🔐 Privacy

- **No tracking, no analytics, no ads.** The app talks to Deezer's servers, to the host of a podcast when an episode plays,
  and to lrclib.net and genius.com for lyrics.
- **LRCLIB and Genius** are off by default. They receive the title and artist of a track only if you turn them on in the
  settings, or pick one of them for a track.
- **Sign-in** happens on Deezer's own page, or by pasting an `arl` cookie: the app never asks for your password. It keeps only
  that session cookie, in the Windows Credential Manager or the macOS keychain.
- **The update check** asks GitHub for the latest release, nothing more: when the app opens, then once a day at most while it stays
  open (it can be turned off in the settings), or when you ask for it.
- **Listen reports** are sent to Deezer like the official apps do: they feed your history and your stats.

---

## 🧱 Architecture

| Folder | Contents |
|---|---|
| `ui/` | The interface (HTML, CSS, JavaScript), the same on both systems |
| `src-tauri/` | The Tauri app: commands, windows, tray or menu bar icon |
| `crates/dz-api` | Deezer: session, catalog, search, library, lyrics, stats |
| `crates/dz-core` | Player, play queue, preloading, recovery from errors |
| `crates/dz-audio` | Decoding (Symphonia), resampling, equalizer, output (cpal) |
| `crates/dz-stream` | Audio streams, resumed after a cut |
| `crates/dz-decrypt` | Decryption |
| `crates/dz-os` | What depends on the system: saved session, system volume |
| `crates/dz-theme` | Custom themes |
| `vendor/` | `cpal` and `souvlaki`, with fixes for macOS that are not in their published versions |
| `scripts/`, `build.bat` | Build scripts |
| `.github/workflows/` | The automatic build on GitHub |

**One code base for both systems.** In Rust, what only concerns one of them is marked with `cfg(windows)` or
`cfg(target_os = "macos")` in `dz-os`, `dz-audio` and `src-tauri`, and the other never compiles it. In the interface,
`platform.js` adds a `mac` class to the page, which the styles and scripts check.

---

## 🎨 Custom theme

In the app's data folder (Settings → About → **Data folder**), `theme.toml` changes the colors and `theme.css`, next to it, is applied as is. Changes show without
restarting.

```toml
# theme.toml
layout = "normal"          # normal | mini | borderless

[vars]
accent = "#a238ff"
bg = "#111013"
# on = "#111"           # dark text on buttons, for a light accent
```

---

## 🛠 Building

Three ways to get the app from the code:

| | On GitHub | On a Windows PC | On a Mac |
|---|---|---|---|
| **You need** | A GitHub account | Windows 10 or 11, 64-bit | macOS 13 or later |
| **You get** | The Windows installer **and** the macOS `.dmg` | The Windows installer, or a quick test build | The macOS `.dmg`, or a quick test build |
| **Free space** | None | About 15 GB, tools included | About 10 GB, tools included |
| **Good for** | Trying the newest code, or getting the `.dmg` without a Mac | Changing the code | Changing the code |

A PC cannot build the Mac app, nor a Mac the Windows app: for both, use GitHub.

> ⚠️ **For everyday use, prefer the [latest release](https://github.com/Hippxrr/DeezerLite-Desktop/releases/latest).** A build from `main` contains work in progress: it can have
> bugs, or features that are not finished.

### On GitHub

Each push to `main` (except those marked `[skip ci]`) builds both apps with [`desktop.yml`](.github/workflows/desktop.yml), on
GitHub's own Windows and Mac machines. There is nothing to install.

**The latest build**

1. Sign in to GitHub: downloads are refused otherwise.
2. Open [Actions](https://github.com/Hippxrr/DeezerLite-Desktop/actions/workflows/desktop.yml) and pick the latest run with a
   green check.
3. At the bottom of its page, under **Artifacts**, download the file for your system:

| System | Artifact |
|---|---|
| Windows | `DeezerLite-x.x.x-setup.exe` |
| macOS, Intel and Apple silicon | `DeezerLite-x.x.x.dmg` |

4. GitHub delivers it as a ZIP: unzip it, then follow [Install](#-install).

Files are kept for 7 days. If they are gone, make your own build.

**Your own build**

1. Fork the repository, then open the **Actions** tab of your fork and enable workflows.
2. On the left, pick **Desktop (Windows et Mac)**, then **Run workflow** → **Run workflow**.
3. When the run is green, open it and download the files as above.

No secret or setting is needed. The first run is the longest: the next ones reuse what was already compiled.

### On Windows

#### 1. One-time setup

Open **PowerShell** and run these commands one at a time.

**Microsoft C++ Build Tools** (several GB, it takes a while):

```powershell
winget install -e --id Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

**Rust**:

```powershell
winget install -e --id Rustlang.Rustup
```

**Git**:

```powershell
winget install -e --id Git.Git
```

Close PowerShell and open it again, so that it finds the new tools. Without `winget`, see the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for the same tools as regular downloads.

#### 2. Get the code

```powershell
cd ~
git clone https://github.com/Hippxrr/DeezerLite-Desktop.git
```

Without Git: on the repository page, click **Code** → **Download ZIP**, and unzip it.

#### 3. Build

Open the `DeezerLite-Desktop` folder and double-click **`build.bat`**, then choose:

| Choice | What it makes | File | Time |
|---|---|---|---|
| **1 · Setup** | The installer, fully optimized | `dist\Deezer-Lite-Setup.exe` | About 5 minutes, plus a few more the first time to install `tauri-cli` |
| **2 · Dev** | A quick build to try a change, nothing to install | `dist\deezer-lite-dev.exe` | One or two minutes the first time, then much less |

From a terminal, `.\build.bat setup` and `.\build.bat dev` do the same without the menu.

- Quit Deezer Lite first (right-click on its tray icon → **Quitter**): otherwise **Dev** offers to close it, and **Setup** closes
  it without asking.
- The Dev build uses the same settings and session as the installed app, and only one of them can run at a time. It is slower than
  the installed app: that is normal, it is not optimized.

### On a Mac

#### 1. One-time setup

Open the **Terminal** and run these commands one at a time.

**Apple's command-line tools** (a window opens: click **Install** and wait until it is done). The full Xcode is not needed:

```bash
xcode-select --install
```

**Rust** (accept the default options):

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

Close the Terminal and open it again, then install **tauri-cli** (a few minutes):

```bash
cargo install tauri-cli --version "^2" --locked
```

#### 2. Get the code

```bash
cd ~
git clone https://github.com/Hippxrr/DeezerLite-Desktop.git
```

#### 3. Build

```bash
cd ~/DeezerLite-Desktop
bash scripts/build-dmg.sh
```

It ends with `✅ dist/DeezerLite-x.x.x.dmg`. To open that folder: `open dist`.

- This `.dmg` is made for the chip of your Mac. For one that works on both Intel and Apple silicon, like on GitHub, use
  `bash scripts/build-dmg.sh --universal` (about twice as long).
- macOS may ask to let the Terminal control the Finder: accept, it is used to lay out the window of the `.dmg`.
- For a quick test without a `.dmg`: `cargo run -p deezer-lite`.

### Updating

Run `git pull` in the folder (or download the ZIP again), then build again. Your settings and your session are kept.

### If something goes wrong

| Message | Fix |
|---|---|
| `"cargo" was not found` (Windows), `Rust introuvable` (Mac) | Install Rust, then close and reopen the terminal |
| `linker 'link.exe' not found` (Windows) | The C++ Build Tools are missing: run their command again |
| `Outils d'Apple introuvables` (Mac) | Run `xcode-select --install` |
| `tauri-cli introuvable` (Mac) | Run `cargo install tauri-cli --version "^2" --locked` |
| `error running bundle_dmg.sh` (Mac) | Allow the Terminal to control the Finder in **System Settings → Privacy & Security → Automation**, or run `CI=true bash scripts/build-dmg.sh` to skip the layout |
| `Access is denied` on `deezer-lite.exe` (Windows) | The app is still running: quit it from its tray icon |
| `No space left on device`, or not enough space on the disk | Delete the `target` folder: it is created again at the next build |
| Windows blocks the file with no **Run anyway** button | Smart App Control is on, and it refuses every unsigned app |

### Tests

```
cargo test --workspace
```

Some audio tests play real sounds on the default output, and one changes the system volume by 2% for a moment. They skip
themselves when there is no output.

### Versioning

The version is **3.2.1**, the same for Windows and macOS, written in one place only: `Cargo.toml`.

Pushing an annotated `vX.Y.Z` tag that matches it builds both apps, then publishes them together as a release with the tag's
message as its notes (`git tag -a vX.Y.Z --cleanup=verbatim -F notes.txt`). A regular push never publishes anything.

---

## 🤝 Contributing

- **Report a bug**: open an [issue](https://github.com/Hippxrr/DeezerLite-Desktop/issues) with your system (Windows or macOS) and
  its version, the app version, what you did and what happened.
- **Never post your `arl` cookie**, nor a screenshot that shows it: anyone who has it can use your account.
- **Reading the code**: names are in English, comments are in French and explain why things are done that way.

---

## 🙏 Credits

- [OpenDeezer](https://github.com/Cycl0o0/OpenDeezer) (AGPL-3.0): the `dz-decrypt` crate is based on this project.
- [cpal](https://github.com/RustAudio/cpal) (Apache-2.0) and [souvlaki](https://github.com/Sinono3/souvlaki) (MIT): copies with
  fixes for macOS, in `vendor/`.

---

## ⚠️ Disclaimer

Deezer Lite is an independent, personal project. It is not affiliated with, endorsed by or supported by Deezer SA.
"Deezer" and the Deezer logo are trademarks of Deezer SA. The app requires your own Deezer account and relies on Deezer's
internal, undocumented API, which can change at any time; using it remains subject to Deezer's terms of use. This software is
provided as is, without warranty of any kind.

---

## 📄 License

AGPL-3.0, see [LICENSE](LICENSE).
