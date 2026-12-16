# -*- mode: python ; coding: utf-8 -*-
# PyInstaller spec for the engine sidecar: onedir, console mode.
# Built by desktop/scripts/build-sidecar.sh into desktop/src-tauri/resources/claude-switch/.
# Onedir (not onefile) so the engine starts fast without re-extracting to %TEMP% on every tick.
# Console mode (console=True) on purpose: without a console sys.stdin.isatty() raises before the
# engine prints anything.

import os
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

ROOT = os.path.abspath(os.path.join(SPECPATH, "..", ".."))
ENTRY = os.path.join(ROOT, "engine", "claude-switch")

hiddenimports = collect_submodules("cryptography")
hiddenimports += ["ctypes", "sqlite3", "ssl"]
datas = collect_data_files("cryptography")

a = Analysis(
    [ENTRY],
    pathex=[os.path.dirname(ENTRY)],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "pytest", "_pytest"],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="claude-switch",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="claude-switch",
)
