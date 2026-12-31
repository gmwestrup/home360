"""Move Unreleased notes into a new release and update the version mirrors."""
from datetime import date
import json
import re
import sys

from version import BADGE_PATTERN, ROOT, VERSION_PATTERN, current


def update(new):
    old = current()
    if tuple(map(int, new.split("."))) <= tuple(map(int, old.split("."))):
        raise ValueError("The new version must be greater than " + old + ".")

    changelog = ROOT / "CHANGELOG.md"
    text = changelog.read_text(encoding="utf-8")
    notes = re.search(r"^## \[Unreleased\]\s*\n(.*?)(?=^## \[)", text, re.M | re.S)
    if not notes or not notes.group(1).strip():
        raise ValueError("Add notes under ## [Unreleased] first.")
    if re.search(r"^## \[" + re.escape(new) + r"\]", text, re.M):
        raise ValueError("A changelog section already exists for this version.")
    compare = re.search(r"^\[Unreleased\]: (\S+)/compare/v" + re.escape(old) + r"\.\.\.HEAD$", text, re.M)
    if not compare:
        raise ValueError("The changelog compare link does not match the current version.")
    base = compare.group(1)
    text = text[:notes.start()] + (
        "## [Unreleased]\n\n## [" + new + "] - " + date.today().isoformat() + "\n\n" + notes.group(1).strip() + "\n\n"
    ) + text[notes.end():]
    text = text.replace(compare.group(), "[Unreleased]: " + base + "/compare/v" + new + "...HEAD\n"
                        + "[" + new + "]: " + base + "/compare/v" + old + "...v" + new, 1)

    updated = {changelog: text}
    readme = ROOT / "README.md"
    updated[readme] = re.sub(BADGE_PATTERN, new, readme.read_text(encoding="utf-8"), count=1)
    for name in ("package.json", "package-lock.json"):
        path = ROOT / name
        data = json.loads(path.read_text(encoding="utf-8"))
        data["version"] = new
        if name == "package-lock.json":
            data["packages"][""]["version"] = new
        updated[path] = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    for path, content in updated.items():
        with path.open("w", encoding="utf-8", newline="\n") as output:
            output.write(content)
    print("Home360 " + old + " to " + new)


if __name__ == "__main__":
    if len(sys.argv) != 2 or not re.fullmatch(VERSION_PATTERN, sys.argv[1]):
        sys.exit("Usage: python tools/bump_version.py X.Y.Z")
    try:
        update(sys.argv[1])
    except ValueError as error:
        sys.exit(str(error))

