"""Print the requested version's changelog section, including the heading."""
import re
import sys

from version import ROOT, VERSION_PATTERN


if __name__ == "__main__":
    if len(sys.argv) != 2 or not re.fullmatch(VERSION_PATTERN, sys.argv[1]):
        sys.exit("Usage: python tools/changelog_section.py X.Y.Z")
    changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    section = re.search(r"^## \[" + re.escape(sys.argv[1]) +
                        r"\] - \d{4}-\d{2}-\d{2}\n(.*?)(?=^## \[|^\[[^]]+\]:|\Z)",
                        changelog, re.M | re.S)
    if not section or not section.group(1).strip():
        sys.exit("No release notes for " + sys.argv[1])
    print(section.group().rstrip())

