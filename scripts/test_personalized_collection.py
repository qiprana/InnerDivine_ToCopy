#!/usr/bin/env python3
"""Regression checks for the simplified Personalized Affirmations URLs."""
from html.parser import HTMLParser
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
PAGES = ("custom-affirmations.html", "personalize-explore.html", "personalize-create.html")


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.cards = 0
        self.control_count = 0
        self.refreshes = 0
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "article" and "template-card" in attrs.get("class", "").split():
            self.cards += 1
        if tag in ("form", "input", "textarea"):
            self.control_count += 1
        if tag == "meta" and attrs.get("http-equiv", "").lower() == "refresh":
            self.refreshes += 1


def affirmations(source):
    return re.findall(r"“([^”]+)”", source)


reference = (ROOT / PAGES[0]).read_text(encoding="utf-8")
expected = affirmations(reference)
assert len(expected) == 12, "Expected the 12 remaining affirmations"
for filename in PAGES:
    source = (ROOT / filename).read_text(encoding="utf-8")
    page = Page(source)
    assert page.cards == 7, f"{filename}: expected seven topic cards"
    assert affirmations(source) == expected, f"{filename}: affirmation wording differs"
    assert page.control_count == 0 and page.refreshes == 0, f"{filename}: unexpected forms or redirect"
    assert not re.search(r"location\s*\.\s*(?:replace|assign|href)|Create &amp; Save|application-question|bullying|<strong>(?:Ask|Situation)</strong>|An initiative of AatmikJoy", source, re.I), f"{filename}: removed content returned"
print("PASS: all three URLs render the same seven cards and twelve affirmations without redirects or creation controls.")
