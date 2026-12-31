"""Create release ZIPs with a single home360 root, plus SHA-256 checksums."""
import argparse
import hashlib
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

from version import ROOT, current


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build(target, ref, exe, all_editions):
    version = current()
    target.mkdir(parents=True, exist_ok=True)
    full = target / ("home360-v" + version + ".zip")
    subprocess.run(["git", "archive", "--format=zip", "--prefix=home360/", "-o", str(full), ref], cwd=ROOT, check=True)
    if exe:
        exe = exe.resolve()
        checksum = (sha256(exe) + "  " + exe.name + "\n").encode("ascii")
        with ZipFile(full, "a", compression=ZIP_DEFLATED, compresslevel=1) as archive:
            archive.write(exe, "home360/windows/" + exe.name)
            archive.writestr("home360/windows/SHA256SUMS.txt", checksum)
    if not all_editions:
        return
    docker = target / ("home360-docker-v" + version + ".zip")
    shared = ["README.md", "LICENSE", "SECURITY.md", "CHANGELOG.md"]
    docker_files = shared + [
        "package.json", "package-lock.json", "tsconfig.json", "vite.config.mjs",
        "index.html", "Dockerfile", ".dockerignore", "docker-compose.yml", "server", "src", "public", "docker",
        "brand/logo-horizontal-dark.svg", "brand/logo-horizontal.svg", "assets",
    ]
    subprocess.run(["git", "archive", "--format=zip", "--prefix=home360/", "-o", str(docker), ref, *docker_files], cwd=ROOT, check=True)
    with ZipFile(target / ("home360-windows-v" + version + ".zip"), "w", compression=ZIP_DEFLATED, compresslevel=1) as archive:
        for file in ["LICENSE", "CHANGELOG.md", "SECURITY.md", "windows/README.md"]:
            archive.write(ROOT / file, "home360/" + file)
        archive.write(exe, "home360/windows/" + exe.name)
        archive.writestr("home360/windows/SHA256SUMS.txt", checksum)
    with (target / "SHA256SUMS.txt").open("w", encoding="ascii", newline="\n") as checks:
        for item in [full, docker, target / ("home360-windows-v" + version + ".zip"), exe]:
            checks.write(sha256(item) + "  " + item.name + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--ref", default="HEAD")
    parser.add_argument("--exe", type=Path)
    parser.add_argument("--all-editions", action="store_true")
    args = parser.parse_args()
    if args.all_editions and not args.exe:
        parser.error("--all-editions requires --exe")
    build(args.output.resolve(), args.ref, args.exe, args.all_editions)

