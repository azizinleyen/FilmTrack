"""Read optional local API credentials without modifying users or session settings."""
from pathlib import Path
import re

_ALLOWED = {
    "OMDB_API_KEY", "TMDB_API_READ_ACCESS_TOKEN", "TMDB_READ_ACCESS_TOKEN", "TMDB_API_KEY",
}
_MAX_BYTES = 65536


class SettingsError(Exception):
    """Configuration could not be read safely; never embeds its contents."""


def load_local_settings(environ, path):
    """Add configured API keys to environ; existing nonempty values always win."""
    try:
        with Path(path).open("rb") as source:
            raw = source.read(_MAX_BYTES + 1)
    except FileNotFoundError:
        return None
    except OSError:
        raise SettingsError("API yapılandırması okunamadı.") from None
    if len(raw) > _MAX_BYTES:
        raise SettingsError("API yapılandırması çok büyük.")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeError:
        raise SettingsError("API yapılandırmasının metin biçimi geçersiz.") from None
    values = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            raise SettingsError("API yapılandırmasının satır biçimi geçersiz.")
        name, value = line.split("=", 1)
        name, value = name.strip(), value.strip()
        if not re.fullmatch(r"[A-Z][A-Z0-9_]*", name) or name not in _ALLOWED:
            raise SettingsError("API yapılandırmasında desteklenmeyen bir ayar var.")
        if name in values:
            raise SettingsError("API yapılandırmasında tekrarlanan bir ayar var.")
        if value.startswith(("'", '"')):
            if len(value) < 2 or value[-1] != value[0]:
                raise SettingsError("API yapılandırmasında kapanmamış bir değer var.")
            value = value[1:-1]
        if "\x00" in value:
            raise SettingsError("API yapılandırmasında geçersiz bir karakter var.")
        values[name] = value
    for name, value in values.items():
        if value and not environ.get(name):
            environ[name] = value
    return None

