"""Recover the exact Git objects for a short, linear release after a transport outage."""

from datetime import datetime, timezone
import gzip
import http.client
import io
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import tarfile
import tempfile

from check_release import next_release


MAIN = "refs/heads/main"
MAX_COMMITS = 8
MAX_ARCHIVE = 16 * 1024 * 1024
MAX_TREE = 64 * 1024 * 1024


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
        raise RuntimeError(f"Git {args[0]} failed ({result.returncode})")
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
    with tempfile.TemporaryDirectory(dir=stage.parent) as scratch:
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


def recover_objects(stage, repository, sha, base):
    pending = []
    cursor = sha
    while cursor != base:
        if len(pending) >= MAX_COMMITS:
            raise ValueError("Release exceeds the archive recovery window")
        parent, tree, raw = commit_bytes(repository, cursor)
        # Exact object equality also rejects metadata GitHub cannot round-trip.
        if git(stage, "hash-object", "-t", "commit", "-w", "--stdin", data=raw).decode() != cursor:
            raise ValueError("Commit metadata does not reproduce the admitted Git ID")
        pending.append((cursor, tree))
        cursor = parent
    for commit, expected in reversed(pending):
        if import_tree(stage, repository, commit) != expected:
            raise ValueError("Source tree differs from the Git commit")
    git(stage, "update-ref", MAIN, sha)


def fetch_release(source, repository, sha, current):
    """Keep native Git's fast-forward rule and the deployer's normal worktree checks."""
    if fetch_origin(source):
        return
    print("Git transport unavailable; checking GitHub archive recovery", flush=True)
    if next_release(repository, current) != sha:
        raise ValueError("Release admission changed before recovery")
    base = git(source, "rev-parse", MAIN).decode()
    if base == sha:
        return
    with tempfile.TemporaryDirectory(prefix="rebito-source-") as directory:
        stage = Path(directory) / "staging.git"
        git(stage, "init", "--bare", "--quiet")
        objects = (source.resolve() / "objects").as_posix()
        (stage / "objects/info/alternates").write_bytes(os.fsencode(objects) + b"\n")
        recover_objects(stage, repository, sha, base)
        git(source, "-c", "fetch.fsckObjects=true", "fetch", "--no-tags", str(stage),
            f"{MAIN}:{MAIN}")
    print("Verified GitHub archive recovery for " + sha, flush=True)
