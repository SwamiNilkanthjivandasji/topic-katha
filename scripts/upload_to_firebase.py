#!/usr/bin/env python3
"""Upload all .md and .txt files from topics/ and shastra/ to Firebase Firestore.

Uses only Python standard library. Authenticates with your Firebase Email & Password
and writes each Katha document into the `kathas` collection.

Usage (from inside `e:\coding\topic katha`):
  python scripts/upload_to_firebase.py
"""

import getpass
import hashlib
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

# Prevent UnicodeEncodeError on Windows PowerShell cp1252 consoles
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

FIREBASE_API_KEY = "AIzaSyBDCA0DSu-JQ4SoBVg-V8Ab4N-5KnQilbY"
FIREBASE_PROJECT_ID = "katha-b3438"

ROOT = Path(__file__).resolve().parent.parent
TOPICS_DIR = ROOT / "topics"
SHASTRA_DIR = ROOT / "shastra"


def parse_frontmatter(text: str):
    normalized = text.replace("\r\n", "\n")
    if not normalized.startswith("---\n"):
        return {}, normalized
    end_idx = normalized.find("\n---\n", 4)
    if end_idx == -1:
        return {}, normalized
    yaml_block = normalized[4:end_idx]
    body = normalized[end_idx + 5 :]
    meta = {}
    for line in yaml_block.splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        meta[k.strip()] = v.strip().strip("\"'")
    return meta, body


def sign_in(email: str, password: str) -> str:
    url = f"https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={FIREBASE_API_KEY}"
    payload = json.dumps(
        {"email": email, "password": password, "returnSecureToken": True}
    ).encode("utf-8")
    req = urllib.request.Request(
        url, data=payload, headers={"Content-Type": "application/json"}, method="POST"
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
        return data["idToken"]


def upload_doc(doc_id: str, fields: dict, id_token: str):
    url = (
        f"https://firestore.googleapis.com/v1/projects/{FIREBASE_PROJECT_ID}"
        f"/databases/(default)/documents/kathas/{urllib.parse.quote(doc_id, safe='')}"
    )
    payload = json.dumps(
        {"fields": {k: {"stringValue": str(v)} for k, v in fields.items()}},
        ensure_ascii=False,
    ).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {id_token}",
        },
        method="PATCH",
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        return resp.status


def collect_files(folder: Path, section: str):
    if not folder.exists():
        return []
    out = []
    for path in sorted(folder.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in {".md", ".txt"}:
            continue
        rel = path.relative_to(folder)
        raw = path.read_text(encoding="utf-8")
        meta, body = parse_frontmatter(raw)
        first_line = next(
            (ln.strip("# ").strip() for ln in body.splitlines() if ln.strip()),
            path.stem,
        )
        folder_path = rel.parent.as_posix() if rel.parent.as_posix() != "." else ""
        rel_key = f"{section}/{rel.with_suffix('').as_posix()}"
        doc_id = hashlib.sha1(rel_key.encode("utf-8")).hexdigest()[:20]
        content_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12]

        out.append(
            (
                doc_id,
                rel_key,
                {
                    "title": meta.get("title") or first_line,
                    "section": section,
                    "folderPath": folder_path,
                    "format": path.suffix.lower(),
                    "content": body,
                    "updatedAt": content_hash,
                },
            )
        )
    return out


def main():
    items = collect_files(TOPICS_DIR, "vishay") + collect_files(SHASTRA_DIR, "shastra")
    print(f"Found {len(items)} Katha files to upload.")
    if not items:
        return

    email = input("Firebase Email: ").strip()
    password = getpass.getpass("Firebase Password: ")

    try:
        id_token = sign_in(email, password)
    except urllib.error.HTTPError as e:
        print("Login failed:", e.read().decode("utf-8", errors="replace"))
        return

    success = 0
    failed = 0

    def worker(item):
        doc_id, rel_key, fields = item
        try:
            upload_doc(doc_id, fields, id_token)
            return True, rel_key, ""
        except Exception as exc:
            return False, rel_key, str(exc)

    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [pool.submit(worker, it) for it in items]
        for idx, fut in enumerate(as_completed(futures), 1):
            ok, rel_key, err = fut.result()
            if ok:
                success += 1
                print(f"[{idx}/{len(items)}] OK: {rel_key}")
            else:
                failed += 1
                print(f"[{idx}/{len(items)}] FAILED {rel_key}: {err}")

    print(f"\nDone! Uploaded {success}/{len(items)} Kathas (failed: {failed}).")


if __name__ == "__main__":
    main()
