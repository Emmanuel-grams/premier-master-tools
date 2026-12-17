<p align="center"><img src="branding/icon-128.png" width="96" height="96" alt=""></p>

# Premier Master Tools

A panel for Adobe Premiere Pro (2022 and later, Windows and macOS) that does the slow parts of editing for you. It cuts
silences, filler words, retakes and boring parts, and adds zooms, captions, chapters, B-roll, crossfades and audio
levels. It also places music, sound effects and graphics from your own libraries, syncs cameras by their sound, builds
event recaps and music videos on the beat, and reframes for Shorts. Use one tool at a time, or everything at once with
**Auto edit** and your own saved workflows.

Everything runs on your computer. There are no accounts and nothing to pay for.

Every tool shows what it will change before it changes anything. By default it works on a copy of your sequence, and
**Back to original** is always one click away.

## Install

### Windows

1. Download **PremierMasterTools-Setup-1.0.0.exe** from the [Releases](../../releases) page.
2. Run it and press **Install**. It installs for your Windows account only, so it doesn't ask for administrator rights.
   The setup isn't signed with a paid certificate, so Windows may show "Windows protected your PC": choose
   **More info**, then **Run anyway**.
3. Start Premiere Pro (or restart it if it was open) and choose **Window > Extensions > Premier Master Tools**.

When it finishes, setup checks for the optional helpers (Whisper, FFmpeg, Media Encoder) and gives you the command to
install any that are missing.

Setup copies the panel to `%APPDATA%\Adobe\CEP\extensions\com.eg.premiermastertools` and turns on `PlayerDebugMode` for
your account, because Premiere only loads panels that aren't signed by Adobe with it on. To update, run a newer setup
over the old one.

**To remove it:** Settings > Apps > Installed apps > Premier Master Tools > Uninstall. Your settings, presets and saved
transcripts are kept unless you tick the box to delete them.

**For studios:** install without any window, and remove the same way:

```powershell
.\PremierMasterTools-Setup-1.0.0.exe /S
```

```powershell
& "$env:LOCALAPPDATA\Programs\Premier Master Tools\Uninstall.exe" /uninstall /S
```

Add `/removedata` to the second command to delete settings too.

### macOS

Download **PremierMasterTools-1.0.0.zip** from the Releases page, unzip it, and in Terminal run:

```sh
sh install/install.sh
```

### From the source

For working on the panel itself, run `install\install.ps1 -Link` (Windows): Premiere then loads the panel straight from
this folder, and edits show after you close and reopen the panel. `install\uninstall.ps1` removes it.

To build the setup and the zip, run `python installer/build.py`. It needs nothing but Windows: it uses the C# compiler
that comes with .NET Framework. The files go to `dist/`.

## What you need for each tool

| For | You need | How |
|---|---|---|
| Silence remover, Speed up slow parts, Sync by sound, J and L cuts, Highlights, Beat sync, Podcast multicam, Music ducking, Loudness, Crossfades, Voice clean-up, Fit music to length, Auto zooms (rhythm), Jump-cut scale, Ken Burns, Reframe, Stacked vertical, Smooth keyframes, Event recap, Libraries, Paste image, Timeline clean-up, Markers, Organize, Batch export, Batch queue, Proxies, Learn my style | Nothing extra | Premiere renders the audio once; the panel reads it |
| Filler words, Retakes and stutters, Edit by text, Edit to script, Bleep swear words, Captions, Chapters, B-roll matching, Transcript | A transcript | **Whisper on this computer** (free, private): Python 3.9+ and `pip install faster-whisper`. Or **whisper.cpp**, or an **online** OpenAI-compatible speech-to-text service with its key, or import an SRT, VTT or JSON file. Choose in Settings > Engines. |
| B-roll selector, Music video, Scene detection with FFmpeg | FFmpeg | `winget install Gyan.FFmpeg` (Windows) or `brew install ffmpeg` (macOS). Premiere's own scene detection needs nothing. |
| Proxies | Adobe Media Encoder | Installed with Creative Cloud. Premiere's own proxy presets are used. |
| Music, sound effects, graphics and image libraries | Your own folders | Settings > Library. Subfolders become groups in the list. |

