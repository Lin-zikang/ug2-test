#!/usr/bin/env python3
"""Refresh community SRI after editing or upgrading a pinned local asset."""
from pathlib import Path
import base64
import hashlib
import re

root = Path(__file__).resolve().parents[1]


def sri(relative):
    digest = hashlib.sha384((root / relative).read_bytes()).digest()
    return "sha384-" + base64.b64encode(digest).decode("ascii")


loader = root / "assets/library-loader.js"
content = loader.read_text(encoding="utf-8-sig")
content = re.sub(r"(url: '([^'?]+)\?[^']+', integrity: ')[^']+(')",
                 lambda m: m[1] + sri(m[2]) + m[3], content)
loader.write_text(content, encoding="utf-8-sig")

page = root / "community.html"
content = page.read_text(encoding="utf-8-sig")
content = re.sub(r'((?:src|href)="([^"?]+)\?[^"]+" integrity=")[^"]+(")',
                 lambda m: m[1] + sri(m[2]) + m[3], content)
page.write_text(content, encoding="utf-8-sig")
