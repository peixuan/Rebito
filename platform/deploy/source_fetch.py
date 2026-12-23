"""Recover exact Git objects across timer ticks during a transport outage."""

from datetime import datetime, timezone
import gzip
import http.client
import io
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import tarfile
import tempfile

from check_release import next_release


MAIN = "refs/heads/main"
COMMITS_PER_POLL = 8
MAX_ARCHIVE = 16 * 1024 * 1024
MAX_TREE = 64 * 1024 * 1024
DISK_RESERVE = 3 * 1024 ** 3


class GitError(RuntimeError):
    """Local object or repository failure, distinct from a transport outage."""


def fetch_origin(source):
    """Return False only for a timeout or a recognized connectivity failure."""
    command = ["git", "--git-dir", str(source), "fetch", "--no-tags",
               "origin", f"{MAIN}:{MAIN}"]
    with subprocess.Popen(command, stderr=subprocess.PIPE, stdout=subprocess.DEVNULL,
                          start_new_session=True,
                          env={**os.environ, "LC_ALL": "C", "GIT_TERMINAL_PROMPT": "0"}) as child:
        try:
            _, error = child.communicate(timeout=45)
        except subprocess.TimeoutExpired:
            # The Linux service also needs to stop Git's HTTPS transport helper.
            os.killpg(child.pid, signal.SIGKILL)
            child.communicate()
            return False
        if child.returncode == 0:
            return True
        transient = (b"Failed to connect to ", b"Could not resolve host:",
                     b"Connection timed out", b"Operation timed out", b"Connection reset by peer")
        if any(reason in error for reason in transient):
            return False
        raise RuntimeError(f"Git fetch failed ({child.returncode})")


def download(host, path, limit, accept, *, prefix=False):
    """Use verified HTTPS with no redirects, credentials or third-party mirrors."""
    connection = http.client.HTTPSConnection(host, timeout=20)
    try:
        connection.request("GET", path, headers={"User-Agent": "Rebito-CD", "Accept": accept})
        with connection.getresponse() as response:
            if response.status != 200:
                raise RuntimeError(f"{host} returned HTTP {response.status}")
            data = response.read(limit if prefix else limit + 1)
            if len(data) > limit:
                raise ValueError("Oversized release response")
            return data
    finally:
        connection.close()


def git(directory, *args, data=None, cwd=None):
    result = subprocess.run(["git", "--git-dir", str(directory), *args], input=data,
                            cwd=cwd, capture_output=True, timeout=60)
    if result.returncode:
        raise GitError(f"Git {args[0]} failed ({result.returncode})")
    return result.stdout.strip()


