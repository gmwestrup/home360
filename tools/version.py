"""Read and verify Home360's current release version."""
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
VERSION_PATTERN = r"[0-9]+\.[0-9]+\.[0-9]+"
BADGE_PATTERN = r"(?<=badge/version-)[0-9]+\.[0-9]+\.[0-9]+(?=-)"


def current():
    manifest = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    version = manifest.get("version", "")
    mirrors = [lock.get("version"), lock["packages"][""].get("version")]
    if not re.fullmatch(VERSION_PATTERN, version) or any(value != version for value in mirrors):
        raise ValueError("Version mismatch in package.json or package-lock.json.")
    if re.findall(BADGE_PATTERN, readme) != [version]:
        raise ValueError("README version badge does not match package.json.")
    return version


if __name__ == "__main__":
    print(current())

