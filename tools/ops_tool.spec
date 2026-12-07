# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec：把 ops_tool + ops_core 一起打进单文件 exe。

不用命令行参数，是因为 PyInstaller 对「同目录被 sys.path 动态插入的本地模块」
有时不会自动收集，导致 exe 启动时报 ModuleNotFoundError: ops_core。
这里用 Analysis 的 hiddenimports + pathex 双保险。
"""

import os

block_cipher = None

a = Analysis(
    ['ops_tool.py'],
    pathex=[os.path.abspath('.')],
    binaries=[],
    datas=[],
    hiddenimports=['ops_core', 'sqlite3'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['numpy', 'pandas', 'matplotlib', 'PIL', 'scipy'],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

# 把 ops_core 的源码作为纯 Python 模块显式加入
import PyInstaller.utils.hooks as hooks

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name='ComputerAsset运维工具',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