The panel finds Python and FFmpeg by itself. You can also point to them in Settings > Engines.

## Tools

- **Auto edit**: pick a style, tick the steps, press one button. It transcribes once, merges every cut into one edit on
  a copy, then runs the finishing steps on the result: speed-ups, zooms, J and L cuts, captions, chapters, bleeps,
  voice clean-up, ducking, loudness, music fitting, crossfades, smooth keyframes and reframing.
  - **Workflows**: save a set of steps with a name and a style, put them in any order, and run them again with one
    click, from Auto edit or from search ("Run workflow: …").
- **Cut**:
  - Silence remover: automatic or manual threshold, padding, minimum pause.
  - Speed up slow parts: plays quiet stretches 1.5 to 8 times faster instead of cutting them (gameplay).
  - Filler words: um, uh, "you know", plus your own words.
  - Retakes and stutters.
  - Edit by text: delete words in the transcript to cut them.
  - Edit to script: paste your script; the best (or last, or first) take of every line is kept.
  - Highlights: the loudest, busiest moments as clips, optionally reframed for Shorts.
  - J and L cuts: the sound leads or trails the picture at every cut, or only where the speaker changes.
  - Sync by sound: lines up cameras and recorders by matching their sound, clip by clip or the whole track.
  - Scene detection: Premiere or FFmpeg.
  - Beat sync: markers, cuts or a montage on the beat.
  - Podcast multicam: switches to whoever speaks, with wide shots on cross-talk.
  - Timeline clean-up: close gaps, delete disabled clips, remove empty tracks.
- **Audio**:
  - Music ducking under speech, with keyframes.
  - Loudness: −14 LUFS for YouTube up to −24 for broadcast, as a whole or per clip.
  - Sound effects on every cut, zoom or marker.
  - Crossfades at every cut (Constant Power), and optional cross dissolves on the picture.
  - Bleep swear words: a bleep, silence or markers, from a word list you can change.
  - Voice clean-up: noise reduction, de-essing, compression and a limiter, with Premiere's own effects.
  - Fit music to length: removes or repeats whole bars in the middle so the song ends with the video.
- **Text**:
  - Transcript: make, import, search and export it as SRT, VTT, TXT or JSON.
  - Captions: caption track, Motion Graphics template, or a file, with word count, line length, case and censoring.
  - Chapters: copy them for YouTube, or add them as markers.
- **Visual**:
  - Auto zooms on emphasis or rhythm, jump or smooth.
  - Jump-cut scale, Ken Burns on stills, Reframe to 9:16, 1:1, 4:5 or 16:9.
  - Stacked vertical: a facecam above the gameplay, two cameras, or two people from one shot, in a 9:16 frame.
  - Smooth keyframes: makes every keyframe ease in and out (or linear, or hold).
  - B-roll over the talking parts, matched to what is said.
  - Event recap: your clips cut to the beat of a song, with flashes, shakes and zoom pulses.
  - Music video: every performance take synced to the song by its sound, switching between takes on the beat.
- **Library**:
  - Paste image: a screenshot or copied picture goes straight to the playhead.
  - Music, sound effects, graphics templates (.mogrt) and images from your folders: filter, listen, and place at the
    playhead, the start, or every marker.
  - B-roll selector: rates clips for shake, blur and darkness and marks the best part of each with In and Out,
    subclips or labels. Event recap and B-roll use the best parts.
- **Project**:
  - Markers: list, filter, export as YouTube chapters, CSV or text.
  - Organize the project into bins and rename clips.
  - Batch export through Media Encoder, and frame grabs.
  - Batch queue: runs Auto edit or a workflow on many sequences, one after another.
  - Proxies: Media Encoder makes proxies with Premiere's presets and they attach themselves when done.
  - Learn my style: reads an edit you finished by hand (shot lengths, pauses kept, zooms, B-roll, split edits, fillers
    left in) and saves it as a style of your own.