def commit_bytes(repository, sha):
    """GitHub normalizes dates to UTC. The patch header preserves the author's offset."""
    root = f"/repos/{repository}"
    meta = json.loads(download("api.github.com", f"{root}/git/commits/{sha}",
                               128 * 1024, "application/vnd.github+json"))
    if meta["sha"] != sha or len(meta["parents"]) != 1:
        raise ValueError("Expected the exact single-parent commit")
    parent = meta["parents"][0]["sha"]
    tree = meta["tree"]["sha"]
    if not all(re.fullmatch("[0-9a-f]{40}", value) for value in (parent, tree)):
        raise ValueError("Invalid Git object ID")
    if meta["verification"]["reason"] != "unsigned":
        raise ValueError("Signed commits require native Git transport")
    patch = download("api.github.com", f"{root}/commits/{sha}", 8192,
                     "application/vnd.github.patch", prefix=True)
    match = re.search(rb"^Date: [^\r\n]* ([+-]\d{4})\r?$", patch.split(b"\n\n", 1)[0], re.M)
    if not match or not patch.startswith(f"From {sha} ".encode()):
        raise ValueError("Missing original Git date")
    offset = match[1].decode()
    lines = [f"tree {tree}", f"parent {parent}"]
    for field in ("author", "committer"):
        person = meta[field]
        utc = datetime.strptime(person["date"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        lines.append(f"{field} {person['name']} <{person['email']}> {int(utc.timestamp())} {offset}")
    lines.extend(["", meta["message"]])
    if any(re.search(r"[\r\n\0]", line) for line in lines):
        raise ValueError("Expected single-line commit fields")
    return parent, tree, ("\n".join(lines) + "\n").encode()


def archive_files(raw, repository, sha):
    """Yield bounded regular files. No archive path is ever extracted to disk."""
    prefix = f"{repository.split('/')[1]}-{sha}/"
    seen = set()
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as archive:
        if archive.pax_headers.get("comment") != sha:
            raise ValueError("Archive revision mismatch")
        for number, item in enumerate(archive):
            if number >= 8192:
                raise ValueError("Too many source entries")
            if item.isdir():
                continue
            name = item.name.removeprefix(prefix)
            if (not item.name.startswith(prefix) or name in seen or not item.isreg()
                    or item.sparse is not None or not 0 <= item.size <= MAX_TREE
                    or any(part.lower() in ("", ".", "..", ".git") for part in name.split("/"))
                    or re.search(r"[\x00-\x1f\\:]", name)):
                raise ValueError("Unsafe or duplicate source entry")
            seen.add(name)
            mode = b"100755" if item.mode & 0o100 else b"100644"
            content = archive.extractfile(item).read()
            # git archive exports our .gitattributes CRLF scripts from LF blobs.
            if name.lower().endswith((".bat", ".cmd")):
                content = content.replace(b"\r\n", b"\n")
            yield mode, name.encode(), content


def import_tree(stage, repository, sha):
    payload = download("codeload.github.com", f"/{repository}/tar.gz/{sha}",
                       MAX_ARCHIVE, "application/octet-stream")
    with gzip.GzipFile(fileobj=io.BytesIO(payload)) as compressed:
        raw = compressed.read(MAX_TREE + 1)
    if len(raw) > MAX_TREE:
        raise ValueError("Oversized expanded source archive")
    # Hash in one Git process, without interpreting filenames or content filters.
    entries = []
    with tempfile.TemporaryDirectory(dir=stage, prefix="scratch-") as scratch:
        for mode, name, content in archive_files(raw, repository, sha):
            (Path(scratch) / str(len(entries))).write_bytes(content)
            entries.append((mode, name))
        paths = b"".join(f"{i}\n".encode() for i in range(len(entries)))
        blobs = git(stage, "hash-object", "-w", "--no-filters", "--stdin-paths",
                    data=paths, cwd=scratch).splitlines()
    if not entries or len(blobs) != len(entries):
        raise ValueError("Incomplete source archive")
    index = b"".join(mode + b" " + blob + b"\t" + name + b"\0"
                     for (mode, name), blob in zip(entries, blobs))
    git(stage, "read-tree", "--empty")
    git(stage, "update-index", "-z", "--index-info", data=index)
    return git(stage, "write-tree").decode()


def discard_stage(stage):
    """Only the locked deployer owns this private, disposable object cache."""
    if not stage.exists():
        return
    if os.name == "nt":
        # TemporaryDirectory handles Git's read-only loose objects on Windows.
        with tempfile.TemporaryDirectory(dir=stage.parent) as directory:
            stage.rename(Path(directory) / stage.name)
    else:
        shutil.rmtree(stage)


def resume_ranges(stage, source, base):
    """Map each verified tip to its first missing parent, scoped to a local base."""
    if stage.is_symlink():
        raise ValueError("Unexpected source recovery symlink")
    if stage.exists() and os.name == "posix":
        info = stage.stat()
        if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
            raise ValueError("Expected a private source recovery directory")
    checkpoint = stage / "progress"
    if checkpoint.is_file():
        fields = checkpoint.read_bytes().split()
        # The original three-field checkpoint is a single range.
        if (len(fields) >= 3 and len(fields) % 2 == 1 and fields[0] == base.encode()
                and all(re.fullmatch(rb"[0-9a-f]{40}", field) for field in fields)):
            # Only the locked deployer can be using this scratch space.
            for scratch in stage.glob("scratch-*"):
                shutil.rmtree(scratch)
            for name in ("index", "index.lock", "refs/heads/main.lock"):
                (stage / name).unlink(missing_ok=True)
            return {tip.decode(): parent.decode()
                    for tip, parent in zip(fields[1::2], fields[2::2])}
    discard_stage(stage)
    stage.mkdir(mode=0o700)
    git(stage, "init", "--bare", "--quiet")
    objects = (source.resolve() / "objects").as_posix()
    (stage / "objects/info/alternates").write_bytes(os.fsencode(objects) + b"\n")
    return {}


def recover_batch(stage, repository, sha, base, ranges):
    """Follow immutable parent links. Cache hits do not consume the download budget."""
    cursor = ranges.pop(sha, sha)
    for _ in range(COMMITS_PER_POLL):
        if cursor == base:
            break
        if shutil.disk_usage(stage).free < DISK_RESERVE + 3 * MAX_TREE:
            raise RuntimeError("Insufficient space for source recovery")
        parent, tree, raw = commit_bytes(repository, cursor)
        # Exact object equality also rejects metadata GitHub cannot round-trip.
        if git(stage, "hash-object", "-t", "commit", "-w", "--stdin", data=raw).decode() != cursor:
            raise ValueError("Commit metadata does not reproduce the admitted Git ID")
        if import_tree(stage, repository, cursor) != tree:
            raise ValueError("Source tree differs from the Git commit")
        # A newer tip can meet one or more batches interrupted by later pushes.
        # Only an exact parent ID can bridge a gap. Verification below still
        # covers the complete chain, including all reused objects.
        cursor = parent
        while cursor in ranges:
            cursor = ranges.pop(cursor)
        pending = stage / "progress.tmp"
        other = "".join(f"{tip} {missing}\n" for tip, missing in ranges.items())
        pending.write_bytes(f"{base} {sha} {cursor}\n{other}".encode())
        pending.replace(stage / "progress")
    return cursor == base


def verify_stage(stage, base, sha):
    """Prove the complete chain again, including objects from previous processes."""
    git(stage, "fsck", "--full", "--strict", "--no-dangling", sha)
    git(stage, "merge-base", "--is-ancestor", base, sha)
    if git(stage, "rev-list", "--count", "--merges", f"{base}..{sha}") != b"0":
        raise ValueError("Expected a linear release")
    size = sum(path.stat().st_size for path in (stage / "objects").glob("??/*"))
    if shutil.disk_usage(stage).free < DISK_RESERVE + size:
        raise RuntimeError("Insufficient space to import recovered Git objects")
    git(stage, "update-ref", MAIN, sha)


def fetch_release(source, repository, sha, current):
    """Return False while recovery needs another poll. Never publish a prefix."""
    stage = source / "rebito-recovery.git"
    if fetch_origin(source):
        discard_stage(stage)
        return True
    print("Git transport unavailable; checking GitHub archive recovery", flush=True)
    if next_release(repository, current) != sha:
        raise ValueError("Release admission changed before recovery")
    base = git(source, "rev-parse", MAIN).decode()
    if base == sha:
        discard_stage(stage)
        return True
    ranges = resume_ranges(stage, source, base)
    try:
        if not recover_batch(stage, repository, sha, base, ranges):
            print("Source recovery will resume on the next poll for " + sha, flush=True)
            return False
        verify_stage(stage, base, sha)
    except (ValueError, GitError):
        discard_stage(stage)
        raise
    if next_release(repository, current) != sha or git(source, "rev-parse", MAIN).decode() != base:
        raise ValueError("Release changed during recovery")
    git(source, "-c", "fetch.fsckObjects=true", "fetch", "--no-tags", str(stage),
        f"{MAIN}:{MAIN}")
    discard_stage(stage)
    print("Verified GitHub archive recovery for " + sha, flush=True)
    return True
