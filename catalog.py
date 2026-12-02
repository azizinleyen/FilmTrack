"""Public movie metadata clients. Credentials never leave the server."""
from collections import OrderedDict
from copy import deepcopy
import random
import re
import threading
import time
import unicodedata
from urllib.parse import urlsplit

import requests

IMDB_ID = re.compile(r"tt\d{7,12}\Z")
MAX_JSON_BYTES = 2 * 1024 * 1024

# Canonical Turkish genre mapping (merges OMDb/IMDb English genres and TMDB tr-TR variants).
_GENRE_MAP_RAW = {
    # Action / Adventure
    "action": ("Aksiyon",),
    "aksiyon": ("Aksiyon",),
    "adventure": ("Macera",),
    "macera": ("Macera",),
    "action & adventure": ("Aksiyon", "Macera"),
    "action and adventure": ("Aksiyon", "Macera"),
    "aksiyon & macera": ("Aksiyon", "Macera"),
    "aksiyon ve macera": ("Aksiyon", "Macera"),
    # Animation
    "animation": ("Animasyon",),
    "animasyon": ("Animasyon",),
    # Biography
    "biography": ("Biyografi",),
    "biyografi": ("Biyografi",),
    # Comedy
    "comedy": ("Komedi",),
    "komedi": ("Komedi",),
    # Crime
    "crime": ("Suç",),
    "suç": ("Suç",),
    "suc": ("Suç",),
    # Documentary
    "documentary": ("Belgesel",),
    "belgesel": ("Belgesel",),
    # Drama
    "drama": ("Dram",),
    "dram": ("Dram",),
    # Family / Kids
    "family": ("Aile",),
    "aile": ("Aile",),
    "kids": ("Çocuk",),
    "çocuk": ("Çocuk",),
    "çocuklar": ("Çocuk",),
    # Fantasy & Sci-Fi
    "fantasy": ("Fantastik",),
    "fantastik": ("Fantastik",),
    "fantazi": ("Fantastik",),
    "sci-fi": ("Bilim Kurgu",),
    "sci fi": ("Bilim Kurgu",),
    "scifi": ("Bilim Kurgu",),
    "science fiction": ("Bilim Kurgu",),
    "bilim-kurgu": ("Bilim Kurgu",),
    "bilim kurgu": ("Bilim Kurgu",),
    "sci-fi & fantasy": ("Bilim Kurgu", "Fantastik"),
    "sci-fi and fantasy": ("Bilim Kurgu", "Fantastik"),
    "bilim kurgu & fantazi": ("Bilim Kurgu", "Fantastik"),
    "bilim-kurgu & fantazi": ("Bilim Kurgu", "Fantastik"),
    "bilim kurgu & fantastik": ("Bilim Kurgu", "Fantastik"),
    "bilim kurgu ve fantastik": ("Bilim Kurgu", "Fantastik"),
    # Film-Noir
    "film-noir": ("Kara Film",),
    "film noir": ("Kara Film",),
    "kara film": ("Kara Film",),
    # Game-Show / Reality / Soap / Talk
    "game-show": ("Yarışma",),
    "game show": ("Yarışma",),
    "yarışma": ("Yarışma",),
    "reality-tv": ("Reality",),
    "reality tv": ("Reality",),
    "reality": ("Reality",),
    "gerçeklik": ("Reality",),
    "soap": ("Pembe Dizi",),
    "pembe dizi": ("Pembe Dizi",),
    "talk-show": ("Talk Show",),
    "talk show": ("Talk Show",),
    "talk": ("Talk Show",),
    # History
    "history": ("Tarih",),
    "tarih": ("Tarih",),
    # Horror
    "horror": ("Korku",),
    "korku": ("Korku",),
    # Music / Musical
    "music": ("Müzik",),
    "müzik": ("Müzik",),
    "muzik": ("Müzik",),
    "musical": ("Müzikal",),
    "müzikal": ("Müzikal",),
    "muzikal": ("Müzikal",),
    # Mystery
    "mystery": ("Gizem",),
    "gizem": ("Gizem",),
    # News / Politics / War
    "news": ("Haber",),
    "haber": ("Haber",),
    "haberler": ("Haber",),
    "politics": ("Politik",),
    "politik": ("Politik",),
    "war": ("Savaş",),
    "savaş": ("Savaş",),
    "savas": ("Savaş",),
    "war & politics": ("Savaş", "Politik"),
    "war and politics": ("Savaş", "Politik"),
    "savaş & politik": ("Savaş", "Politik"),
    "savaş ve politik": ("Savaş", "Politik"),
    # Romance
    "romance": ("Romantik",),
    "romantik": ("Romantik",),
    # Short / TV Movie
    "short": ("Kısa Film",),
    "kısa film": ("Kısa Film",),
    "tv movie": ("TV Filmi",),
    "tv film": ("TV Filmi",),
    "tv filmi": ("TV Filmi",),
    # Sport
    "sport": ("Spor",),
    "sports": ("Spor",),
    "spor": ("Spor",),
    # Thriller
    "thriller": ("Gerilim",),
    "gerilim": ("Gerilim",),
    # Western
    "western": ("Vahşi Batı",),
    "vahşi batı": ("Vahşi Batı",),
    "vahsi bati": ("Vahşi Batı",),
}


