#!/bin/sh
# Premier Master Tools - install for Adobe Premiere Pro on macOS.
#   sh install/install.sh          copy the panel
#   sh install/install.sh --link   link to this project instead (for development)
set -e
ID=com.eg.premiermastertools
HERE=$(cd "$(dirname "$0")" && pwd)
SRC=$(cd "$HERE/../extension" && pwd)
ROOT="$HOME/Library/Application Support/Adobe/CEP/extensions"
DEST="$ROOT/$ID"

[ -f "$SRC/CSXS/manifest.xml" ] || { echo "Panel files not found in $SRC"; exit 1; }

for v in 9 10 11 12 13; do defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1; done
echo "Unsigned panels allowed (PlayerDebugMode = 1 for CEP 9 to 13)."

mkdir -p "$ROOT"
if [ -L "$DEST" ]; then rm "$DEST"; elif [ -d "$DEST" ]; then rm -rf "$DEST"; fi

if [ "$1" = "--link" ]; then
  ln -s "$SRC" "$DEST"; echo "Linked $DEST -> $SRC"
else
  mkdir -p "$DEST"
  (cd "$SRC" && tar cf - --exclude .claude .) | (cd "$DEST" && tar xf -)
  echo "Copied the panel to $DEST"
fi

command -v ffmpeg >/dev/null 2>&1 && echo "FFmpeg: ready" || echo "FFmpeg: not found (only for scene detection with FFmpeg): brew install ffmpeg"
if command -v python3 >/dev/null 2>&1; then
  python3 -c "import faster_whisper" 2>/dev/null && echo "Whisper: ready" || echo "Whisper: not installed. For transcripts on this computer: pip3 install faster-whisper"
else
  echo "Python 3: not found. Transcripts on this computer need Python 3.9+ and faster-whisper."
fi
echo "Restart Premiere Pro, then open Window > Extensions > Premier Master Tools."
