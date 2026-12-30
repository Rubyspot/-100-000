"""Gives every script of the page a version in index.html, so a browser that kept an
old copy (GitHub Pages lets it for 10 minutes) loads a changed one at once.
Run it from the repository's root before each commit that changes a script:

    python tools/stamp.py
"""
import glob, hashlib, re

def version(path):
    data = open(path, 'rb').read().replace(b'\r\n', b'\n')
    return hashlib.sha256(data).hexdigest()[:8]

# Everything main.js imports, directly or not. (The worklet is loaded by address.)
files = [f.replace('\\', '/') for p in ('*.js', 'house/*.js', 'jane/*.js', 'jetski/*.js', 'opening/*.js') for f in sorted(glob.glob(p))]
files = [f for f in files if f not in ('main.js', 'jetski/main.js', 'jetski/engine-worklet.js')]

page = open('index.html', encoding='utf-8', newline='').read().replace('\r\n', '\n')
page = re.sub(r'    "\./[^"]+\.js": "[^"]+\?v=[^"]*",\n', '', page)
head = '{ "imports": {\n'
assert page.count(head) == 1
page = page.replace(head, head + ''.join(f'    "./{f}": "./{f}?v={version(f)}",\n' for f in files))
page, n = re.subn(r'src="\./main\.js(\?v=\w+)?"', f'src="./main.js?v={version("main.js")}"', page)
assert n == 1
open('index.html', 'w', encoding='utf-8', newline='\n').write(page)
print(len(files) + 1, 'scripts stamped')