def _fold_genre_key(value):
    text = unicodedata.normalize("NFC", value).strip()
    text = text.replace("İ", "i").replace("I", "i").replace("ı", "i").lower()
    return re.sub(r"\s+", " ", text)


GENRE_ALIASES = {_fold_genre_key(key): targets for key, targets in _GENRE_MAP_RAW.items()}


def normalize_tags(tags, max_items=50):
    """Normalize English/Turkish genre variants into canonical Turkish tags and deduplicate."""
    if not isinstance(tags, (list, tuple)):
        return []
    normalized = []
    seen = set()
    for raw in tags:
        if not isinstance(raw, str):
            continue
        cleaned = unicodedata.normalize("NFC", raw).strip()
        if not cleaned or cleaned == "N/A":
            continue
        key = _fold_genre_key(cleaned)
        mapped = GENRE_ALIASES.get(key, (cleaned,))
        for candidate in mapped:
            candidate_key = _fold_genre_key(candidate)
            if candidate_key and candidate_key not in seen:
                seen.add(candidate_key)
                normalized.append(candidate)
                if max_items is not None and len(normalized) >= max_items:
                    return normalized
    return normalized


def normalize_genre_csv(genre_text):
    """Convert a comma-separated genre string into normalized Turkish comma-separated genres."""
    if not isinstance(genre_text, str) or not genre_text.strip() or genre_text.strip() == "N/A":
        return "N/A"
    parts = [part.strip() for part in genre_text.split(",") if part.strip()]
    merged = normalize_tags(parts)
    return ", ".join(merged) if merged else "N/A"


def _object(value):
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise CatalogError("Arama servisinden geçersiz kayıt alındı.", "catalog_invalid")
    return value


def _objects(value):
    if value is None:
        return []
    if not isinstance(value, list) or any(not isinstance(item, dict) for item in value):
        raise CatalogError("Arama servisinden geçersiz kayıt alındı.", "catalog_invalid")
    return value


def _text(value):
    if value is None:
        return ""
    if not isinstance(value, str):
        raise CatalogError("Arama servisinden geçersiz metin alındı.", "catalog_invalid")
    return value


def _tmdb_titles(data, media_type):
    title_field = "name" if media_type == "series" else "title"
    original_field = "original_name" if media_type == "series" else "original_title"
    return (
        _text(data.get(title_field)).strip(),
        _text(data.get(original_field)).strip(),
        _text(data.get("original_language")).casefold(),
    )


def _tmdb_english_title(data, media_type):
    """Pick an English title from appended translations without another request."""
    title_field = "name" if media_type == "series" else "title"
    translations = _object(data.get("translations"))
    candidates = []
    for translation in _objects(translations.get("translations")):
        language = _text(translation.get("iso_639_1")).casefold()
        region = _text(translation.get("iso_3166_1")).upper()
        title = _text(_object(translation.get("data")).get(title_field)).strip()
        if language == "en" and title:
            # Prefer US English, then language-only English, then another region.
            rank = 0 if region == "US" else 1 if not region else 2
            candidates.append((rank, title))
    return min(candidates, key=lambda candidate: candidate[0])[1] if candidates else ""


def _tmdb_english_overview(data):
    """Pick an English overview from appended translations as fallback when tr-TR is empty."""
    translations = _object(data.get("translations"))
    candidates = []
    for translation in _objects(translations.get("translations")):
        language = _text(translation.get("iso_639_1")).casefold()
        region = _text(translation.get("iso_3166_1")).upper()
        overview = _text(_object(translation.get("data")).get("overview")).strip()
        if language == "en" and overview:
            rank = 0 if region == "US" else 1 if not region else 2
            candidates.append((rank, overview))
    return min(candidates, key=lambda candidate: candidate[0])[1] if candidates else ""


TMDB_MOVIE_GENRE_IDS = {
    28: "Aksiyon",
    12: "Macera",
    16: "Animasyon",
    35: "Komedi",
    80: "Suç",
    99: "Belgesel",
    18: "Dram",
    10751: "Aile",
    14: "Fantastik",
    36: "Tarih",
    27: "Korku",
    10402: "Müzik",
    9648: "Gizem",
    10749: "Romantik",
    878: "Bilim Kurgu",
    10770: "TV Filmi",
    53: "Gerilim",
    10752: "Savaş",
    37: "Vahşi Batı",
}


def _map_tmdb_genre_ids(genre_ids):
    if not isinstance(genre_ids, list):
        return []
    raw = [TMDB_MOVIE_GENRE_IDS[gid] for gid in genre_ids if gid in TMDB_MOVIE_GENRE_IDS]
    return normalize_tags(raw)


