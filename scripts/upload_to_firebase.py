#!/usr/bin/env python3
"""Upload all .md and .txt files from topics/ and shastra/ to Firebase Firestore.

Uses only Python standard library. Authenticates with your Firebase Email & Password
and writes each Katha document into the `kathas` collection.

સુરક્ષા સુવિધાઓ:
  1. એપમાં કરેલા સુધારા પહેલાં લોકલ ફાઇલમાં પાછા લાવે છે, પછી જ અપલોડ કરે છે
     (જેથી ફોન પરનો સુધારો ભૂંસાય નહીં). જૂની ફાઇલનો બેકઅપ app_edits/backup/ માં રહે છે.
  2. જો એ જ ફાઇલ કમ્પ્યુટર પર પણ બદલાઈ હોય, તો એપનો સુધારો app_edits/conflict/
     માં સેવ થાય છે અને તે ફાઇલ આ વખતે અપલોડ થતી નથી — તમે જાતે ભેળવી શકો.
  3. Firestore ની 1MB મર્યાદા કરતાં મોટી ફાઇલ આપોઆપ "ભાગ 1/2, 2/2..." માં વહેંચાય છે.

Usage (from inside `e:\\coding\\topic katha`):
  python scripts/upload_to_firebase.py
  python scripts/upload_to_firebase.py --delete-stale    # જૂના ડોક્યુમેન્ટ પૂછ્યા વગર કાઢો
  python scripts/upload_to_firebase.py --prefer-local    # conflict હોય તો લોકલ ફાઇલ જ રાખો
"""

import getpass
import hashlib
import json
import os
import re
import shutil
import sys
import time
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
APP_EDITS_DIR = ROOT / "app_edits"

# Firestore document limit is 1,048,576 bytes (incl. field names & other fields).
MAX_DOC_BYTES = 950_000
# When a file is too big, each part aims for about this many bytes.
SPLIT_TARGET_BYTES = 600_000

BASE_URL = (
    f"https://firestore.googleapis.com/v1/projects/{FIREBASE_PROJECT_ID}"
    f"/databases/(default)/documents/kathas"
)


# ---------------------------------------------------------------- parsing
def split_frontmatter(text: str):
    """Return (frontmatter_block_or_None, meta, body). Body keeps original text."""
    normalized = text.replace("\r\n", "\n")
    if not normalized.startswith("---\n"):
        return None, {}, normalized
    end_idx = normalized.find("\n---\n", 4)
    if end_idx == -1:
        return None, {}, normalized
    yaml_block = normalized[4:end_idx]
    body = normalized[end_idx + 5 :]
    meta = {}
    for line in yaml_block.splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        meta[k.strip()] = v.strip().strip("\"'")
    return yaml_block, meta, body


def utf8_len(s: str) -> int:
    return len(s.encode("utf-8"))


def _pack(units, target):
    """Greedily pack consecutive text units into chunks of ~target bytes."""
    chunks, cur, cur_bytes = [], [], 0
    for u in units:
        ub = utf8_len(u)
        if cur and cur_bytes + ub > target:
            chunks.append("".join(cur))
            cur, cur_bytes = [], 0
        cur.append(u)
        cur_bytes += ub
    if cur:
        chunks.append("".join(cur))
    return chunks


def split_body(body: str):
    """Split body into parts whose concatenation is exactly `body`.

    Splits before Markdown headings first; very large sections are further
    split at blank lines (paragraph boundaries). Deterministic.
    """
    if utf8_len(body) <= MAX_DOC_BYTES:
        return [body]

    lines = body.splitlines(keepends=True)
    sections, cur = [], []
    for ln in lines:
        if re.match(r"^#{1,3}\s", ln) and cur:
            sections.append("".join(cur))
            cur = []
        cur.append(ln)
    if cur:
        sections.append("".join(cur))

    units = []
    for sec in sections:
        if utf8_len(sec) <= SPLIT_TARGET_BYTES:
            units.append(sec)
            continue
        # paragraph split: keep blank line attached to the preceding paragraph
        paras = re.split(r"(?<=\n\n)", sec)
        for p in paras:
            if utf8_len(p) <= SPLIT_TARGET_BYTES:
                units.append(p)
            else:  # extremely long single paragraph — fall back to lines
                units.extend(p.splitlines(keepends=True))

    parts = _pack(units, SPLIT_TARGET_BYTES)
    assert "".join(parts) == body
    return parts