**Styles** decide how hard each tool cuts and what Auto edit does: YouTube, Shorts and Reels, Cinematic, Gaming, Tutorial,
Podcast, Vlog, Documentary, Music video, Event recap, Corporate and Sports, plus any you make with Learn my style.
Change the style at the top of the panel at any time.

## Making it yours

- **Search** (Ctrl+K or `/`) finds tools, single tool settings, actions, settings, styles, presets and sequences.
- **Settings** (Ctrl+,):
  - Appearance: theme, accent colour, colour-blind safe colours, size, density, font, motion and focus.
  - Editing: work on a copy, cut method, which tracks.
  - Engines, Library folders, Shortcuts (every one can be changed).
  - Tools and presets: hide tools, save and share presets, export and import settings.
  - Data and privacy, About.
- **Favourites** (the star on any tool) and recently used tools appear on Home.

Default shortcuts:

| Action | Keys |
|---|---|
| Search | Ctrl+K |
| Settings | Ctrl+, |
| Auto edit | Ctrl+Shift+A |
| Press the main button of the page | Ctrl+Enter |
| Analyze again | F5 |
| Stop what is running | Ctrl+. |
| Back | Alt+Left |
| History | Ctrl+Shift+H |
| Read the timeline again | Ctrl+Shift+R |
| Light or dark | Ctrl+Shift+L |
| Tool groups | Alt+1 to Alt+7 |

The panel only takes these keys while it has focus, so Premiere's own shortcuts work everywhere else.

## Privacy

Audio, transcripts and settings stay on this computer, in `%APPDATA%\EG\PremierMasterTools` (or
`~/Library/Application Support/EG/PremierMasterTools`). The only thing that can leave it is the audio, sent to the
speech-to-text service you chose, and only if you picked an online one.

## Troubleshooting

- **The panel is not in Window > Extensions.** Run the installer again and restart Premiere. Check that
  `HKCU\Software\Adobe\CSXS.11` (Premiere 2022 to 2024) has `PlayerDebugMode` = `1`.
- **The panel is blank.** Open `http://localhost:8098` in Chrome while the panel is open to see its console.
- **Anything else.** Use Settings > About > Copy details, and Settings > Data and privacy > Log.

## What has only been tried in demo mode

Some new tools use Premiere scripting that behaves differently between Premiere versions and languages. They were
tested in demo mode only, so try them on a copy first and report what happens:
- Speed up slow parts (clip speed changes through Premiere's QE scripting).
- Crossfades and the flashes in Event recap (adding transitions through QE scripting).
- J and L cuts and Sync by sound (moving clip edges and clips).
- Stacked vertical (adding the Crop effect, frame size changes).
- Proxies (Media Encoder's finished-job events).

## Trying it without Premiere

```powershell
python tests/serve.py 8765
```

Then open http://localhost:8765. The panel runs in **demo mode** with a made-up sequence, so every tool and page can be
tried in a browser.

## Files

```
extension/            the panel: CSXS/manifest.xml, index.html, css/, js/, jsx/host.jsx, helpers/, fonts/, img/
  js/core/            settings, messages, the Premiere bridge, demo data
  js/engine/          audio analysis (in a worker), transcripts, Whisper, FFmpeg, media files, cutting, FCP XML
  js/tools/           one file per tool group; registry.js and styles.js
  js/ui/              the shell, search, settings, tool pages, timeline and transcript views
  jsx/host.jsx        the Premiere side (ExtendScript, ES3)
install/              install.ps1, uninstall.ps1, install.sh (installing from the source)
installer/            the Windows setup: src/ (C#), build.py, app.manifest, fonts/
tests/serve.py        serves the panel for demo mode
tools/make_icons.py   draws the icon (the Tessel M) for the panel and for branding/
branding/             icon.svg and PNGs from 16 to 1024 px for GitHub and elsewhere; icon-options/ has the other designs
vault/claude-ai/      the Claude AI tools, taken out of the panel and kept here; its README says how to put them back
```

Not included: stock footage search (Pexels). It was left out on purpose.
