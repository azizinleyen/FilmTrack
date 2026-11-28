"""Small, transactional JSON storage without read-time migrations.

The lock covers the entire read/modify/write operation. Every writer must use
this module and the same lock directory; readers need no lock because a complete
temporary file is atomically moved into place. No reads create files or folders.
"""

import errno
import json
import math
import os
from pathlib import Path
import re
import stat
import tempfile
import threading
import time
from contextlib import contextmanager

if os.name == "nt":
    import msvcrt
else:
    import fcntl


class StorageError(Exception):
    """Data could not be read, validated, locked, or safely saved."""


_USERNAME = re.compile(r"[a-z0-9_-]+", re.ASCII)
_THREAD_LOCKS = {}
_THREAD_LOCKS_GUARD = threading.Lock()
_HELD_LOCKS = threading.local()


def _thread_lock(key):
    with _THREAD_LOCKS_GUARD:
        return _THREAD_LOCKS.setdefault(key, threading.RLock())


def _reject_json_constant(_value):
    raise ValueError("Non-finite numbers are not valid JSON")


class JsonStore:
    """Read or transactionally update existing users and media JSON files.

    An update callback mutates its dict/list argument and may return any result.
    That result is returned after a successful save. A callback exception aborts
    the update and propagates unchanged. An unchanged value is never rewritten.
    """

    def __init__(self, data_dir, lock_dir=None, lock_timeout=10.0):
        self.data_dir = Path(data_dir).resolve()
        self.lock_dir = (
            Path(lock_dir).resolve() if lock_dir is not None
            else self.data_dir / ".locks"
        )
        self.lock_timeout = float(lock_timeout)
        if not math.isfinite(self.lock_timeout) or self.lock_timeout < 0:
            raise ValueError("lock_timeout must be a finite nonnegative number")

    def load_users(self):
        return self._load(self._data_path("users.json"), dict, self._validate_users)

    def update_users(self, callback):
        return self._update(
            self._data_path("users.json"), dict, self._validate_users, callback
        )

    def load_media(self, username, media_type="movies"):
        return self._load(self._media_path(username, media_type), list, self._validate_media)

    def update_media(self, username, media_type, callback):
        return self._update(
            self._media_path(username, media_type), list, self._validate_media, callback
        )

    def load_meta(self, username):
        return self._load(self._meta_path(username), lambda: {"goals": {}}, self._validate_meta)

    def update_meta(self, username, callback):
        return self._update(
            self._meta_path(username), lambda: {"goals": {}}, self._validate_meta, callback
        )

    VALID_MEDIA_TYPES = ("movies", "series", "wishlist_movies", "wishlist_series")

    def _media_path(self, username, media_type):
        if not isinstance(username, str) or not _USERNAME.fullmatch(username):
            raise StorageError("Invalid storage username")
        if media_type not in self.VALID_MEDIA_TYPES:
            raise StorageError("Invalid media type")
        return self._data_path(f"{username}_{media_type}.json")

    def _meta_path(self, username):
        if not isinstance(username, str) or not _USERNAME.fullmatch(username):
            raise StorageError("Invalid storage username")
        return self._data_path(f"{username}_meta.json")

    def _data_path(self, filename):
        path = self.data_dir / filename
        try:
            # Reject an existing symlink that would read another directory.
            path.resolve().relative_to(self.data_dir)
        except (OSError, RuntimeError, ValueError) as exc:
            raise StorageError("Storage path is outside the data directory") from exc
        return path

    @staticmethod
    def _validate_users(users):
        if not isinstance(users, dict):
            raise StorageError("Invalid users data: expected an object")
        for entry in users.values():
            if not isinstance(entry, dict) or not isinstance(entry.get("password"), str):
                raise StorageError("Invalid users data: expected a password string")

    @staticmethod
    def _validate_media(items):
        if not isinstance(items, list):
            raise StorageError("Invalid media data: expected a list")
        for item in items:
            if not isinstance(item, dict):
                raise StorageError("Invalid media data: expected an object for each item")
            imdb_id = item.get("imdbID")
            if not isinstance(imdb_id, str) or not imdb_id.strip():
                raise StorageError("Invalid media data: expected a nonempty IMDb ID")

    @staticmethod
    def _validate_meta(meta):
        if not isinstance(meta, dict):
            raise StorageError("Invalid meta data: expected an object")
        goals = meta.get("goals", {})
        if not isinstance(goals, dict):
            raise StorageError("Invalid meta data: goals must be an object")
        for year_key, entry in goals.items():
            if not isinstance(year_key, str) or not isinstance(entry, dict):
                raise StorageError("Invalid meta data: invalid goal entry")

    def _load(self, path, default_factory, validate):
        try:
            with path.open("r", encoding="utf-8") as source:
                data = json.load(source, parse_constant=_reject_json_constant)
        except FileNotFoundError:
            return default_factory()
        except (OSError, UnicodeError, ValueError, RecursionError) as exc:
            # Do not include raw data, JSON excerpts, or password values in errors.
            raise StorageError(f"Unable to read storage file: {path.name}") from exc
        validate(data)
        return data

    @staticmethod
    def _encode(data):
        try:
            return json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False)
        except (TypeError, ValueError, OverflowError, RecursionError) as exc:
            raise StorageError("Updated data is not valid JSON") from exc

    def _update(self, path, default_factory, validate, callback):
        with self._locked(path):
            # Re-check after acquiring the lock in case a path changed while waiting.
            path = self._data_path(path.name)
            data = self._load(path, default_factory, validate)
            original = self._encode(data)
            result = callback(data)
            validate(data)
            encoded = self._encode(data)
            if encoded != original:
                self._atomic_write(path, encoded)
            return result

    @contextmanager
    def _locked(self, path):
        lock_path = self.lock_dir / f"{path.name}.lock"
        key = os.path.normcase(str(lock_path))
        held = getattr(_HELD_LOCKS, "paths", None)
        if held is None:
            held = _HELD_LOCKS.paths = set()
        if key in held:
            raise StorageError("Nested updates of the same storage file are not supported")
        deadline = time.monotonic() + self.lock_timeout
        local_lock = _thread_lock(key)
        if not local_lock.acquire(timeout=self.lock_timeout):
            raise StorageError("Storage is busy; please retry")
        lock_file = None
        acquired = False
        try:
            try:
                self.lock_dir.mkdir(parents=True, exist_ok=True)
                lock_file = lock_path.open("a+b")
                if os.name == "nt":
                    # msvcrt locks bytes, so ensure byte zero exists in the file.
                    lock_file.seek(0, os.SEEK_END)
                    if lock_file.tell() == 0:
                        lock_file.write(b"\0")
                        lock_file.flush()
                while True:
                    try:
                        lock_file.seek(0)
                        if os.name == "nt":
                            msvcrt.locking(lock_file.fileno(), msvcrt.LK_NBLCK, 1)
                        else:
                            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                        acquired = True
                        break
                    except OSError as exc:
                        if exc.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                            raise
                        remaining = deadline - time.monotonic()
                        if remaining <= 0:
                            raise StorageError("Storage is busy; please retry") from exc
                        time.sleep(min(0.025, remaining))
            except OSError as exc:
                raise StorageError("Unable to acquire the storage lock") from exc
            held.add(key)
            yield
        finally:
            held.discard(key)
            if lock_file is not None:
                try:
                    if acquired:
                        lock_file.seek(0)
                        if os.name == "nt":
                            msvcrt.locking(lock_file.fileno(), msvcrt.LK_UNLCK, 1)
                        else:
                            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
                except OSError:
                    # Closing the handle also releases its operating-system lock.
                    pass
                finally:
                    try:
                        lock_file.close()
                    except OSError:
                        pass
            local_lock.release()

    def _atomic_write(self, path, encoded):
        temporary_path = None
        try:
            self.data_dir.mkdir(parents=True, exist_ok=True)
            try:
                permissions = stat.S_IMODE(path.stat().st_mode)
            except FileNotFoundError:
                permissions = None
            descriptor, temporary_path = tempfile.mkstemp(
                prefix=f".{path.name}.", suffix=".tmp", dir=str(self.data_dir)
            )
            with os.fdopen(descriptor, "w", encoding="utf-8", newline="") as temporary:
                temporary.write(encoded)
                temporary.flush()
                os.fsync(temporary.fileno())
            if permissions is not None:
                os.chmod(temporary_path, permissions)
            os.replace(temporary_path, path)
            temporary_path = None
            self._sync_directory()
        except (OSError, UnicodeError) as exc:
            raise StorageError(f"Unable to safely save storage file: {path.name}") from exc
        finally:
            if temporary_path is not None:
                try:
                    os.unlink(temporary_path)
                except OSError:
                    pass

    def _sync_directory(self):
        # Some filesystems/platforms cannot fsync a directory. The file has
        # already been atomically replaced; do not report it as a failed save.
        if os.name == "nt" or not hasattr(os, "O_DIRECTORY"):
            return
        try:
            descriptor = os.open(self.data_dir, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(descriptor)
            finally:
                os.close(descriptor)
        except OSError:
            pass
