#!/usr/bin/env bash
# Builds the engine sidecar (PyInstaller onedir) into src-tauri/resources/claude-switch/.
# Works on macOS, Linux and Git-Bash/MSYS on Windows.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DESKTOP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$DESKTOP_DIR"

VENV=".venv-sidecar"
if [ -x "$VENV/bin/python" ]; then
  PY="$VENV/bin/python"
elif [ -x "$VENV/Scripts/python.exe" ]; then
  PY="$VENV/Scripts/python.exe"
else
  # macOS: Apple's own Python (/usr/bin/python3). A Homebrew Python links libintl and other
  # Homebrew libraries that PyInstaller does not bundle, so the sidecar fails inside the .app.
  BASE_PYTHON="${SIDECAR_PYTHON:-}"
  if [ -z "$BASE_PYTHON" ] && [ "$(uname -s)" = "Darwin" ] && [ -x /usr/bin/python3 ]; then
    BASE_PYTHON=/usr/bin/python3
  fi
  if [ -n "$BASE_PYTHON" ]; then
    "$BASE_PYTHON" -m venv "$VENV"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -m venv "$VENV"
  else
    python -m venv "$VENV"
  fi
  if [ -x "$VENV/bin/python" ]; then
    PY="$VENV/bin/python"
  else
    PY="$VENV/Scripts/python.exe"
  fi
fi

if [ -f "../engine/requirements.txt" ]; then
  "$PY" -m pip install -r ../engine/requirements.txt pyinstaller
else
  echo "warning: ../engine/requirements.txt not found; installing cryptography directly" >&2
  "$PY" -m pip install cryptography pyinstaller
fi

rm -rf src-tauri/resources/claude-switch
"$PY" -m PyInstaller --noconfirm --clean \
  --distpath src-tauri/resources \
  --workpath build/pyinstaller \
  pyinstaller/claude-switch.spec

if [ -f "src-tauri/resources/claude-switch/claude-switch.exe" ]; then
  APP="src-tauri/resources/claude-switch/claude-switch.exe"
else
  APP="src-tauri/resources/claude-switch/claude-switch"
fi
if [ ! -f "$APP" ]; then
  echo "error: sidecar was not produced at $APP" >&2
  exit 1
fi
SIZE_KB="$(du -sk src-tauri/resources/claude-switch | cut -f1)"
echo "Sidecar: $APP ($((SIZE_KB / 1024)) MB in src-tauri/resources/claude-switch)"