def _format_vote_average(value):
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return ""
    if not (0 < numeric <= 10):
        return ""
    return f"{numeric:.1f}"


def normalize_match_title(value):
    text = unicodedata.normalize("NFC", str(value or "")).strip()
    text = text.replace("İ", "i").replace("I", "i").replace("ı", "i").lower()
    return re.sub(r"[^a-z0-9çğıöşü]+", " ", text).strip()


def _ascii_fold_title(value):
    text = normalize_match_title(value)
    return text.translate(str.maketrans("çğıöşü", "cgiosu"))


def _title_match_score(query, candidate):
    q_tr = normalize_match_title(query)
    c_tr = normalize_match_title(candidate)
    if not q_tr or not c_tr:
        return 0.0
    q_asc = _ascii_fold_title(q_tr)
    c_asc = _ascii_fold_title(c_tr)
    if q_tr == c_tr:
        return 100.0
    if q_asc == c_asc:
        return 95.0
    score = 0.0
    if q_tr in c_tr or c_tr in q_tr:
        score = max(score, 75.0)
    elif q_asc in c_asc or c_asc in q_asc:
        score = max(score, 70.0)
    q_tokens = set(q_asc.split())
    c_tokens = set(c_asc.split())
    if q_tokens and c_tokens:
        overlap = len(q_tokens & c_tokens) / max(len(q_tokens), 1)
        score = max(score, overlap * 60.0)
    return score


def _query_prefers_turkish_title(query, localized_title, english_title, original_title, original_language):
    if original_language == "tr":
        return True
    if not query or not localized_title:
        return False
    tr_norm = _ascii_fold_title(localized_title)
    en_norm = _ascii_fold_title(english_title or original_title)
    if not tr_norm or tr_norm == en_norm:
        return False
    tr_score = _title_match_score(query, localized_title)
    en_score = max(
        _title_match_score(query, english_title),
        _title_match_score(query, original_title),
    )
    if tr_score > en_score and tr_score >= 30.0:
        return True
    has_tr_chars = bool(re.search(r"[çğıİöşüÇĞÖŞÜ]", query))
    if has_tr_chars and tr_score >= en_score and tr_score > 0:
        return True
    return False


def _format_turkish_runtime(value):
    if isinstance(value, int) and 0 < value <= 100000:
        return f"{value} dk"
    if not isinstance(value, str):
        return "N/A"
    text = value.strip()
    if not text or text == "N/A":
        return "N/A"
    match = re.fullmatch(r"(\d+)\s*(?:min|mins|minutes|dk|dakika)\.?", text, re.IGNORECASE)
    if match:
        return f"{match.group(1)} dk"
    return text


class CatalogError(Exception):
    def __init__(self, message, code="catalog_unavailable", status=502):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status = status


class TTLCache:
    def __init__(self, capacity=512, clock=time.monotonic):
        self.capacity = capacity
        self.clock = clock
        self._items = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            entry = self._items.get(key)
            if entry is None:
                return None
            expires, value = entry
            if expires <= self.clock():
                del self._items[key]
                return None
            self._items.move_to_end(key)
            return deepcopy(value)

    def put(self, key, value, ttl):
        with self._lock:
            self._items[key] = (self.clock() + ttl, deepcopy(value))
            self._items.move_to_end(key)
            while len(self._items) > self.capacity:
                self._items.popitem(last=False)