def collect_files(folder: Path, section: str):
    """Return list of file entries (one per local .md/.txt file)."""
    if not folder.exists():
        return []
    out = []
    for path in sorted(folder.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in {".md", ".txt"}:
            continue
        rel = path.relative_to(folder)
        raw = path.read_text(encoding="utf-8")
        fm_block, meta, body = split_frontmatter(raw)
        first_line = next(
            (ln.strip("# ").strip() for ln in body.splitlines() if ln.strip()),
            path.stem,
        )
        folder_path = rel.parent.as_posix() if rel.parent.as_posix() != "." else ""
        rel_key = f"{section}/{rel.with_suffix('').as_posix()}"
        out.append(
            {
                "path": path,
                "rel_key": rel_key,
                "section": section,
                "folder_path": folder_path,
                "format": path.suffix.lower(),
                "raw": raw,
                "fm_block": fm_block,
                "body": body,
                "title": meta.get("title") or first_line,
                "file_hash": hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12],
            }
        )
    return out


def base_doc_id(rel_key: str) -> str:
    return hashlib.sha1(rel_key.encode("utf-8")).hexdigest()[:20]


def build_docs(entry):
    """Turn one file entry into one or more Firestore docs.

    Returns list of dicts: {doc_id, label, part_index, part_count, fields}
    Part 1 keeps the original doc id so bookmarks/progress stay valid.
    """
    parts = split_body(entry["body"])
    n = len(parts)
    docs = []
    for i, content in enumerate(parts, 1):
        if n == 1:
            doc_id = base_doc_id(entry["rel_key"])
            title = entry["title"]
            updated = entry["file_hash"]
            part_label = ""
        else:
            doc_id = (
                base_doc_id(entry["rel_key"])
                if i == 1
                else base_doc_id(f"{entry['rel_key']}#part{i}")
            )
            title = f"{entry['title']} — ભાગ {i}/{n}"
            updated = hashlib.sha256(
                f"{entry['raw']}#{i}/{n}".encode("utf-8")
            ).hexdigest()[:12]
            part_label = f"{i}/{n}"
        docs.append(
            {
                "doc_id": doc_id,
                "label": entry["rel_key"] + (f" [ભાગ {part_label}]" if part_label else ""),
                "part_index": i - 1,
                "part_count": n,
                "fields": {
                    "title": title,
                    "section": entry["section"],
                    "folderPath": entry["folder_path"],
                    "format": entry["format"],
                    "content": content,
                    "updatedAt": updated,
                    "baseHash": entry["file_hash"],
                    "part": part_label,
                },
            }
        )
    return docs


def collect_all():
    entries = collect_files(TOPICS_DIR, "vishay") + collect_files(SHASTRA_DIR, "shastra")
    docs = []
    for e in entries:
        for d in build_docs(e):
            d["entry"] = e
            docs.append(d)
    return entries, docs


# ---------------------------------------------------------------- firestore
def sign_in(email: str, password: str) -> dict:
    url = f"https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={FIREBASE_API_KEY}"
    payload = json.dumps(
        {"email": email, "password": password, "returnSecureToken": True}
    ).encode("utf-8")
    req = urllib.request.Request(
        url, data=payload, headers={"Content-Type": "application/json"}, method="POST"
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)


def prompt_sign_in() -> dict:
    print("Firebase Email: ", end="", file=sys.stderr, flush=True)
    email = input().strip()
    return sign_in(email, getpass.getpass("Firebase Password: "))


