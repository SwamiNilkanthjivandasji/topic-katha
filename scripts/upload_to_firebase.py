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
  python scripts/upload_to_firebase.py --prefer-local    # આપમેળે મર્જ ન થાય તો લોકલ આવૃત્તિ રાખો
"""

import getpass
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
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
BASES_DIR = APP_EDITS_DIR / "sync_bases"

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
        k, v = k.strip(), v.strip()
        if k == "title" and v.startswith('"'):
            try:
                meta[k] = json.loads(v)
                continue
            except json.JSONDecodeError:
                pass
        meta[k] = v.strip("\"'")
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


def upload_doc(doc_id: str, fields: dict, id_token: str, previous=None):
    payload = json.dumps(
        {"fields": {k: {"stringValue": str(v)} for k, v in fields.items()}},
        ensure_ascii=False,
    ).encode("utf-8")
    url = doc_url(doc_id)
    if previous is not None:
        url += "?" + urllib.parse.urlencode(previous)
    req = urllib.request.Request(
        url,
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
    return {**{k: v.get("stringValue", "") for k, v in f.items()}, "updateTime": data["updateTime"]}


def delete_doc(doc_id: str, id_token: str, update_time: str):
    query = urllib.parse.urlencode({"currentDocument.updateTime": update_time})
    req = urllib.request.Request(
        f"{doc_url(doc_id)}?{query}", headers={"Authorization": f"Bearer {id_token}"}, method="DELETE"
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.status


def fetch_existing_docs(id_token: str) -> dict:
    """List Firestore versions without downloading their bodies."""
    existing = {}
    field_paths = ("updatedAt", "title", "folderPath", "baseHash", "part")
    page_token = ""
    while True:
        params = ["pageSize=300"] + [
            f"mask.fieldPaths={f}" for f in field_paths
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
                for k in field_paths
            }
            existing[doc_id]["title"] = existing[doc_id]["title"] or doc_id
            existing[doc_id]["updateTime"] = doc["updateTime"]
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
        title_line = "title: " + json.dumps(new_title, ensure_ascii=False)
        if fm is None:
            fm = title_line
        elif re.search(r"(?m)^title\s*:", fm):
            fm = re.sub(r"(?m)^title\s*:.*$", lambda _: title_line, fm)
        else:
            fm = f"{title_line}\n{fm}"
    if not new_body.endswith("\n"):
        new_body += "\n"
    return (f"---\n{fm}\n---\n" if fm is not None else "") + new_body


def write_atomic(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        temp = Path(handle.name)
    try:
        temp.write_text(text, encoding="utf-8", newline="\n")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def remember_base(entry):
    path = BASES_DIR / f"{entry['file_hash']}.md"
    if not path.exists():
        write_atomic(path, entry["raw"])


def find_base(entry, expected_hash):
    if entry["file_hash"] == expected_hash:
        return entry["raw"]
    if not re.fullmatch(r"[a-f0-9]{12}", expected_hash):
        return None
    rel = entry["path"].relative_to(ROOT)
    paths = [BASES_DIR / f"{expected_hash}.md"]
    paths.extend(stamp / rel for stamp in (APP_EDITS_DIR / "backup").glob("*"))
    for path in paths:
        if path.is_file():
            raw = path.read_text(encoding="utf-8")
            if hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12] == expected_hash:
                return raw
    return None


def merge_value(local, base, remote):
    if local == base:
        return remote
    if remote == base or local == remote:
        return local
    return None


def merge_body(local, base, remote):
    merged = merge_value(local, base, remote)
    if merged is not None:
        return merged
    with tempfile.TemporaryDirectory() as directory:
        paths = [Path(directory) / name for name in ("local", "base", "app")]
        for path, contents in zip(paths, (local, base, remote)):
            path.write_text(contents, encoding="utf-8", newline="\n")
        try:
            result = subprocess.run(
                ["git", "merge-file", "-p", *map(str, paths)],
                capture_output=True, check=False,
            )
        except FileNotFoundError:
            return None
        return result.stdout.decode("utf-8") if result.returncode == 0 else None


def merge_app_edits(entry, items):
    hashes = {remote.get("baseHash", "") for _, remote in items}
    if len(hashes) != 1:
        return None
    base_raw = find_base(entry, next(iter(hashes)))
    if base_raw is None:
        return None
    _, base_meta, base_body = split_frontmatter(base_raw)
    base_title = base_meta.get("title") or next(
        (line.strip("# ").strip() for line in base_body.splitlines() if line.strip()),
        entry["path"].stem,
    )
    baseline = {
        doc["doc_id"]: doc for doc in build_docs(
            {**entry, "raw": base_raw, "body": base_body, "title": base_title}
        )
    }
    parts = split_body(base_body)
    remote_title = base_title
    for doc, remote in items:
        original = baseline.get(doc["doc_id"])
        if original is None or remote.get("part", "") != original["fields"]["part"]:
            return None
        index = original["part_index"]
        content = remote["content"]
        if index < len(parts) - 1 and content and not content.endswith("\n"):
            content += "\n\n"
        parts[index] = content
        if len(parts) == 1:
            remote_title = remote.get("title") or base_title
        elif remote.get("title") != original["fields"]["title"]:
            return None
    title = merge_value(entry["title"], base_title, remote_title)
    body = merge_body(entry["body"], base_body, "".join(parts))
    if title is not None and body is not None:
        return rebuild_raw(entry, body, title)
    return None


def pull_app_edits(existing, docs, id_token, prefer_local):
    """Bring edits made inside the app back into local files.

    Returns set of doc ids that must NOT be uploaded this run (conflicts).
    """
    edited_ids = [i for i, info in existing.items() if info["updatedAt"].startswith("edit-")]
    if not edited_ids:
        return set()

    print(f"\nએપમાં સુધારેલી {len(edited_ids)} કથા મળી — લોકલ ફાઇલમાં લાવી રહ્યા છીએ...")
    by_id = {d["doc_id"]: d for d in docs}
    entries = {d["entry"]["path"]: d["entry"] for d in docs}
    stamp = f"{time.strftime('%Y%m%d-%H%M%S')}-{time.time_ns() % 1_000_000_000:09d}"
    backup_root = APP_EDITS_DIR / "backup" / stamp
    conflict_root = APP_EDITS_DIR / "conflict" / stamp
    skip_upload = set()
    blocked_files = set()

    # group edited docs by their source file
    groups = {}
    for doc_id in edited_ids:
        local = by_id.get(doc_id)
        info = existing[doc_id]
        if local is None and (part := re.fullmatch(r"([2-9]|[1-9][0-9]+)/([0-9]+)", info["part"])):
            index, count = map(int, part.groups())
            for entry in entries.values():
                if base_doc_id(f"{entry['rel_key']}#part{index}") == doc_id:
                    local = {"doc_id": doc_id, "entry": entry, "part_index": index - 1, "part_count": count}
                    break
        try:
            remote = get_doc(doc_id, id_token)
            if remote["updateTime"] != info["updateTime"]:
                raise ValueError("સિંક શરૂ થયા પછી Firebaseમાં સુધારો થયો છે. ફરી અપલોડ ચલાવો.")
        except Exception as exc:  # noqa: BLE001
            print(f"  ! {doc_id} વાંચી શકાયું નહીં: {exc} — આ વખતે અપલોડ નહીં કરીએ")
            skip_upload.add(doc_id)
            if local:
                blocked_files.add(local["entry"]["path"])
            continue
        if not local:
            # File removed/renamed locally — keep the app version safely.
            title = remote.get("title", doc_id)
            out = conflict_root / f"{safe_name(title)} ({doc_id}).md"
            write_atomic(out, rebuild_raw({"fm_block": None, "title": ""}, remote["content"], title))
            skip_upload.add(doc_id)
            print(f"  ! લોકલ ફાઇલ નથી, એપ સુધારો સેવ કર્યો: {out.relative_to(ROOT)}")
            continue
        groups.setdefault(id(local["entry"]), (local["entry"], []))[1].append((local, remote))

    for entry, items in groups.values():
        rel = entry["path"].relative_to(ROOT)
        if entry["path"] in blocked_files:
            continue
        new_raw = merge_app_edits(entry, items)
        if new_raw is None and not prefer_local:
            blocked_files.add(entry["path"])
            for d, r in items:
                suffix = f" - ભાગ {d['part_index'] + 1}" if d["part_count"] > 1 else ""
                out = conflict_root / rel.parent / f"{safe_name(rel.stem)}{suffix} (એપ સુધારો).md"
                write_atomic(out, rebuild_raw({"fm_block": None, "title": ""}, r["content"], r.get("title")))
                skip_upload.add(d["doc_id"])
            print(
                f"  ⚠ CONFLICT: {rel}\n"
                f"     સમાન લખાણ બંને તરફ બદલાયું છે અથવા મૂળ આવૃત્તિ મળી નથી. એપનો સુધારો અહીં સેવ કર્યો:\n"
                f"     {conflict_root.relative_to(ROOT)}\n"
                f"     બંને ભેળવીને લોકલ ફાઇલ સુધારો, પછી `--prefer-local` સાથે ફરી ચલાવો."
            )
            continue
        if new_raw is None:
            print(f"  ↷ --prefer-local: એપનો સુધારો અવગણ્યો, લોકલ રાખી: {rel}")
            continue

        if entry["path"].read_text(encoding="utf-8") != entry["raw"]:
            blocked_files.add(entry["path"])
            print(f"  ! મર્જ દરમિયાન લોકલ ફાઇલ બદલાઈ: {rel}. ફરી અપલોડ ચલાવો.")
            continue
        if new_raw == entry["raw"]:
            continue
        backup = backup_root / rel
        backup.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(entry["path"], backup)

        write_atomic(entry["path"], new_raw)
        print(f"  ✓ એપ અને લોકલ લખાણ મર્જ કર્યું: {rel}  (બેકઅપ: {backup.relative_to(ROOT)})")

    skip_upload.update(d["doc_id"] for d in docs if d["entry"]["path"] in blocked_files)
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

    # Keep the old shared revision before pull_app_edits can replace the file.
    shared_hashes = {info["baseHash"] for info in existing.values()}
    for entry in entries:
        if entry["file_hash"] in shared_hashes:
            remember_base(entry)

    skip_upload = pull_app_edits(existing, docs, id_token, prefer_local)
    blocked_paths = {d["entry"]["path"] for d in docs if d["doc_id"] in skip_upload}
    if any(info["updatedAt"].startswith("edit-") for info in existing.values()):
        entries, docs = collect_all()  # re-read files that were just updated

    local_ids = {d["doc_id"] for d in docs}
    to_upload = [
        d
        for d in docs
        if d["doc_id"] not in skip_upload
        and d["entry"]["path"] not in blocked_paths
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

    failed = 0
    if to_upload:
        success = 0
        for entry in {d["entry"]["path"]: d["entry"] for d in to_upload}.values():
            remember_base(entry)

        def worker(d):
            try:
                old = existing.get(d["doc_id"])
                condition = (
                    {"currentDocument.updateTime": old["updateTime"]}
                    if old else {"currentDocument.exists": "false"}
                )
                upload_doc(d["doc_id"], d["fields"], id_token, condition)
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
    elif not skip_upload:
        print("All local files are already up-to-date in Firebase!")

    if skip_upload:
        print(f"\n⚠ {len(skip_upload)} ડોક્યુમેન્ટ conflict ને કારણે અપલોડ નથી કર્યા (ઉપર જુઓ).")

    if stale_ids and not (skip_upload or failed):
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
                    delete_doc(doc_id, id_token, existing[doc_id]["updateTime"])
                    deleted += 1
                    print(f"Deleted: {existing[doc_id]['title']} ({doc_id})")
                except Exception as exc:  # noqa: BLE001
                    failed += 1
                    print(f"FAILED delete {doc_id}: {exc}")
            print(f"Deleted {deleted}/{len(stale_ids)} old documents.")
    return 1 if failed or skip_upload else 0


if __name__ == "__main__":
    sys.exit(session_auth() if sys.argv[1:] == ["--session-auth"] else main())
