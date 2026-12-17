<p align="center"><img src="docs/logo.png" width="112" alt="Deezer Lite logo"></p>

# 🎧 Deezer Lite · Desktop

![Version](https://img.shields.io/badge/version-3.1.0-a238ff)
![Windows](https://img.shields.io/badge/Windows-WebView2-0078D4)
![macOS](https://img.shields.io/badge/macOS-13%2B-black?logo=apple)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8D8?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/engine-Rust-B7410E?logo=rust&logoColor=white)
![License](https://img.shields.io/badge/license-AGPL--3.0-blue)

A lightweight Deezer client for **Windows and macOS**: networking, audio and the play queue run in **Rust**, and the
interface is a thin layer of plain HTML, CSS and JavaScript, without any framework.

> 💬 **Bugs and ideas**: open an [issue](https://github.com/Hippxrr/DeezerLite-Desktop/issues) (see [Contributing](#-contributing)).
> Discord: `@chippooo.`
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
| **Get it** | No release yet: take the [latest build](#on-github), or [build it yourself](#-building) |
| **Install** | Windows installer or macOS `.dmg`. Neither is signed: see [Install](#-install) for the first launch |
| **Language** | French only for now |
| **Version** | 3.1.0, the same on both systems |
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

1. Run `DeezerLite-x.x.x-setup.exe`.
2. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**.

It installs for your user only, without administrator rights. A newer installer updates the app and keeps your settings and your
session.

### macOS

1. Open `DeezerLite-x.x.x.dmg` and drag **Deezer Lite** to **Applications**.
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
- **Output device** of your choice, and a volume slider for the app alone or linked to the system volume.
- **Weak networks**: after a cut, the stream resumes where it stopped instead of restarting the track.
- **Resume on launch**: the last session comes back (can be turned off).

### Browsing and library

- **Home**: Flow, liked tracks, playlists, then Deezer's recommendations by category, each one can be hidden or reordered.
- **Search** with history. A pasted Deezer link, short links included, opens what it points to.
- **Library**: playlists, albums, artists, your own MP3s, podcasts (when turned on) and stats.
- **Playlists**: create, rename or delete yours, add or remove tracks, change their cover on Deezer. Playlists of more than
  2,000 tracks load in full.
- **Your own MP3s**: upload them to your Deezer account, trim them, edit their title, artist, album and cover.
- **Official stats**: Deezer's monthly recap, My Deezer Year and your latest listens.
- **Podcasts** (off by default): episodes resume where you stopped, with -15 s / +30 s buttons.

### Player

- **Full-screen player** with synced lyrics, a background taken from the cover, and buttons you can show, hide and align.
- **Queue** to rearrange by drag and drop, with the tracks already played.
- **Ten themes**, plus a [theme file](#-custom-theme) of your own.

### On your computer

- **Media keys and system media controls**.
- **Tray icon** on Windows, **menu bar icon** on macOS, with a small player.
- **Keeps playing with the window closed**: the interface is removed from memory after 5 minutes, the music goes on.
- **Keyboard**: space to play or pause, left and right arrows to move by 10 s, up and down for the volume, Esc to go back.
- **macOS only**: playback and volume in the menu bar, with their shortcuts, and ⌃⌘F for full screen (F11 on Windows).
- **Windows only**: a warning when Bluetooth headphones fall back to phone quality, and which app caused it when Windows knows.

---

## 🔐 Privacy

- **No tracking, no analytics, no ads.** The app talks to Deezer's servers, to the host of a podcast when an episode plays,
  and to genius.com for lyrics.
- **Genius** receives the title and artist of a track only when Deezer has no lyrics for it. It is on by default and can be
  turned off in the settings.
- **Sign-in** happens on Deezer's own page, or by pasting an `arl` cookie: the app never asks for your password. It keeps only
  that session cookie, in the Windows Credential Manager or the macOS keychain.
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

In the app's data folder, `theme.toml` changes the colors and `theme.css`, next to it, is applied as is. Changes show without
restarting.

```toml
# theme.toml
layout = "normal"          # normal | mini | borderless

[vars]
accent = "#a238ff"
bg = "#0b0b0f"
```

---

## 🛠 Building

| | On GitHub | On Windows | On a Mac |
|---|---|---|---|
| **You need** | A GitHub account | Rust and the Microsoft C++ build tools | Rust and Apple's command-line tools |
| **You get** | The installer and the `.dmg` | The installer, or a quick test build | The `.dmg`, or a quick test build |

Neither system can build the app of the other: without a Mac, the `.dmg` comes from GitHub.

### On GitHub

Each push to `main` (except those marked `[skip ci]`) builds both apps with [`desktop.yml`](.github/workflows/desktop.yml).

**The latest build**: open [Actions](https://github.com/Hippxrr/DeezerLite-Desktop/actions/workflows/desktop.yml), pick the latest
run with a green check, and download the Windows or Mac file under **Artifacts**. GitHub asks you to be signed in, keeps the
files for 7 days and delivers them as a ZIP: unzip it first. These builds contain work in progress and can have bugs.

**Your own build**:

1. Fork the repository, then open the **Actions** tab of your fork and enable workflows.
2. Pick **Desktop (Windows et Mac)**, then **Run workflow**.
3. When the run is green, open it and download the files under **Artifacts**.

No secret or setting is needed.

### On Windows

1. Install the [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development
   with C++**, then [Rust](https://rustup.rs).
2. Get the code: `git clone https://github.com/Hippxrr/DeezerLite-Desktop.git`, or **Code** → **Download ZIP**.
3. Double-click `build.bat` and choose:
   - **Dev**: quick build to try a change, in `dist\deezer-lite-dev.exe`. It uses the same settings and session as the
     installed app.
   - **Setup**: the installer, in `dist\Deezer-Lite-Setup.exe`. The first time, it also installs `tauri-cli`.

### On a Mac

1. Install Apple's tools with `xcode-select --install`, [Rust](https://rustup.rs), then `tauri-cli`:

```bash
cargo install tauri-cli --version "^2" --locked
```

2. Get the code and build the `.dmg`, in `dist/`:

```bash
git clone https://github.com/Hippxrr/DeezerLite-Desktop.git
cd DeezerLite-Desktop
bash scripts/build-dmg.sh
```

It is made for the chip of your Mac; add `--universal` for one that works on both Intel and Apple silicon, like on GitHub. For a
quick test without a `.dmg`: `cargo run -p deezer-lite`.

### Tests

```
cargo test --workspace
```

Some audio tests play real sounds on the default output, and one changes the system volume by 2% for a moment. They skip
themselves when there is no output.

### Versioning

The version is **3.1.0**, the same for Windows and macOS, written in one place only: `Cargo.toml`.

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
