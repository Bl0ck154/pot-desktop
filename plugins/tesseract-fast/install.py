"""Install the Windows add-on into the current Pot profile. Python 3.10+."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
from urllib.request import urlopen

SOURCE = Path(__file__).resolve().parent
ENGINE = Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
PLUGIN = "plugin.bl0ck.tesseract-fast"
SCRIPTS = {
    "Latin": ("latn", "26d50e2f1edaae00c03611aa68e84d4604dbea704cfefd34b1ecaef701894ffd"),
    "Cyrillic": ("cyrl", "281d01bb859b61ca2cc57daa2415c72e3b14bf218856bf0bb22c05fd65b134b6"),
}


def download(url):
    with urlopen(url, timeout=90) as response:
        return response.read(100_000_000)


def verify(data, expected, name):
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"Unexpected SHA-256 for {name}")
    return data


def fetch_model(code):
    if code not in SCRIPTS:
        return download(f"https://cdn.jsdelivr.net/gh/tesseract-ocr/tessdata_fast@4.1.0/{code}.traineddata")
    # The two script models exceed the CDN size limit. Read just the model
    # from the pinned Debian data package without extracting or running it.
    short, digest = SCRIPTS[code]
    name = f"tesseract-ocr-script-{short}_4.1.0-2_all.deb"
    data = verify(download("https://deb.debian.org/debian/pool/main/t/tesseract-lang/" + name), digest, name)
    # Debian ar members have a fixed 60-byte header.
    offset = data.index(b"data.tar.xz") + 60
    with tarfile.open(fileobj=io.BytesIO(data[offset:]), mode="r|xz") as archive:
        for member in archive:
            if member.isfile() and member.name.endswith(f"/{code}.traineddata"):
                return archive.extractfile(member).read()
    raise ValueError(f"Missing {code} model in {name}")


def install(root, cache):
    target = root / "plugins" / "recognize" / PLUGIN
    models = json.loads((SOURCE / "models.json").read_text(encoding="utf-8"))
    # Stage outside plugins/recognize so Pot never enumerates a partial plugin.
    with tempfile.TemporaryDirectory(dir=root) as temp:
        stage = Path(temp)
        packs = stage / "tessdata"
        packs.mkdir()
        for code, digest in models.items():
            name = code + ".traineddata"
            for folder in (target / "tessdata", cache, ENGINE.parent / "tessdata"):
                if folder and (folder / name).is_file():
                    data = (folder / name).read_bytes()
                    if hashlib.sha256(data).hexdigest() == digest:
                        break
            else:
                print("Downloading", code, flush=True)
                data = fetch_model(code)
            (packs / name).write_bytes(verify(data, digest, name))
            del data
        for name in ("main.js", "scan.svg", "info.json"):
            shutil.copyfile(SOURCE / name, stage / name)
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            stage.rename(target)
        else:
            (target / "tessdata").mkdir(exist_ok=True)
            for path in [*packs.iterdir(), stage / "scan.svg", stage / "main.js", stage / "info.json"]:
                os.replace(path, target / path.relative_to(stage))
    return target


def activate(root):
    path = root / "config.json"
    original = path.read_bytes()
    config = json.loads(original)
    services = config.get("recognize_service_list", ["system", "tesseract"])
    if not isinstance(services, list) or not all(isinstance(s, str) for s in services):
        raise ValueError("Invalid Pot recognition service list")
    key = next((s for s in services if s.split("@")[0] == PLUGIN), PLUGIN + "@local")
    config["recognize_service_list"] = [key] + [s for s in services if s != key]
    config.setdefault(key, {"profile": "auto", "layout": "6"})
    if config == json.loads(original):
        return
    with tempfile.TemporaryDirectory(dir=root) as temp:
        update = Path(temp) / "config.json"
        update.write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding="utf-8")
        if path.read_bytes() != original:
            raise RuntimeError("Pot settings changed during installation. Run setup again.")
        os.replace(update, path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--activate", action="store_true", help="Move Tesseract Fast to the top of Pot's OCR list")
    parser.add_argument("--cache", type=Path, help="Reuse matching .traineddata files from this directory")
    args = parser.parse_args()
    root = Path(os.environ["APPDATA"]) / "com.pot-app.desktop"
    if not (root / "config.json").is_file():
        raise SystemExit("Open Pot once before setup.")
    if not ENGINE.is_file() or not subprocess.check_output([ENGINE, "--version"]).startswith(
        (b"tesseract 5.", b"tesseract v5.")
    ):
        raise SystemExit(f"Install Tesseract 5 at {ENGINE} first.")
    target = install(root, args.cache)
    if args.activate:
        activate(root)
    print(f"Installed at {target}. Reopen Pot's OCR window to use the plugin.")


if __name__ == "__main__":
    main()
