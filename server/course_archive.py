"""Stream only course-owned documents and portable study records."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import unicodedata
import zipfile

LIMIT = 32 * 1024 ** 3
COUNT = 100000
RECORDS = {'state.json', 'timeline.json', 'reading-progress.json'}
FOLDERS = {'pdf-annotations', 'pdf-bookmarks', 'pdf-outlines', 'chat-attachments', 'answers'}


def check(condition):
    if not condition:
        raise ValueError('备份校验失败，文件不完整或格式不受支持。')


def allowed(name):
    parts = name.split('/')
    if len(parts) > 64 or any(not x or x in {'.', '..'} or '\\' in x or ':' in x or
                              any(ord(c) < 32 for c in x) for x in parts):
        return False
    if parts[0] == '.study-studio':
        if len(parts) < 2 or not ((len(parts) == 2 and parts[1] in RECORDS) or
                                  (len(parts) > 2 and parts[1] in FOLDERS)):
            return False
        parts = parts[1:]
    return not any(x.startswith('.') or x.lower() in {'auth.json', 'credentials.json', 'id_rsa', 'id_ed25519', 'node_modules'} or
                   x.lower().endswith(('.tmp', '.key', '.pem', '.p12', '.pfx', '.studycourse')) for x in parts)


def copy_checked(src, out, remaining):
    h = hashlib.sha256()
    total = 0
    while True:
        chunk = src.read(1024 * 1024)
        if not chunk:
            return [total, h.hexdigest()]
        total += len(chunk)
        check(total <= remaining)
        h.update(chunk)
        out.write(chunk)


def pack(archive, catalog):
    manifest = {'version': 1, 'courses': [], 'files': {}}
    remaining = LIMIT
    with zipfile.ZipFile(archive, 'x', zipfile.ZIP_DEFLATED, compresslevel=4) as z:
        for i, row in enumerate(catalog):
            base = row.pop('base')
            check(not os.path.islink(base))
            manifest['courses'].append(row)
            stamps = []
            for folder, dirs, names, fd in os.fwalk(base, follow_symlinks=False, onerror=fail):
                rel = os.path.relpath(folder, base)
                dirs[:] = [d for d in dirs if (not d.startswith('.') or rel == '.' and d == '.study-studio')
                           and (rel != '.study-studio' or d in FOLDERS)]
                for name in sorted(names):
                    part = name if rel == '.' else rel + '/' + name
                    if not allowed(part):
                        continue
                    st = os.stat(name, dir_fd=fd, follow_symlinks=False)
                    if not stat.S_ISREG(st.st_mode):
                        continue
                    check(len(manifest['files']) < COUNT and st.st_size <= remaining)
                    entry = str(i) + '/' + part
                    with os.fdopen(os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=fd), 'rb') as src:
                        check(os.path.samestat(st, os.fstat(src.fileno())))
                        with z.open(entry, 'w', force_zip64=True) as dest:
                            info = copy_checked(src, dest, remaining)
                    manifest['files'][entry] = info
                    remaining -= info[0]
                    stamps.append((os.path.join(folder, name), st))
            check(str(i) + '/.study-studio/state.json' in manifest['files'])
            for filename, st in stamps:
                curr = os.lstat(filename)
                if not os.path.samestat(curr, st) or curr.st_mtime_ns != st.st_mtime_ns or curr.st_size != st.st_size:
                    raise ValueError('备份时课程文件发生变化，请重试。')
        z.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False))


def fail(error):
    raise error


def unpack(archive, dest):
    with zipfile.ZipFile(archive, 'r') as z:
        check(len(z.infolist()) <= COUNT + 1 and z.getinfo('manifest.json').file_size <= 32 * 1024 ** 2)
        manifest = json.loads(z.read('manifest.json'))
        check(manifest['version'] == 1)
        files, courses = manifest['files'], manifest['courses']
        check(isinstance(courses, list) and 0 < len(courses) <= 1000 and isinstance(files, dict))
        check(len(z.infolist()) == len(files) + 1 and set(z.namelist()) == set(files) | {'manifest.json'})
        seen, remaining = set(), LIMIT
        sizes = [0] * len(courses)
        for entry, expected in files.items():
            index, part = entry.split('/', 1)
            check(index.isdigit() and 0 <= int(index) < len(courses) and str(int(index)) == index and allowed(part))
            key = unicodedata.normalize('NFC', entry).casefold()
            meta = z.getinfo(entry)
            check(key not in seen and stat.S_IFMT(meta.external_attr >> 16) in (0, stat.S_IFREG))
            check(0 <= meta.file_size == expected[0] <= remaining and meta.compress_type in (0, 8))
            seen.add(key)
            target = dest / entry
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(meta) as src, target.open('xb') as out:
                check(copy_checked(src, out, remaining) == expected)
            remaining -= meta.file_size
            sizes[int(index)] += meta.file_size
        result = []
        for i, row in enumerate(courses):
            check(re.fullmatch('[a-z0-9-]{1,100}', row['id']) and isinstance(row['name'], str))
            state = dest / str(i) / '.study-studio/state.json'
            check(state.stat().st_size < 512 * 1024 ** 2)
            data = json.loads(state.read_bytes())
            check(data['courseId'] == row['id'] and data['version'] == 1)
            for k in ('items', 'attempts', 'sets', 'attachments'):
                check(isinstance(data[k], list))
            timeline = state.with_name('timeline.json')
            history = json.loads(timeline.read_bytes()) if timeline.exists() else {'version': 1, 'turns': []}
            check(history['version'] == 1 and isinstance(history['turns'], list))
            for turn in history['turns']:
                check(isinstance(turn['messages'], list))
                for m in turn['messages']:
                    check(m['role'] in ('assistant', 'user') and isinstance(m['id'], str) and isinstance(m['text'], str))
            result.append(dict(id=row['id'], name=row['name'], mode=row.get('mode'), size=sizes[i],
                               attempts=len(data['attempts']), attemptSequence=row.get('attemptSequence'), turns=len(history['turns']), archived=bool(row.get('archived'))))
        print(json.dumps(result))


if __name__ == '__main__':
    try:
        if sys.argv[1] == 'pack':
            pack(sys.argv[2], json.loads(Path(sys.argv[3]).read_bytes()))
        else:
            unpack(sys.argv[2], Path(sys.argv[3]))
    except Exception as exc:
        print(str(exc) if type(exc) is ValueError else '无法处理课程备份，请检查文件格式、空间和读取权限。', file=sys.stderr)
        sys.exit(1)
