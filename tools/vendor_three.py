"""Download three 0.160.0 (build + the examples/jsm files the game imports, with their relative imports)
into game/vendor/three/ so the game runs without internet (adb reverse only).

Usage: python tools/vendor_three.py
Needs the real Windows curl (Git-for-Windows curl fails on big files here).
"""
import re
import subprocess
import sys
from pathlib import Path

VER = '0.160.0'
BASE = f'https://unpkg.com/three@{VER}/'
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'game' / 'vendor' / 'three'
CURL = r'C:\Windows\System32\curl.exe'
# bare entry points the game imports (importmap "three/addons/" -> examples/jsm/)
ENTRY = [
    'build/three.module.js',
    'examples/jsm/environments/RoomEnvironment.js',
    'examples/jsm/geometries/RoundedBoxGeometry.js',
    'examples/jsm/utils/BufferGeometryUtils.js',
]
IMPORT_RE = re.compile(r"""(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]""")


def fetch(rel):
    dst = OUT / rel
    if dst.exists() and dst.stat().st_size > 0:
        return dst
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(dst.suffix + '.part')
    r = subprocess.run([CURL, '-sSL', '--fail', '--ssl-no-revoke', '--retry', '3', '-o', str(tmp), BASE + rel])
    if r.returncode != 0:
        tmp.unlink(missing_ok=True)
        sys.exit(f'download failed: {rel}')
    tmp.replace(dst)  # atomic: a half file never looks done
    return dst


def main():
    todo, done = list(ENTRY), set()
    while todo:
        rel = todo.pop()
        if rel in done:
            continue
        done.add(rel)
        text = fetch(rel).read_text(encoding='utf-8')
        for m in IMPORT_RE.finditer(text):
            spec = m.group(1) or m.group(2)
            if spec.startswith('.'):
                nxt = (Path(rel).parent / spec).as_posix()
                parts = []
                for p in nxt.split('/'):
                    if p == '..':
                        parts.pop()
                    elif p != '.':
                        parts.append(p)
                todo.append('/'.join(parts))
            elif spec != 'three':
                print('note: bare import', spec, 'in', rel)
    print(f'{len(done)} files in {OUT}')
    for rel in sorted(done):
        print(' ', rel, (OUT / rel).stat().st_size)


if __name__ == '__main__':
    main()
