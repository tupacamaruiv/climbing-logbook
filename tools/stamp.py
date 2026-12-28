"""Stamps the app's CSS and JS links in index.html so browsers never use an old copy.

GitHub Pages lets browsers keep files for 10 minutes. Each link gets '?v=' plus
a short hash of the file, so a changed file has a new address and is fetched
again. Modules import each other by plain path; the import map in index.html
sends each path to its stamped address, so the modules themselves don't change.

It also writes the modulepreload links under the import map: one for each of
our modules and each supabase-js file, so the browser downloads them all at
once instead of finding them one import at a time.

Run after changing anything in css/ or js/, before committing:
    python tools/stamp.py            update index.html
    python tools/stamp.py --check    change nothing; fail if a stamp is out of date
"""
import hashlib
import json
import pathlib
import re
import sys

APP = pathlib.Path(__file__).resolve().parent.parent
INDEX = APP / 'index.html'
ENTRY = 'js/app.js'   # loaded by the <script> tag, not imported


def stamped(path):
    # Ignore line endings: Windows checkouts may have CRLF, the server has LF.
    data = (APP / path).read_bytes().replace(b'\r\n', b'\n')
    return f'{path}?v={hashlib.sha256(data).hexdigest()[:8]}'


def stamp(html):
    html = re.sub(r'(?<=<link rel="stylesheet" href=")(css/[^"?]+)[^"]*',
                  lambda m: stamped(m[1]), html)
    html = re.sub(r'(?<=<script type="module" src=")(js/[^"?]+)[^"]*',
                  lambda m: stamped(m[1]), html)

    def fill_map_and_links(m):
        data = json.loads(m[2])
        imports = {k: v for k, v in data['imports'].items() if not k.startswith('./js/')}
        for f in sorted((APP / 'js').rglob('*.js')):
            path = f.relative_to(APP).as_posix()
            if path != ENTRY:
                imports['./' + path] = './' + stamped(path)
        data['imports'] = imports
        text = json.dumps(data, indent=4).replace('\n', '\n    ')
        links = [f'<link rel="modulepreload" href="{url[2:]}">'
                 for url in imports.values() if url.startswith('./js/')]
        links += [f'<link rel="modulepreload" href="{url}" integrity="{digest}" crossorigin>'
                  for url, digest in data['integrity'].items()]
        return f'{m[1]}\n    {text}\n    {m[3]}' + ''.join('\n    ' + link for link in links)

    # The links must follow the map: some browsers ignore a map once a module has started loading.
    html, n = re.subn(r'(<script type="importmap">)(.*?)(</script>)(?:\s*<link rel="modulepreload"[^>]*>)*',
                      fill_map_and_links, html, flags=re.S)
    assert n == 1, 'index.html should have exactly one import map'
    return html


def main():
    raw = INDEX.read_bytes().decode('utf-8')
    old = raw.replace('\r\n', '\n')
    new = stamp(old)
    if new == old:
        print('Stamps are up to date.')
    elif '--check' in sys.argv:
        sys.exit('index.html has out-of-date stamps. Run: python tools/stamp.py')
    else:
        INDEX.write_bytes((new.replace('\n', '\r\n') if '\r\n' in raw else new).encode('utf-8'))
        print('Updated the stamps in index.html.')


if __name__ == '__main__':
    main()
