#!/usr/bin/env python3
"""Rewrite the "## Ready calculators" section of public/llms.txt from src/app/registry.ts.

Run after adding a calculator: python3 scripts/gen-llms.py  (tests/llms.test.ts checks it is current).
"""
import re, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
reg = (root / 'src/app/registry.ts').read_text()
ready = re.findall(r"^  '([\w-]+/[\w-]+)': \{\n(?:    \w+: [^\n]*\n)*?    blurb: ('(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\"),", reg, re.M)
aliases = dict(re.findall(r"^  '([\w-]+/[\w-]+)': '([\w-]+/[\w-]+)',", reg, re.M))
lines = [f"- {cid} — {re.sub(r'\\(.)', r'\1', blurb[1:-1])}" for cid, blurb in sorted(ready)]
lines += [f"- {a} — opens {t}" for a, t in sorted(aliases.items())]
p = root / 'public/llms.txt'
s = p.read_text()
head = s.split('## Ready calculators')[0]
p.write_text(head + '## Ready calculators\n\n' + '\n'.join(lines) + '\n')
print(len(ready), 'calculators,', len(aliases), 'links')
