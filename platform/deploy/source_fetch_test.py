"""Exercise archive recovery with real Git objects and synthetic GitHub responses."""

import gzip
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import source_fetch as fetch
from deploy import Host, deploy_admitted


REPO = "owner/Rebito"
BLOB = b"echo hello\n"
PATH = "examples/start.bat"
DATE = "2026-12-01T00:00:00Z"
PERSON = {"name": "Fixture", "email": "fixture@example.test", "date": DATE}


def archive(sha, files):
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w", pax_headers={"comment": sha}) as tar:
        root = tarfile.TarInfo(f"Rebito-{sha}")
        root.type = tarfile.DIRTYPE
        tar.addfile(root)
        for name, mode, data in files:
            item = tarfile.TarInfo(f"Rebito-{sha}/{name}")
            item.mode = mode
            if data is None:
                item.type = tarfile.SYMTYPE
                item.linkname = "other"
                tar.addfile(item)
            else:
                item.size = len(data)
                tar.addfile(item, io.BytesIO(data))
    return gzip.compress(raw.getvalue())


class SourceTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.source = Path(folder.name) / "source.git"
        self.stage = self.source / "rebito-recovery.git"
        fetch.git(self.source, "init", "--bare", "--quiet")
        tree = fetch.git(self.source, "mktree", data=b"").decode()
        self.base = self.commit(tree, "", "base", write=True)
        fetch.git(self.source, "update-ref", fetch.MAIN, self.base)

    def commit(self, tree, parent, title, *, write=False):
        identity = "Fixture <fixture@example.test> 1796083200 +0800"
        raw = f"tree {tree}\n"
        if parent:
            raw += f"parent {parent}\n"
        raw += f"author {identity}\ncommitter {identity}\n\n{title}\n"
        args = ["-w"] if write else []
        return fetch.git(self.source, "hash-object", *args, "-t", "commit",
                         "--stdin", data=raw.encode()).decode()

    def release(self, count=2, prefix="commit"):
        blob = fetch.git(self.source, "hash-object", "--stdin", data=BLOB)
        subtree = fetch.git(self.source, "hash-object", "-t", "tree", "--stdin",
                            data=b"100755 start.bat\0" + bytes.fromhex(blob.decode()))
        tree = fetch.git(self.source, "hash-object", "-t", "tree", "--stdin",
                         data=b"40000 examples\0" + bytes.fromhex(subtree.decode())).decode()
        self.responses = {}
        parent = self.base
        self.history = []
        for number in range(count):
            title = f"{prefix} {number}"
            sha = self.commit(tree, parent, title)
            self.history.append(sha)
            self.responses[f"/repos/{REPO}/git/commits/{sha}"] = json.dumps({
                "sha": sha, "tree": {"sha": tree}, "parents": [{"sha": parent}],
                "verification": {"reason": "unsigned"}, "message": title,
                "author": PERSON, "committer": PERSON,
            }).encode()
            self.responses[f"/repos/{REPO}/commits/{sha}"] = (
                f"From {sha} Mon Sep 17 00:00:00 2001\nDate: Tue, 1 Dec 2026 08:00:00 +0800\n\n"
            ).encode()
            self.responses[f"/{REPO}/tar.gz/{sha}"] = archive(sha, [(PATH, 0o755, b"echo hello\r\n")])
            parent = sha
        return parent

    def recover(self, sha, *, admission=None):
        self.archives = []

        def download(host, path, *_args, **_options):
            expected = "api.github.com" if path.startswith("/repos/") else "codeload.github.com"
            self.assertEqual(host, expected)
            if host == "codeload.github.com":
                self.archives.append(path.split("/")[-1])
            result = self.responses[path]
            if isinstance(result, Exception):
                raise result
            return result

        with patch("source_fetch.fetch_origin", return_value=False), \
                patch("source_fetch.next_release", return_value=sha, side_effect=admission), \
                patch("source_fetch.download", side_effect=download):
            return fetch.fetch_release(self.source, REPO, sha, self.base)

    def test_recovers_two_exact_commits_and_executable_mode(self):
        tip = self.release()
        self.recover(tip)
        self.assertEqual(fetch.git(self.source, "rev-parse", fetch.MAIN).decode(), tip)
        self.assertEqual(fetch.git(self.source, "rev-parse", tip + "^^").decode(), self.base)
        self.assertIn(b"100755 blob", fetch.git(self.source, "ls-tree", tip, PATH))
        self.assertEqual(fetch.git(self.source, "show", tip + ":" + PATH) + b"\n", BLOB)
        fetch.git(self.source, "fsck", "--full")

    def test_rejects_altered_bytes_modes_and_entries_without_importing_commits(self):
        tip = self.release()
        for files in [[(PATH, 0o755, b"altered")], [(PATH, 0o644, BLOB)],
                      [(PATH, 0o755, BLOB)] * 2, [("../escape", 0o644, BLOB)],
                      [(PATH, 0o755, None)], []]:
            self.responses[f"/{REPO}/tar.gz/{tip}"] = archive(tip, files)
            with self.subTest(files=files), self.assertRaises(ValueError):
                self.recover(tip)
            self.assertEqual(fetch.git(self.source, "rev-parse", fetch.MAIN).decode(), self.base)
            with self.assertRaises(RuntimeError):
                fetch.git(self.source, "cat-file", "-e", tip)

    def test_metadata_and_archive_must_match_the_commit(self):
        tip = self.release()
        url = f"/repos/{REPO}/git/commits/{tip}"
        meta = json.loads(self.responses[url])
        for change in ({"sha": self.base}, {"message": "changed"}, {"parents": []},
                       {"verification": {"reason": "valid"}}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.responses[url] = json.dumps({**meta, **change}).encode()
                self.recover(tip)
        self.responses[url] = json.dumps(meta).encode()
        self.responses[f"/{REPO}/tar.gz/{tip}"] = archive(self.base, [(PATH, 0o755, BLOB)])
        with self.assertRaisesRegex(ValueError, "revision mismatch"):
            self.recover(tip)

    def test_expansion_limit_fails_closed(self):
        tip = self.release()
        with patch("source_fetch.MAX_TREE", 1024), self.assertRaisesRegex(ValueError, "expanded"):
            self.recover(tip)

    def assert_unpublished(self, tip):
        self.assertEqual(fetch.git(self.source, "rev-parse", fetch.MAIN).decode(), self.base)
        with self.assertRaises(fetch.GitError):
            fetch.git(self.source, "cat-file", "-e", tip)

    def test_long_release_resumes_at_batch_boundaries_and_only_imports_once(self):
        tip = self.release(18)
        remaining = list(reversed(self.history))
        for count in (8, 8, 2):
            self.assertEqual(self.recover(tip), count == 2)
            self.assertEqual(self.archives, remaining[:count])
            del remaining[:count]
            if remaining:
                self.assert_unpublished(tip)
        self.assertFalse(self.stage.exists())
        self.assertEqual(fetch.git(self.source, "rev-parse", fetch.MAIN).decode(), tip)
        self.assertEqual(fetch.git(self.source, "rev-parse", tip + "~18").decode(), self.base)
        fetch.git(self.source, "fsck", "--full")

    def test_advancing_main_catches_up_without_downloading_any_commit_twice(self):
        self.release(21)
        downloaded = []
        for count, ready in [(18, False), (19, False), (20, True), (21, True)]:
            tip = self.history[count - 1]
            self.assertEqual(self.recover(tip), ready)
            self.assertLessEqual(len(self.archives), 8)
            downloaded.extend(self.archives)
            if ready:
                self.assertEqual(fetch.git(self.source, "rev-parse", fetch.MAIN).decode(), tip)
            else:
                self.assert_unpublished(tip)
        self.assertCountEqual(downloaded, self.history)
        fetch.git(self.source, "fsck", "--full", "--strict")

    @patch("source_fetch.COMMITS_PER_POLL", 2)
    def test_pushes_larger_than_one_batch_join_exact_cached_ranges(self):
        self.release(10)
        downloaded = []
        for count in (4, 8, 9, 9, 10):
            self.assertEqual(self.recover(self.history[count - 1]), count == 10)
            downloaded.extend(self.archives)
        self.assertCountEqual(downloaded, self.history)
        self.assertFalse(self.stage.exists())

    def test_moved_head_can_reuse_a_complete_but_unpublished_chain(self):
        tip = self.release(3)
        previous = self.history[1]
        with self.assertRaisesRegex(ValueError, "changed"):
            self.recover(previous, admission=[previous, tip])
        self.assert_unpublished(previous)
        self.assertTrue(self.recover(tip))
        self.assertEqual(self.archives, [tip])

    @patch("source_fetch.COMMITS_PER_POLL", 2)
    def test_reused_range_must_still_pass_full_object_verification(self):
        tip = self.release(4)
        previous = self.history[2]
        self.assertFalse(self.recover(previous))
        obj = self.stage / "objects" / previous[:2] / previous[2:]
        obj.chmod(0o600)
        obj.write_bytes(b"broken")
        with self.assertRaises(fetch.GitError):
            self.recover(tip)
        self.assert_unpublished(tip)
        self.assertFalse(self.stage.exists())

    def test_timeout_and_api_exhaustion_keep_the_last_verified_parent(self):
        tip = self.release(3)
        path = f"/{REPO}/tar.gz/{self.history[1]}"
        original = self.responses[path]
        for error in (TimeoutError(), RuntimeError("api.github.com returned HTTP 403")):
            self.responses[path] = error
            with self.assertRaises(type(error)):
                self.recover(tip)
            self.assert_unpublished(tip)
        self.assertEqual(self.archives, [self.history[1]])
        self.responses[path] = original
        self.assertTrue(self.recover(tip))
        self.assertEqual(self.archives, self.history[1::-1])

    @patch("source_fetch.COMMITS_PER_POLL", 1)
    def test_replaced_tip_starts_fresh_and_revocation_blocks_import(self):
        old = self.release()
        self.assertFalse(self.recover(old))
        tip = self.release(prefix="replacement")
        self.assertFalse(self.recover(tip))
        self.assertEqual(self.archives, [tip])
        with self.assertRaisesRegex(ValueError, "changed"):
            self.recover(tip, admission=[tip, None])
        self.assert_unpublished(old)
        self.assert_unpublished(tip)
        self.assertTrue(self.recover(tip))
        self.assertEqual(self.archives, [])
        with self.assertRaises(fetch.GitError):
            fetch.git(self.source, "cat-file", "-e", old)

    @patch("source_fetch.COMMITS_PER_POLL", 1)
    def test_forged_completion_or_corrupt_cache_never_advances_main(self):
        tip = self.release()
        self.assertFalse(self.recover(tip))
        (self.stage / "progress").write_text(f"{self.base} {tip} {self.base}\n")
        with self.assertRaises(fetch.GitError):
            self.recover(tip)
        self.assert_unpublished(tip)
        self.assertFalse(self.stage.exists())
        self.assertFalse(self.recover(tip))
        obj = self.stage / "objects" / tip[:2] / tip[2:]
        obj.chmod(0o600)
        obj.write_bytes(b"broken")
        with self.assertRaises(fetch.GitError):
            self.recover(tip)
        self.assert_unpublished(tip)
        self.assertFalse(self.stage.exists())

    def test_partial_batch_cannot_start_a_build_or_cutover(self):
        host = Host(REPO)
        host.root = self.source.parent
        with patch.object(host, "load", return_value={"current": self.base}), \
                patch("deploy.fetch_release", return_value=False), \
                patch("deploy.run") as run, patch("deploy.publish") as publish, \
                patch.object(host, "save") as save:
            self.assertFalse(deploy_admitted(host, "b" * 40))
        run.assert_not_called()
        save.assert_not_called()
        publish.assert_not_called()

    def test_native_success_clears_an_interrupted_batch(self):
        tip = self.release()
        with patch("source_fetch.COMMITS_PER_POLL", 1):
            self.assertFalse(self.recover(tip))
        self.assertTrue(self.stage.exists())
        with patch("source_fetch.fetch_origin", return_value=True), \
                patch("source_fetch.download") as download:
            self.assertTrue(fetch.fetch_release(self.source, REPO, tip, self.base))
        download.assert_not_called()
        self.assertFalse(self.stage.exists())

    def test_low_space_and_interrupted_index_are_recoverable(self):
        tip = self.release()
        with patch("source_fetch.COMMITS_PER_POLL", 1):
            self.assertFalse(self.recover(tip))
        (self.stage / "index.lock").touch()
        (self.stage / "scratch-abandoned").mkdir()
        with patch("source_fetch.shutil.disk_usage") as disk:
            disk.return_value.free = fetch.DISK_RESERVE
            with self.assertRaisesRegex(RuntimeError, "space"):
                self.recover(tip)
            self.assertEqual(self.archives, [])
        self.assert_unpublished(tip)
        self.assertFalse((self.stage / "scratch-abandoned").exists())
        self.assertTrue(self.recover(tip))
        self.assertEqual(self.archives, [self.history[0]])

    def test_new_local_base_invalidates_previous_progress_and_requires_ancestry(self):
        tip = self.release()
        with patch("source_fetch.COMMITS_PER_POLL", 1):
            self.assertFalse(self.recover(tip))
        tree = fetch.git(self.source, "rev-parse", self.base + "^{tree}").decode()
        other = self.commit(tree, self.base, "diverged", write=True)
        fetch.git(self.source, "update-ref", fetch.MAIN, other)
        # Even a well-formed checkpoint cannot make two siblings fast-forward.
        with patch("source_fetch.COMMITS_PER_POLL", 2):
            self.assertFalse(self.recover(tip))
        self.assertEqual(self.archives, list(reversed(self.history)))
        (self.stage / "progress").write_text(f"{other} {tip} {other}\n")
        with self.assertRaisesRegex(fetch.GitError, "merge-base"):
            self.recover(tip)
        self.assertEqual(fetch.git(self.source, "rev-parse", fetch.MAIN).decode(), other)
        self.assertFalse(self.stage.exists())

    def test_moved_or_unapproved_main_never_requests_an_archive(self):
        with patch("source_fetch.fetch_origin", return_value=False), \
                patch("source_fetch.next_release", return_value=None), \
                patch("source_fetch.download") as download, self.assertRaisesRegex(ValueError, "admission"):
            fetch.fetch_release(self.source, REPO, "a" * 40, self.base)
        download.assert_not_called()

    def test_native_success_still_requires_the_admitted_main(self):
        host = Host(REPO)
        host.root = self.source.parent
        with patch("source_fetch.fetch_origin", return_value=True), \
                patch("source_fetch.download") as download, self.assertRaisesRegex(ValueError, "Fetched main"):
            host.prepare("a" * 40, self.base)
        download.assert_not_called()

    def test_native_fetch_advances_only_by_fast_forward(self):
        remote = self.source.parent / "upstream.git"
        fetch.git(remote, "init", "--bare", "--quiet")
        fetch.git(remote, "fetch", str(self.source), f"{fetch.MAIN}:{fetch.MAIN}")
        fetch.git(self.source, "remote", "add", "origin", str(remote))
        tree = fetch.git(self.source, "rev-parse", self.base + "^{tree}").decode()
        tip = self.commit(tree, self.base, "next", write=True)
        fetch.git(remote, "fetch", str(self.source), tip)
        fetch.git(remote, "update-ref", fetch.MAIN, tip)
        with patch("source_fetch.next_release") as fallback:
            fetch.fetch_release(self.source, REPO, tip, self.base)
            self.assertEqual(fetch.git(self.source, "rev-parse", fetch.MAIN).decode(), tip)
            fetch.git(remote, "update-ref", fetch.MAIN, self.base)
            with self.assertRaisesRegex(RuntimeError, "Git fetch failed"):
                fetch.fetch_release(self.source, REPO, self.base, tip)
            fallback.assert_not_called()
            self.assertEqual(fetch.git(self.source, "rev-parse", fetch.MAIN).decode(), tip)

    def test_only_connectivity_errors_can_change_transport(self):
        with patch("source_fetch.subprocess.Popen") as popen:
            child = popen.return_value.__enter__.return_value
            child.returncode = 128
            child.communicate.return_value = (None, b"fatal: Failed to connect to github.com")
            self.assertFalse(fetch.fetch_origin(self.source))
            for reason in (b"SSL certificate problem", b"non-fast-forward", b"permission denied"):
                child.communicate.return_value = (None, reason)
                with self.assertRaisesRegex(RuntimeError, "Git fetch failed"):
                    fetch.fetch_origin(self.source)
            with patch("source_fetch.os.killpg", create=True) as kill, \
                    patch("source_fetch.signal.SIGKILL", 9, create=True):
                child.communicate.side_effect = [subprocess.TimeoutExpired("git", 45), (None, b"")]
                self.assertFalse(fetch.fetch_origin(self.source))
                kill.assert_called_once_with(child.pid, 9)

    def test_no_redirects_or_oversized_responses(self):
        with patch("source_fetch.http.client.HTTPSConnection") as connection:
            response = connection.return_value.getresponse.return_value.__enter__.return_value
            response.status = 302
            with self.assertRaises(RuntimeError):
                fetch.download("api.github.com", "/", 4, "application/json")
            response.read.assert_not_called()
            response.status = 200
            response.read.return_value = b"12345"
            with self.assertRaises(ValueError):
                fetch.download("api.github.com", "/", 4, "application/json")
            response.read.assert_called_once_with(5)
