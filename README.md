<p align="center"><img src="docs/logo.png" width="112" alt="Deezer Lite logo"></p>

# 🎧 Deezer Lite · Desktop

![Windows](https://img.shields.io/badge/Windows-WebView2-0078D4)
![macOS](https://img.shields.io/badge/macOS-13%2B-black?logo=apple)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8D8?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/engine-Rust-B7410E?logo=rust&logoColor=white)
![License](https://img.shields.io/badge/license-AGPL--3.0-blue)

A lightweight Deezer client for **Windows and macOS**: networking, audio and the play queue run in **Rust**, and the
interface is a thin layer of plain HTML, CSS and JavaScript, without any framework.

> 🚧 **The code is not here yet.** The Windows and macOS apps exist as two separate projects, being merged into this
> repository. This page describes what they do today. There is nothing to download or build for now.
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
| **Language** | French only for now |
| **Built with** | Rust, Tauri 2, HTML, CSS and JavaScript |

---

## Contents

1. [Features](#-features)
2. [Privacy](#-privacy)
3. [Architecture](#-architecture)
4. [Custom theme](#-custom-theme)
5. [Roadmap](#-roadmap)
6. [Contributing](#-contributing)
7. [Credits](#-credits)
8. [Disclaimer](#%EF%B8%8F-disclaimer)
9. [License](#-license)

---

## ✨ Features

### Playback

- **Selectable quality**: FLAC, MP3 320 kbps or MP3 128 kbps, depending on the subscription.
- **Gapless playback**, plus an adjustable **crossfade** from 0 to 10 s.
- **5-band equalizer** (60 Hz, 230 Hz, 910 Hz, 3.6 kHz, 14 kHz) with 13 presets and a custom mode.
- **Even volume across tracks** (optional) and an adjustable gain.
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
| `ui/` | The interface (HTML, CSS, JavaScript) |
| `src-tauri/` | The Tauri app: commands, windows, tray or menu bar icon |
| `crates/dz-api` | Deezer: session, catalog, search, library, lyrics, stats |
| `crates/dz-core` | Player, play queue, preloading, recovery from errors |
| `crates/dz-audio` | Decoding (Symphonia), resampling, equalizer, output (cpal) |
| `crates/dz-stream` | Audio streams, resumed after a cut |
| `crates/dz-decrypt` | Decryption |
| `crates/dz-os` | What depends on the system: saved session, system volume |
| `crates/dz-theme` | Custom themes |

Everything that differs between Windows and macOS is meant to stay in `dz-os`, `dz-audio` and `src-tauri`; the rest is shared.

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

## 🗺 Roadmap

- [ ] Merge the Windows and macOS code
- [ ] Build both apps automatically on GitHub
- [ ] First release, with a Windows installer and a macOS `.dmg`

---

## 🤝 Contributing

- **Report a bug**: open an [issue](https://github.com/Hippxrr/DeezerLite-Desktop/issues) with your system (Windows or macOS) and
  its version, the app version, what you did and what happened.
- **Never post your `arl` cookie**, nor a screenshot that shows it: anyone who has it can use your account.
- **Reading the code**: names are in English, comments are in French and explain why things are done that way.

---

## 🙏 Credits

- [OpenDeezer](https://github.com/Cycl0o0/OpenDeezer) (AGPL-3.0): the `dz-decrypt` crate is based on this project.

---

## ⚠️ Disclaimer

Deezer Lite is an independent, personal project. It is not affiliated with, endorsed by or supported by Deezer SA.
"Deezer" and the Deezer logo are trademarks of Deezer SA. The app requires your own Deezer account and relies on Deezer's
internal, undocumented API, which can change at any time; using it remains subject to Deezer's terms of use. This software is
provided as is, without warranty of any kind.

---

## 📄 License

AGPL-3.0, see [LICENSE](LICENSE).