class CatalogClient:
    def __init__(self, omdb_key=None, tmdb_token=None, tmdb_key=None):
        self.omdb_key = omdb_key
        self.tmdb_token = tmdb_token
        self.tmdb_key = tmdb_key
        self.cache = TTLCache()
        self._local = threading.local()

    @property
    def tmdb_enabled(self):
        return bool(self.tmdb_token or self.tmdb_key)

    def _session(self):
        if not hasattr(self._local, "session"):
            client = requests.Session()
            client.headers.update({"User-Agent": "FilmTrack/1.0", "Accept": "application/json"})
            # Keep Requests' environment proxy support for PythonAnywhere free accounts.
            self._local.session = client
        return self._local.session

    def _json(self, url, params, headers=None):
        try:
            response = self._session().get(
                url, params=params, headers=headers,
                timeout=(3.05, 8), allow_redirects=False, stream=True,
            )
            with response:
                if response.status_code == 429:
                    raise CatalogError("Arama servisi istek sınırına ulaştı. Biraz sonra tekrar dene.",
                                       "catalog_rate_limit", 429)
                if response.status_code in (401, 403):
                    raise CatalogError("Arama servisi erişimi doğrulanamadı. Site ayarları kontrol edilmeli.",
                                       "catalog_auth", 503)
                if response.status_code != 200:
                    raise CatalogError("Arama servisi şu anda yanıt veremiyor. Tekrar dene.")
                chunks = []
                size = 0
                for chunk in response.iter_content(chunk_size=16384):
                    size += len(chunk)
                    if size > MAX_JSON_BYTES:
                        raise CatalogError("Arama servisinden geçersiz yanıt alındı.", "catalog_invalid")
                    chunks.append(chunk)
                import json
                payload = json.loads(b"".join(chunks).decode("utf-8-sig"))
                if not isinstance(payload, dict):
                    raise ValueError("Expected an object")
                return payload
        except requests.Timeout:
            raise CatalogError("Arama servisi zamanında yanıt vermedi. Tekrar dene.",
                               "catalog_timeout", 504) from None
        except (requests.RequestException, ValueError, UnicodeError, RecursionError):
            # Exceptions may contain credential-bearing URLs; never expose their text.
            raise CatalogError("Arama servisine bağlanılamadı. Tekrar dene.",
                               "catalog_connection", 502) from None

    def _omdb(self, params, cache_key, detail=False):
        cached = self.cache.get(cache_key)
        if cached is not None:
            return cached
        if not self.omdb_key:
            raise CatalogError("OMDb erişimi henüz ayarlanmamış.", "omdb_not_configured", 503)
        payload = self._json("https://www.omdbapi.com/",
                             {"apikey": self.omdb_key, **params})
        if payload.get("Response") == "True":
            if detail:
                if not IMDB_ID.fullmatch(str(payload.get("imdbID", ""))):
                    raise CatalogError("Arama servisinden geçersiz kayıt alındı.", "catalog_invalid")
            elif not isinstance(payload.get("Search"), list):
                raise CatalogError("Arama servisinden geçersiz sonuç alındı.", "catalog_invalid")
            self.cache.put(cache_key, payload, 12 * 3600 if detail else 600)
            return payload
        error = str(payload.get("Error", "")).casefold()
        if "not found" in error or "too many results" in error or "incorrect imdb" in error:
            result = {"Response": "False", "Search": [],
                      "Error": "Sonuç bulunamadı. Adı biraz daha ayrıntılı yazmayı deneyebilirsin."}
            self.cache.put(cache_key, result, 30)
            return result
        if "limit" in error:
            raise CatalogError("OMDb günlük istek sınırına ulaştı. Daha sonra tekrar dene.",
                               "catalog_rate_limit", 429)
        raise CatalogError("OMDb erişimi doğrulanamadı veya servis kullanılamıyor.",
                           "catalog_unavailable", 503)

    def omdb_search(self, query, media_type="movie", page=1):
        result = self._omdb(
            {"s": query, "type": media_type, "page": page},
            ("omdb", "search", query.casefold(), media_type, page),
        )
        result = deepcopy(result)
        for item in result.get("Search", []):
            if isinstance(item, dict):
                item["provider"] = "omdb"
                item["mediaType"] = media_type
        return result

    def omdb_detail(self, imdb_id):
        result = deepcopy(self._omdb({"i": imdb_id, "plot": "full"},
                                     ("omdb", "detail", imdb_id), detail=True))
        if result.get("Response") == "True":
            result["Genre"] = normalize_genre_csv(result.get("Genre"))
        return result

    def _tmdb(self, path, params):
        headers = {"Authorization": f"Bearer {self.tmdb_token}"} if self.tmdb_token else {}
        params = dict(params)
        if not self.tmdb_token:
            params["api_key"] = self.tmdb_key
        return self._json("https://api.themoviedb.org/3/" + path, params, headers)

    @staticmethod
    def _tmdb_poster(value, size="w185"):
        if not isinstance(value, str):
            return "N/A"
        cleaned = value.strip()
        if not cleaned:
            return "N/A"
        if not cleaned.startswith("/"):
            cleaned = "/" + cleaned
        if not re.fullmatch(r"/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)", cleaned, re.IGNORECASE):
            return "N/A"
        return f"https://image.tmdb.org/t/p/{size}{cleaned}"

    def search(self, query, media_type="movie", page=1):
        if media_type not in ("movie", "series"):
            raise CatalogError("Geçersiz yapım türü.", "catalog_invalid", 400)
        if not self.tmdb_enabled:
            return self.omdb_search(query, media_type, page)
        key = ("tmdb", "search", query.casefold(), media_type, page, "en-US")
        cached = self.cache.get(key)
        if cached is not None:
            return cached
        namespace = "tv" if media_type == "series" else "movie"
        payload = self._tmdb(f"search/{namespace}", {
            "query": query, "language": "en-US", "page": page, "include_adult": "false",
        })
        if not isinstance(payload.get("results"), list):
            raise CatalogError("Arama servisinden geçersiz sonuç alındı.", "catalog_invalid")
        results = []
        for item in _objects(payload["results"]):
            if type(item.get("id")) is not int or item["id"] <= 0:
                continue
            english_title, original, original_language = _tmdb_titles(item, media_type)
            title = (original if original_language == "tr" else english_title) or english_title or original or "Adsız yapım"
            date = _text(item.get("first_air_date" if media_type == "series" else "release_date"))
            results.append({
                "Title": title, "display_title": title, "OriginalTitle": original,
                "Year": date[:4], "Poster": self._tmdb_poster(item.get("poster_path")),
                "tmdbID": item["id"], "Type": media_type, "mediaType": media_type,
                "provider": "tmdb",
            })
        result = {"Search": results, "Response": "True" if results else "False",
                  "totalResults": str(payload.get("total_results", len(results)))}
        if not results:
            result["Error"] = "Sonuç bulunamadı."
        self.cache.put(key, result, 600 if results else 30)
        return result

    def detail(self, provider, item_id, media_type="movie", query=""):
        if provider not in ("omdb", "tmdb") or media_type not in ("movie", "series"):
            raise CatalogError("Geçersiz arama sağlayıcısı veya tür.", "catalog_invalid", 400)
        if provider == "omdb":
            res = self.omdb_detail(item_id)
            if res.get("Response") == "True":
                res["Runtime"] = _format_turkish_runtime(res.get("Runtime"))
            return res
        if not self.tmdb_enabled:
            raise CatalogError("Türkçe arama henüz etkin değil.", "tmdb_not_configured", 503)
        key = ("tmdb", "detail", item_id, media_type, "tr-TR", "display-language-v3")
        cached = self.cache.get(key)
        if cached is not None:
            result = deepcopy(cached)
        else:
            namespace = "tv" if media_type == "series" else "movie"
            data = self._tmdb(f"{namespace}/{item_id}", {
                "language": "tr-TR", "append_to_response": "external_ids,credits,translations",
            })
            external_ids = _object(data.get("external_ids"))
            imdb_id = external_ids.get("imdb_id") or data.get("imdb_id")
            if not isinstance(imdb_id, str) or not IMDB_ID.fullmatch(imdb_id):
                raise CatalogError("Bu yapımın IMDb eşleşmesi bulunamadı. Elle eklemeyi kullanabilirsin.",
                                   "imdb_mapping_missing", 422)
            base = {}
            if self.omdb_key:
                try:
                    base = self.omdb_detail(imdb_id)
                except CatalogError:
                    # TMDB still supplies real metadata; never relabel a TMDB score as IMDb.
                    base = {}
            if base.get("Response") != "True":
                base = {}
            credits = _object(data.get("credits"))
            creators = _objects(data.get("created_by"))
            crew = _objects(credits.get("crew"))
            cast = _objects(credits.get("cast"))
            genres = _objects(data.get("genres"))
            if media_type == "series":
                directors = [_text(x.get("name")) for x in creators]
            else:
                directors = [_text(x.get("name")) for x in crew if x.get("job") == "Director"]
            actors = [_text(x.get("name")) for x in cast[:10]]
            localized_title, original_title, original_language = _tmdb_titles(data, media_type)
            english_title = _tmdb_english_title(data, media_type)
            omdb_title = _text(base.get("Title")).strip()
            if omdb_title == "N/A":
                omdb_title = ""
            default_en_title = english_title or omdb_title or original_title or localized_title or "Adsız yapım"
            default_tr_title = (original_title if original_language == "tr" else localized_title) or localized_title or original_title or default_en_title
            date = _text(data.get("first_air_date" if media_type == "series" else "release_date"))
            runtime = data.get("runtime")
            if media_type == "series":
                runtimes = data.get("episode_run_time") or []
                if not isinstance(runtimes, list):
                    raise CatalogError("Arama servisinden geçersiz süre alındı.", "catalog_invalid")
                runtime = runtimes[0] if runtimes else None
            if runtime is not None and (type(runtime) is not int or not 0 <= runtime <= 100000):
                raise CatalogError("Arama servisinden geçersiz süre alındı.", "catalog_invalid")
            raw_runtime = base.get("Runtime") if base.get("Runtime") not in (None, "", "N/A") else (f"{runtime} dk" if runtime else "N/A")
            turkish_runtime = _format_turkish_runtime(raw_runtime)
            result = {
                **base, "Response": "True", "imdbID": imdb_id, "Type": media_type,
                "tmdb_id": int(item_id),
                "Title": default_tr_title if original_language == "tr" else default_en_title,
                "display_title": default_tr_title if original_language == "tr" else default_en_title,
                "english_title": default_en_title,
                "localized_title": localized_title or "",
                "original_title": original_title or "",
                "original_language": original_language or "",
                "Year": base.get("Year") if base.get("Year") not in (None, "", "N/A") else date[:4],
                "Runtime": turkish_runtime,
                "Director": base.get("Director") if base.get("Director") not in (None, "", "N/A") else ", ".join(directors) or "N/A",
                "Writer": base.get("Writer") or "N/A",
                "Actors": base.get("Actors") if base.get("Actors") not in (None, "", "N/A") else ", ".join(actors) or "N/A",
                "Plot": _text(data.get("overview")) or _tmdb_english_overview(data) or base.get("Plot") or "N/A",
                "Genre": normalize_genre_csv(", ".join(_text(x.get("name")) for x in genres) or base.get("Genre") or "N/A"),
                "imdbRating": base.get("imdbRating") or _format_vote_average(data.get("vote_average")) or "N/A",
                "Poster": base.get("Poster") if base.get("Poster") not in (None, "", "N/A") else self._tmdb_poster(data.get("poster_path"), "w500"),
            }
            self.cache.put(key, result, 12 * 3600)
            result = deepcopy(result)

        prefer_tr = _query_prefers_turkish_title(
            query,
            result.get("localized_title", ""),
            result.get("english_title", ""),
            result.get("original_title", ""),
            result.get("original_language", ""),
        )
        chosen_title = (
            (result.get("original_title") if result.get("original_language") == "tr" else result.get("localized_title"))
            or result.get("localized_title")
            or result.get("english_title")
            or "Adsız yapım"
        ) if prefer_tr else (
            result.get("english_title")
            or result.get("original_title")
            or result.get("localized_title")
            or "Adsız yapım"
        )
        result["Title"] = chosen_title
        result["display_title"] = chosen_title
        return result

    @classmethod
    def _tmdb_image_posters(cls, data, size="w500", limit=4):
        images = data.get("images")
        if not isinstance(images, dict):
            return []
        posters = images.get("posters")
        if not isinstance(posters, list):
            return []
        lang_rank = {"tr": 0, "en": 1, None: 2, "": 2}
        ranked = []
        for item in posters:
            if not isinstance(item, dict):
                continue
            url = cls._tmdb_poster(item.get("file_path"), size)
            if url == "N/A":
                continue
            iso = item.get("iso_639_1")
            iso_key = iso.casefold() if isinstance(iso, str) else None
            try:
                votes = int(item.get("vote_count") or 0)
            except (TypeError, ValueError):
                votes = 0
            try:
                avg = float(item.get("vote_average") or 0.0)
            except (TypeError, ValueError):
                avg = 0.0
            ranked.append((lang_rank.get(iso_key, 3), -votes, -avg, url))
        ranked.sort(key=lambda entry: (entry[0], entry[1], entry[2]))
        urls = []
        seen = set()
        for _, _, _, url in ranked:
            if url not in seen:
                seen.add(url)
                urls.append(url)
                if len(urls) >= limit:
                    break
        return urls

    def _tmdb_movie_detail_raw(self, tmdb_id):
        key = ("tmdb", "movie_detail_raw", int(tmdb_id), "tr-TR", "v2")
        cached = self.cache.get(key)
        if cached is not None:
            return cached
        try:
            data = self._tmdb(f"movie/{int(tmdb_id)}", {
                "language": "tr-TR",
                "append_to_response": "external_ids,credits,translations,images",
                "include_image_language": "tr,en,null",
            })
        except CatalogError as error:
            if error.code != "catalog_invalid":
                raise
            data = self._tmdb(f"movie/{int(tmdb_id)}", {
                "language": "tr-TR",
                "append_to_response": "external_ids,credits,translations",
            })
        self.cache.put(key, data, 12 * 3600)
        return data

    def _tmdb_english_poster_fallback(self, tmdb_id):
        key = ("tmdb", "movie_en_poster", int(tmdb_id))
        cached = self.cache.get(key)
        if cached is not None:
            return cached
        poster_url = ""
        try:
            en_data = self._tmdb(f"movie/{int(tmdb_id)}", {"language": "en-US"})
            candidate = self._tmdb_poster(en_data.get("poster_path"), "w500")
            if candidate != "N/A":
                poster_url = candidate
        except CatalogError:
            pass
        self.cache.put(key, poster_url, 12 * 3600)
        return poster_url

    def _build_tmdb_movie_record(self, data, tmdb_id, fallback_poster=""):
        external_ids = _object(data.get("external_ids"))
        raw_imdb = external_ids.get("imdb_id") or data.get("imdb_id")
        imdb_id = raw_imdb if isinstance(raw_imdb, str) and IMDB_ID.fullmatch(raw_imdb) else f"custom_tmdb_{int(tmdb_id)}"
        localized_title, original_title, original_language = _tmdb_titles(data, "movie")
        english_title = _tmdb_english_title(data, "movie")
        if original_language == "tr":
            display_title = original_title or localized_title or english_title or "Adsız yapım"
        else:
            display_title = english_title or original_title or localized_title or "Adsız yapım"
        credits = _object(data.get("credits"))
        crew = _objects(credits.get("crew"))
        cast = _objects(credits.get("cast"))
        genres = _objects(data.get("genres"))
        directors = [_text(x.get("name")) for x in crew if x.get("job") == "Director"]
        actors = [_text(x.get("name")) for x in cast[:10]]
        date = _text(data.get("release_date"))
        runtime_val = data.get("runtime")
        runtime_minutes = runtime_val if type(runtime_val) is int and 0 < runtime_val <= 10000 else None
        overview_tr = _text(data.get("overview")).strip()
        overview = overview_tr or _tmdb_english_overview(data)
        tags = normalize_tags([_text(x.get("name")) for x in genres])
        score = _format_vote_average(data.get("vote_average"))

        poster_candidates = []

        def add_poster(url):
            clean = safe_poster_url(url)
            if clean and clean not in poster_candidates:
                poster_candidates.append(clean)

        add_poster(self._tmdb_poster(data.get("poster_path"), "w500"))
        add_poster(fallback_poster)
        for url in self._tmdb_image_posters(data, "w500", limit=4):
            add_poster(url)
        if data.get("poster_path"):
            add_poster(self._tmdb_poster(data.get("poster_path"), "w342"))
        if not poster_candidates:
            add_poster(self._tmdb_english_poster_fallback(tmdb_id))

        poster_url = poster_candidates[0] if poster_candidates else ""
        poster_fallbacks = poster_candidates[1:6]
        return {
            "tmdb_id": int(tmdb_id),
            "imdbID": imdb_id,
            "title": display_title,
            "localized_title": localized_title or "",
            "original_title": original_title or "",
            "year": date[:4],
            "runtime_minutes": runtime_minutes,
            "runtime": f"{runtime_minutes} dk" if runtime_minutes else "",
            "runtime_raw": f"{runtime_minutes} dk" if runtime_minutes else "",
            "director": ", ".join(directors),
            "actors": ", ".join(actors),
            "tags": tags,
            "vote_average": score,
            "imdb_rating": score,
            "overview": overview,
            "plot": overview,
            "poster": poster_url,
            "poster_fallbacks": poster_fallbacks,
        }

    def _enrich_tmdb_record_from_omdb(self, record, include_metadata=False):
        if not self.omdb_key or not IMDB_ID.fullmatch(record["imdbID"]):
            return record
        try:
            base = self.omdb_detail(record["imdbID"])
        except CatalogError:
            return record
        if base.get("Response") != "True":
            return record
        if include_metadata:
            if base.get("imdbRating") not in (None, "", "N/A"):
                record["imdb_rating"] = base["imdbRating"]
            if base.get("Runtime") not in (None, "", "N/A"):
                record["runtime_raw"] = _format_turkish_runtime(base["Runtime"])
        omdb_poster = safe_poster_url(base.get("Poster"))
        if omdb_poster:
            existing = [record["poster"], *record.get("poster_fallbacks", [])]
            record["poster"] = omdb_poster
            record["poster_fallbacks"] = list(dict.fromkeys(
                u for u in existing if u and u != omdb_poster
            ))[:5]
        return record

    def movie_for_wishlist(self, tmdb_id):
        if not self.tmdb_enabled:
            raise CatalogError("TMDB servisi yapılandırılmamış.", "tmdb_not_configured", 503)
        data = self._tmdb_movie_detail_raw(tmdb_id)
        record = self._build_tmdb_movie_record(data, tmdb_id)
        # Try enriching IMDb rating, runtime and poster from OMDb when configured and real IMDb ID exists.
        return self._enrich_tmdb_record_from_omdb(record, include_metadata=True)

    def discover_curated_page(self, page=1):
        if not self.tmdb_enabled:
            raise CatalogError("Keşif özelliği için TMDB erişimi gerekiyor.", "tmdb_not_configured", 503)
        page = max(1, min(int(page), 100))
        key = ("tmdb", "discover_curated", page, "tr-TR")
        cached = self.cache.get(key)
        if cached is not None:
            return cached
        payload = self._tmdb("discover/movie", {
            "vote_average.gte": "7.5",
            "vote_count.gte": "2500",
            "sort_by": "vote_count.desc",
            "include_adult": "false",
            "language": "tr-TR",
            "page": page,
        })
        if not isinstance(payload.get("results"), list):
            raise CatalogError("Keşif servisinden geçersiz sonuç alındı.", "catalog_invalid")
        raw_total_pages = payload.get("total_pages", 1)
        total_pages = min(int(raw_total_pages) if isinstance(raw_total_pages, int) and raw_total_pages > 0 else 1, 100)
        results = []
        for item in _objects(payload["results"]):
            tid = item.get("id")
            if type(tid) is not int or tid <= 0:
                continue
            localized, original, orig_lang = _tmdb_titles(item, "movie")
            date = _text(item.get("release_date"))
            results.append({
                "tmdb_id": tid,
                "title": original if orig_lang == "tr" else (localized or original or "Adsız yapım"),
                "original_title": original,
                "year": date[:4],
                "vote_average": _format_vote_average(item.get("vote_average")),
                "poster": self._tmdb_poster(item.get("poster_path"), "w500"),
                "tags": _map_tmdb_genre_ids(item.get("genre_ids")),
                "overview": _text(item.get("overview")).strip(),
            })
        result = {"page": page, "total_pages": total_pages, "results": results}
        self.cache.put(key, result, 3600)
        return result

    def surprise_movie(self, exclude_tmdb_ids=None, exclude_imdb_ids=None, exclude_title_years=None):
        exclude_tmdb = set(exclude_tmdb_ids or ())
        exclude_imdb = set(exclude_imdb_ids or ())
        exclude_ty = set(exclude_title_years or ())

        def title_excluded(entry):
            year = entry.get("year") or ""
            for candidate in (entry.get("title"), entry.get("original_title"), entry.get("localized_title")):
                norm = normalize_match_title(candidate)
                if norm and (norm, year) in exclude_ty:
                    return True
            return False

        first_page = self.discover_curated_page(1)
        max_page = max(1, min(first_page["total_pages"], 100))
        all_pages = list(range(1, max_page + 1))
        random.shuffle(all_pages)
        pages_to_try = all_pages[:8]
        fallback_record = None

        for page_num in pages_to_try:
            page_data = first_page if page_num == 1 else self.discover_curated_page(page_num)
            candidates = [
                item for item in page_data["results"]
                if item["tmdb_id"] not in exclude_tmdb and not title_excluded(item)
            ]
            random.shuffle(candidates)
            for candidate in candidates[:5]:
                detail_raw = self._tmdb_movie_detail_raw(candidate["tmdb_id"])
                record = self._build_tmdb_movie_record(
                    detail_raw,
                    candidate["tmdb_id"],
                    fallback_poster=candidate.get("poster", ""),
                )
                if record["imdbID"] in exclude_imdb or title_excluded(record):
                    exclude_tmdb.add(candidate["tmdb_id"])
                    continue
                self._enrich_tmdb_record_from_omdb(record, include_metadata=False)
                if not record["poster"]:
                    if fallback_record is None:
                        fallback_record = record
                    exclude_tmdb.add(candidate["tmdb_id"])
                    continue
                return record

        if fallback_record is not None:
            return fallback_record

        raise CatalogError("Havuzdaki tüm seçkin filmler zaten arşivinde veya istek listende görünüyor.", "no_candidates", 404)

    def trending_movies_week(self):
        if not self.tmdb_enabled:
            raise CatalogError("Haftanın trendleri için TMDB erişimi gerekiyor.", "tmdb_not_configured", 503)
        key = ("tmdb", "trending_movie_week", "tr-TR")
        cached = self.cache.get(key)
        if cached is not None:
            return cached
        payload = self._tmdb("trending/movie/week", {"language": "tr-TR"})
        if not isinstance(payload.get("results"), list):
            raise CatalogError("Trend servisinden geçersiz sonuç alındı.", "catalog_invalid")
        # Also fetch en-US titles once (cached) to display clean English/original titles for non-Turkish movies.
        en_titles = {}
        try:
            en_payload = self._tmdb("trending/movie/week", {"language": "en-US"})
            for item in _objects(en_payload.get("results")):
                tid = item.get("id")
                if type(tid) is int and tid > 0:
                    en_title = _text(item.get("title")).strip()
                    if en_title:
                        en_titles[tid] = en_title
        except CatalogError:
            pass
        items = []
        for item in _objects(payload["results"]):
            tid = item.get("id")
            if type(tid) is not int or tid <= 0:
                continue
            localized, original, orig_lang = _tmdb_titles(item, "movie")
            english = en_titles.get(tid, "")
            if orig_lang == "tr":
                display_title = original or localized or english or "Adsız yapım"
            else:
                display_title = english or original or localized or "Adsız yapım"
            date = _text(item.get("release_date"))
            poster_url = self._tmdb_poster(item.get("poster_path"), "w500")
            items.append({
                "tmdb_id": tid,
                "title": display_title,
                "localized_title": localized or "",
                "original_title": original or "",
                "year": date[:4],
                "vote_average": _format_vote_average(item.get("vote_average")),
                "poster": "" if poster_url == "N/A" else poster_url,
                "tags": _map_tmdb_genre_ids(item.get("genre_ids")),
                "overview": _text(item.get("overview")).strip(),
            })
        self.cache.put(key, items, 1800)
        return items


ALLOWED_POSTER_HOSTS = {
    "m.media-amazon.com", "ia.media-imdb.com", "images-na.ssl-images-amazon.com",
    "images-eu.ssl-images-amazon.com", "image.tmdb.org",
}


def safe_poster_url(value):
    """Accept display URLs only; poster downloads are deliberately not part of saves."""
    if not value or value == "N/A":
        return ""
    if not isinstance(value, str) or len(value) > 2048 or any(c.isspace() for c in value):
        return None
    try:
        parsed = urlsplit(value)
        if (parsed.scheme != "https" or parsed.hostname not in ALLOWED_POSTER_HOSTS
                or parsed.username is not None or parsed.password is not None or parsed.port not in (None, 443)
                or "\\" in value):
            return None
    except ValueError:
        return None
    return value

