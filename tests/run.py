"""Runs the tests in a headless browser. Needs only Python and Edge or Chrome.

    python tests/run.py              every tests/*.test.js
    python tests/run.py sessions     only sessions.test.js
    python tests/run.py -v           list the passing checks too

Each test gets its own page: a copy of index.html where supabase-js is replaced
by fake-supabase.js (in memory) filled from seed.js (made-up data). Nothing
reaches the real database. logic.test.js gets a page without the app.

If the browser isn't found, set BROWSER to its path.
"""
import functools
import html
import http.server
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading

TESTS = pathlib.Path(__file__).resolve().parent
APP = TESTS.parent
WITHOUT_APP = {'logic'}
BROWSERS = [
    'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge',
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]


def find_browser():
    for name in filter(None, [os.environ.get('BROWSER'), *BROWSERS]):
        found = shutil.which(name)
        if found:
            return found
    sys.exit('No browser found. Set BROWSER to the path of Edge or Chrome.')


def app_page(test):
    """index.html with the fake database, nothing from other sites, and the test script (if test isn't None)."""
    page = (APP / 'index.html').read_text(encoding='utf-8')
    page = re.sub(r'<link [^>]*https://[^>]*>', '', page)
    found = re.search(r'<script type="importmap">(.*?)</script>', page, re.S)
    imports = json.loads(found[1])['imports']
    imports['@supabase/supabase-js'] = './tests/fake-supabase.js'
    page = page.replace(found[0], '<script type="importmap">' + json.dumps({'imports': imports}) + '</script>\n'
                                  '<script type="module" src="tests/seed.js"></script>')
    if test is None:
        return page
    return page.replace('</body>', f'<script type="module" src="tests/{test}.test.js"></script>\n</body>')


def bare_page(test):
    return ('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>'
            f'<script type="module" src="tests/{test}.test.js"></script></body></html>')


def build(site, tests):
    for folder in ['css', 'js', 'tests']:
        shutil.copytree(APP / folder, site / folder, ignore=shutil.ignore_patterns('__pycache__'))
    shutil.copy(APP / 'index.html', site)   # for tests that read the page as published
    (site / 'app.html').write_text(app_page(None), encoding='utf-8')   # for tests that open the app in a frame
    for test in tests:
        page = bare_page(test) if test in WITHOUT_APP else app_page(test)
        (site / f'{test}.html').write_text(page, encoding='utf-8')


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

    def log_message(self, *args):
        pass


def run_test(browser, url, profile):
    done = subprocess.run(
        [browser, '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
         f'--user-data-dir={profile}', '--virtual-time-budget=120000', '--dump-dom', url],
        capture_output=True, timeout=180)
    dom = done.stdout.decode('utf-8', 'replace')
    found = re.search(r'<pre id="results">(.*?)</pre>', dom, re.S)
    return html.unescape(found[1]).splitlines() if found else ['FAIL the page wrote no results']


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    args = sys.argv[1:]
    verbose = '-v' in args
    names = [a for a in args if a != '-v']
    every = sorted(p.name.removesuffix('.test.js') for p in TESTS.glob('*.test.js'))
    unknown = set(names) - set(every)
    if unknown:
        sys.exit(f'No such test: {", ".join(sorted(unknown))}. There are: {", ".join(every)}')
    tests = names or every
    browser = find_browser()
    ok = True
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        site = pathlib.Path(tmp) / 'site'
        site.mkdir()
        build(site, tests)
        server = http.server.ThreadingHTTPServer(
            ('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(site)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for test in tests:
            lines = run_test(browser, f'http://127.0.0.1:{server.server_port}/{test}.html',
                             pathlib.Path(tmp) / f'profile-{test}')
            finished = lines[-1].startswith('DONE')
            passed = finished and not any(l.startswith('FAIL') for l in lines)
            ok = ok and passed
            print(f'{test}: {lines[-1] if finished else "FAIL stopped before the end"}')
            for line in lines[:-1] if finished else lines:
                if verbose or not line.startswith('PASS'):
                    print('  ' + line)
        server.shutdown()
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