def refresh_session(refresh_token: str) -> dict:
    url = f"https://securetoken.googleapis.com/v1/token?key={FIREBASE_API_KEY}"
    payload = urllib.parse.urlencode(
        {"grant_type": "refresh_token", "refresh_token": refresh_token}
    ).encode("ascii")
    req = urllib.request.Request(
        url, data=payload,
        headers={"Content-Type": "application/x-www-form-urlencoded"}, method="POST"
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.load(resp)
    return {
        "idToken": data["id_token"],
        "refreshToken": data["refresh_token"],
        "expiresIn": data["expires_in"],
    }


def session_auth() -> int:
    """Return tokens on stdout for the PowerShell wrapper to capture."""
    refresh_token = os.environ.pop("KATHA_UPLOAD_REFRESH_TOKEN", None)
    try:
        auth = refresh_session(refresh_token) if refresh_token else prompt_sign_in()
        print(json.dumps({key: auth[key] for key in ("idToken", "refreshToken", "expiresIn")}))
        return 0
    except urllib.error.HTTPError as exc:
        try:
            code = json.load(exc).get("error", {}).get("message", "").split(" : ", 1)[0]
        except (ValueError, AttributeError):
            code = ""
        if refresh_token and code in {
            "TOKEN_EXPIRED", "USER_DISABLED", "USER_NOT_FOUND", "INVALID_REFRESH_TOKEN",
        }:
            return 3
        print(f"Firebase authentication failed (HTTP {exc.code}).", file=sys.stderr)
    except (OSError, ValueError, KeyError, EOFError):
        print("Could not complete Firebase authentication.", file=sys.stderr)
    return 1


def doc_url(doc_id: str) -> str:
    return f"{BASE_URL}/{urllib.parse.quote(doc_id, safe='')}"


def upload_doc(doc_id: str, fields: dict, id_token: str):
    payload = json.dumps(
        {"fields": {k: {"stringValue": str(v)} for k, v in fields.items()}},
        ensure_ascii=False,
    ).encode("utf-8")
    req = urllib.request.Request(
        doc_url(doc_id),
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {id_token}",
        },
        method="PATCH",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.status


def get_doc(doc_id: str, id_token: str) -> dict:
    req = urllib.request.Request(
        doc_url(doc_id), headers={"Authorization": f"Bearer {id_token}"}, method="GET"
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    f = data.get("fields", {})
    return {k: v.get("stringValue", "") for k, v in f.items()}


def delete_doc(doc_id: str, id_token: str):
    req = urllib.request.Request(
        doc_url(doc_id), headers={"Authorization": f"Bearer {id_token}"}, method="DELETE"
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.status


def fetch_existing_docs(id_token: str) -> dict:
    """Fetch {doc_id: {updatedAt, title, folderPath, baseHash}} from Firestore."""
    existing = {}
    page_token = ""
    while True:
        params = ["pageSize=300"] + [
            f"mask.fieldPaths={f}" for f in ("updatedAt", "title", "folderPath", "baseHash")
        ]
        if page_token:
            params.append(f"pageToken={urllib.parse.quote(page_token)}")
        req = urllib.request.Request(
            f"{BASE_URL}?{'&'.join(params)}",
            headers={"Authorization": f"Bearer {id_token}"},
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        for doc in data.get("documents", []):
            doc_id = doc["name"].rsplit("/", 1)[-1]
            fields = doc.get("fields", {})
            existing[doc_id] = {
                k: fields.get(k, {}).get("stringValue", "")
                for k in ("updatedAt", "title", "folderPath", "baseHash")
            }
            existing[doc_id]["title"] = existing[doc_id]["title"] or doc_id
        page_token = data.get("nextPageToken", "")
        if not page_token:
            break
    return existing


# ---------------------------------------------------------------- app edits
def safe_name(s: str) -> str:
    s = re.sub(r'[<>:"/\\|?*\n\r\t]+', " ", s).strip()
    return s[:120] or "katha"


def rebuild_raw(entry, new_body: str, new_title):
    """Rebuild file text with the new body, keeping/updating frontmatter."""
    fm = entry["fm_block"]
    if new_title and new_title != entry["title"]:
        if fm is None:
            fm = f'title: "{new_title}"'
        elif re.search(r"(?m)^title\s*:", fm):
            fm = re.sub(r"(?m)^title\s*:.*$", f'title: "{new_title}"', fm)
        else:
            fm = f'title: "{new_title}"\n{fm}'
    if not new_body.endswith("\n"):
        new_body += "\n"
    return (f"---\n{fm}\n---\n" if fm is not None else "") + new_body


def pull_app_edits(existing, docs, id_token, prefer_local):
    """Bring edits made inside the app back into local files.

    Returns set of doc ids that must NOT be uploaded this run (conflicts).
    """
    edited_ids = [i for i, info in existing.items() if info["updatedAt"].startswith("edit-")]
    if not edited_ids:
        return set()

    print(f"\nએપમાં સુધારેલી {len(edited_ids)} કથા મળી — લોકલ ફાઇલમાં લાવી રહ્યા છીએ...")
    by_id = {d["doc_id"]: d for d in docs}
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup_root = APP_EDITS_DIR / "backup" / stamp
    conflict_root = APP_EDITS_DIR / "conflict" / stamp
    skip_upload = set()

    # group edited docs by their source file
    groups = {}
    for doc_id in edited_ids:
        try:
            remote = get_doc(doc_id, id_token)
        except Exception as exc:  # noqa: BLE001
            print(f"  ! {doc_id} વાંચી શકાયું નહીં: {exc} — આ વખતે અપલોડ નહીં કરીએ")
            skip_upload.add(doc_id)
            continue
        local = by_id.get(doc_id)
        if not local:
            # File removed/renamed locally — keep the app version safely.
            conflict_root.mkdir(parents=True, exist_ok=True)
            out = conflict_root / f"{safe_name(remote.get('title', doc_id))}.md"
            out.write_text(remote.get("content", ""), encoding="utf-8")
            print(f"  ! લોકલ ફાઇલ નથી, એપ સુધારો સેવ કર્યો: {out.relative_to(ROOT)}")
            continue
        groups.setdefault(id(local["entry"]), (local["entry"], []))[1].append((local, remote))

    for entry, items in groups.values():
        rel = entry["path"].relative_to(ROOT)
        base_hashes = {r.get("baseHash", "") for _, r in items} - {""}
        local_changed = bool(base_hashes) and entry["file_hash"] not in base_hashes

        if local_changed and not prefer_local:
            conflict_root.mkdir(parents=True, exist_ok=True)
            for d, r in items:
                suffix = f" - ભાગ {d['part_index'] + 1}" if d["part_count"] > 1 else ""
                out = conflict_root / f"{safe_name(entry['path'].stem)}{suffix} (એપ સુધારો).md"
                out.write_text(r.get("content", ""), encoding="utf-8")
                skip_upload.add(d["doc_id"])
            print(
                f"  ⚠ CONFLICT: {rel}\n"
                f"     આ ફાઇલ કમ્પ્યુટર પર પણ બદલાઈ છે અને એપમાં પણ. એપનો સુધારો અહીં સેવ કર્યો:\n"
                f"     {conflict_root.relative_to(ROOT)}\n"
                f"     બંને ભેળવીને લોકલ ફાઇલ સુધારો, પછી `--prefer-local` સાથે ફરી ચલાવો."
            )
            continue
        if local_changed and prefer_local:
            print(f"  ↷ --prefer-local: એપનો સુધારો અવગણ્યો, લોકલ રાખી: {rel}")
            continue

        # Safe: local file unchanged since upload → apply app edits locally.
        backup = backup_root / rel
        backup.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(entry["path"], backup)

        parts = split_body(entry["body"])
        new_title = None
        for d, r in items:
            parts[d["part_index"]] = r.get("content", "")
            if d["part_count"] == 1:
                new_title = r.get("title") or None
        # make sure parts still join cleanly
        for i in range(len(parts) - 1):
            if parts[i] and not parts[i].endswith("\n"):
                parts[i] += "\n\n"
        new_raw = rebuild_raw(entry, "".join(parts), new_title)
        entry["path"].write_text(new_raw, encoding="utf-8", newline="\n")
        print(f"  ✓ એપનો સુધારો લોકલ ફાઇલમાં લાવ્યા: {rel}  (બેકઅપ: {backup.relative_to(ROOT)})")

    return skip_upload


# ---------------------------------------------------------------- main
def main():
    auto_delete = "--delete-stale" in sys.argv
    prefer_local = "--prefer-local" in sys.argv

    entries, docs = collect_all()
    print(f"Found {len(entries)} local Katha files ({len(docs)} Firestore docs).")
    big = [e for e in entries if utf8_len(e["body"]) > MAX_DOC_BYTES]
    for e in big:
        n = len(split_body(e["body"]))
        print(f"  ✂ મોટી ફાઇલ {n} ભાગમાં વહેંચાશે: {e['rel_key']} ({utf8_len(e['body']) // 1024} KB)")
    if not docs:
        return

    id_token = os.environ.pop("KATHA_UPLOAD_ID_TOKEN", None)
    try:
        if not id_token:
            id_token = prompt_sign_in()["idToken"]
    except urllib.error.HTTPError as e:
        print(f"Firebase login failed (HTTP {e.code}).", file=sys.stderr)
        return 1

    print("Checking existing files in Firebase...")
    existing = fetch_existing_docs(id_token)

    skip_upload = pull_app_edits(existing, docs, id_token, prefer_local)
    if any(info["updatedAt"].startswith("edit-") for info in existing.values()):
        entries, docs = collect_all()  # re-read files that were just updated

    local_ids = {d["doc_id"] for d in docs}
    to_upload = [
        d
        for d in docs
        if d["doc_id"] not in skip_upload
        and (
            existing.get(d["doc_id"], {}).get("updatedAt") != d["fields"]["updatedAt"]
            or not existing.get(d["doc_id"], {}).get("baseHash")
        )
    ]
    stale_ids = [doc_id for doc_id in existing if doc_id not in local_ids]
    skipped = len(docs) - len(to_upload)
    print(
        f"\nAlready up-to-date (skipped): {skipped} | New/Updated to upload: {len(to_upload)} "
        f"| Old/Removed in Firebase: {len(stale_ids)}"
    )

    if to_upload:
        success = failed = 0

        def worker(d):
            try:
                upload_doc(d["doc_id"], d["fields"], id_token)
                return True, d["label"], ""
            except urllib.error.HTTPError as exc:
                return False, d["label"], f"{exc} {exc.read().decode('utf-8', 'replace')[:200]}"
            except Exception as exc:  # noqa: BLE001
                return False, d["label"], str(exc)

        with ThreadPoolExecutor(max_workers=8) as pool:
            futures = [pool.submit(worker, d) for d in to_upload]
            for idx, fut in enumerate(as_completed(futures), 1):
                ok, label, err = fut.result()
                if ok:
                    success += 1
                    print(f"[{idx}/{len(to_upload)}] OK: {label}")
                else:
                    failed += 1
                    print(f"[{idx}/{len(to_upload)}] FAILED {label}: {err}")

        print(f"\nUploaded {success}/{len(to_upload)} docs (skipped: {skipped}, failed: {failed}).")
    else:
        print("All local files are already up-to-date in Firebase!")

    if skip_upload:
        print(f"\n⚠ {len(skip_upload)} ડોક્યુમેન્ટ conflict ને કારણે અપલોડ નથી કર્યા (ઉપર જુઓ).")

    if stale_ids:
        print(f"\nFound {len(stale_ids)} old document(s) in Firebase that are no longer in local folders:")
        for doc_id in stale_ids:
            info = existing[doc_id]
            loc = f"{info['folderPath']}/" if info["folderPath"] else ""
            print(f"  - {loc}{info['title']} ({doc_id})")

        should_delete = auto_delete
        if not should_delete:
            ans = input("\nDelete these old documents from Firebase? (y/N): ").strip().lower()
            should_delete = ans in {"y", "yes"}

        if should_delete:
            deleted = 0
            for doc_id in stale_ids:
                try:
                    delete_doc(doc_id, id_token)
                    deleted += 1
                    print(f"Deleted: {existing[doc_id]['title']} ({doc_id})")
                except Exception as exc:  # noqa: BLE001
                    print(f"FAILED delete {doc_id}: {exc}")
            print(f"Deleted {deleted}/{len(stale_ids)} old documents.")


if __name__ == "__main__":
    sys.exit(session_auth() if sys.argv[1:] == ["--session-auth"] else main())
