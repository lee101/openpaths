#!/usr/bin/env python3
"""Content-hash diff uploader for Cloudflare R2 (dist/ + prerendered routes).

Minimizes R2 Class A operations (ListObjectsV2 / PutObject) across deploys:
  - Keeps a local manifest of {key: {md5, content_type, cache_control}}.
  - Bootstraps once from R2 via ListObjectsV2 if no local manifest exists (or
    when --refresh-remote is passed) so already-uploaded files are skipped.
  - Uploads only new or modified files in parallel using boto3.
  - Emits the exact list of changed public URLs for selective Cloudflare cache
    purging.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import fnmatch
import hashlib
import json
import mimetypes
import os
import sys
import tempfile
from pathlib import Path

import boto3
from botocore.config import Config

EXCLUDE_GLOBS = (
    "static/data/zimage-art/*",
    "static/uploads/*",
    "uploads/*",
    "*.map",
    "openpaths-api",
    "openpaths-api.*",
)

EXTRA_MIME_TYPES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".wasm": "application/wasm",
    ".txt": "text/plain; charset=utf-8",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".glb": "model/gltf-binary",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
}


def md5_file(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def guess_content_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in EXTRA_MIME_TYPES:
        return EXTRA_MIME_TYPES[ext]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def is_excluded(rel_key: str) -> bool:
    for pattern in EXCLUDE_GLOBS:
        if fnmatch.fnmatch(rel_key, pattern):
            return True
    return False


def collect_targets(dist_dir: Path) -> dict[str, dict]:
    """Build desired {r2_key: {path, md5, content_type, cache_control, site_path}}."""
    targets: dict[str, dict] = {}

    for root, _, files in os.walk(dist_dir):
        for name in files:
            full = Path(root) / name
            rel = full.relative_to(dist_dir).as_posix()
            if is_excluded(rel):
                continue
            ct = guess_content_type(full)
            cc = "public, max-age=0, must-revalidate" if rel.startswith("assets/") else ""
            targets[rel] = {
                "path": full,
                "md5": md5_file(full),
                "content_type": ct,
                "cache_control": cc,
                "site_path": "/" if rel == "index.html" else f"/{rel}",
            }

    manifest_path = dist_dir / "prerender-manifest.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for route in manifest:
            src = route.get("source")
            key = route.get("key")
            site_path = route.get("path") or (f"/{key}" if key else "/")
            if not src or not key:
                continue
            src_path = Path(src)
            if not src_path.is_file():
                continue
            targets[key] = {
                "path": src_path,
                "md5": md5_file(src_path),
                "content_type": "text/html; charset=utf-8",
                "cache_control": "public, max-age=300",
                "site_path": site_path,
            }

    return targets


def make_s3_client(endpoint: str):
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        region_name="auto",
        config=Config(max_pool_connections=32, retries={"max_attempts": 4, "mode": "standard"}),
    )


def bootstrap_from_r2(client, bucket: str) -> dict[str, dict]:
    """List existing R2 keys + ETags once to avoid re-uploading unchanged files."""
    state: dict[str, dict] = {}
    paginator = client.get_paginator("list_objects_v2")
    pages = 0
    for page in paginator.paginate(Bucket=bucket):
        pages += 1
        for obj in page.get("Contents", []):
            key = obj["Key"]
            etag = (obj.get("ETag") or "").strip('"')
            # Multipart ETags contain '-' and won't match single-file MD5.
            if etag and "-" not in etag:
                state[key] = {"md5": etag}
    print(f"r2 sync: bootstrapped {len(state)} existing keys from R2 ({pages} list call(s))", flush=True)
    return state


def load_state(state_file: Path, client, bucket: str, refresh_remote: bool) -> dict[str, dict]:
    if not refresh_remote and state_file.is_file():
        try:
            data = json.loads(state_file.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception as exc:
            print(f"r2 sync: ignoring corrupt state file {state_file}: {exc}", file=sys.stderr)
    return bootstrap_from_r2(client, bucket)


def save_state(state_file: Path, state: dict[str, dict]) -> None:
    state_file.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(state_file.parent), prefix=".r2-state-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(state, f, separators=(",", ":"))
        os.replace(tmp_name, state_file)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def needs_upload(prev: dict | None, target: dict) -> bool:
    if not prev:
        return True
    if prev.get("md5") != target["md5"]:
        return True
    # Bootstrapped entries only have md5; once we record metadata, also detect metadata changes.
    if "content_type" in prev and prev.get("content_type") != target["content_type"]:
        return True
    if "cache_control" in prev and prev.get("cache_control") != target["cache_control"]:
        return True
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Diff-based Cloudflare R2 deployer")
    parser.add_argument("--dist", required=True, help="Path to built dist/ directory")
    parser.add_argument("--bucket", required=True, help="R2 bucket name")
    parser.add_argument("--endpoint", required=True, help="R2 S3 endpoint URL")
    parser.add_argument("--state-file", required=True, help="Local JSON hash manifest path")
    parser.add_argument("--site-url", default="https://openpaths.io", help="Primary site URL")
    parser.add_argument("--static-url", default="https://openpathsstatic.openpaths.io", help="R2 static URL")
    parser.add_argument("--changed-urls-out", default="", help="File to write changed URLs (one per line)")
    parser.add_argument("--workers", type=int, default=16, help="Parallel upload workers")
    parser.add_argument("--refresh-remote", action="store_true", help="Re-bootstrap state from R2 ListObjectsV2")
    parser.add_argument("--dry-run", action="store_true", help="Show what would upload without writing to R2")
    args = parser.parse_args()

    dist_dir = Path(args.dist)
    state_file = Path(args.state_file)
    site_url = args.site_url.rstrip("/")
    static_url = args.static_url.rstrip("/")

    client = make_s3_client(args.endpoint)
    state = load_state(state_file, client, args.bucket, args.refresh_remote)
    targets = collect_targets(dist_dir)

    to_upload: list[tuple[str, dict]] = []
    skipped = 0
    for key, target in targets.items():
        if needs_upload(state.get(key), target):
            to_upload.append((key, target))
        else:
            skipped += 1
            # Backfill metadata on bootstrapped entries without re-uploading.
            if "content_type" not in state.get(key, {}):
                state[key] = {
                    "md5": target["md5"],
                    "content_type": target["content_type"],
                    "cache_control": target["cache_control"],
                }

    print(
        f"r2 sync: {len(to_upload)} to upload, {skipped} unchanged (0 R2 ops for skipped)",
        flush=True,
    )

    changed_urls: set[str] = set()
    errors: list[tuple[str, Exception]] = []

    def upload_one(item: tuple[str, dict]) -> tuple[str, dict]:
        key, target = item
        extra: dict[str, str] = {"ContentType": target["content_type"]}
        if target["cache_control"]:
            extra["CacheControl"] = target["cache_control"]
        if not args.dry_run:
            with target["path"].open("rb") as f:
                client.put_object(Bucket=args.bucket, Key=key, Body=f, **extra)
        return key, target

    if to_upload:
        with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
            futs = [pool.submit(upload_one, item) for item in to_upload]
            for fut in concurrent.futures.as_completed(futs):
                try:
                    key, target = fut.result()
                except Exception as exc:
                    errors.append(("upload", exc))
                    continue
                state[key] = {
                    "md5": target["md5"],
                    "content_type": target["content_type"],
                    "cache_control": target["cache_control"],
                }
                changed_urls.add(f"{static_url}/{key}")
                site_path = target["site_path"]
                if not key.startswith("prerender-routes/"):
                    changed_urls.add(f"{site_url}{site_path}")
                if key == "index.html":
                    changed_urls.add(f"{site_url}/")
                    changed_urls.add(f"{static_url}/")

    if not args.dry_run:
        save_state(state_file, state)

    if errors:
        for _, exc in errors[:10]:
            print(f"r2 sync ERROR: {exc}", file=sys.stderr)
        print(f"r2 sync: {len(errors)} upload(s) failed (progress saved)", file=sys.stderr)
        return 1

    if args.changed_urls_out:
        Path(args.changed_urls_out).write_text(
            "\n".join(sorted(changed_urls)) + ("\n" if changed_urls else ""),
            encoding="utf-8",
        )

    print(
        f"r2 sync: uploaded {len(to_upload)}, skipped {skipped}, changed URLs: {len(changed_urls)}",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
