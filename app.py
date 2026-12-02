import csv
import io
import json
import os
import re
import hmac
import hashlib
import math
import secrets
import threading
import time
from collections import Counter, OrderedDict
from datetime import datetime, timedelta, timezone
from functools import lru_cache

from flask import Flask, Response, g, render_template, render_template_string, request, jsonify, session, redirect, url_for
from flask.sessions import SecureCookieSessionInterface
from werkzeug.security import generate_password_hash, check_password_hash

from storage import JsonStore, StorageError
from catalog import CatalogClient, CatalogError, IMDB_ID, normalize_match_title, normalize_tags, safe_poster_url
from settings import load_local_settings

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
load_local_settings(os.environ, os.path.join(BASE_DIR, ".filmtrack-api.env"))

def _load_secret_key(base_dir):
    env_key = os.environ.get("SECRET_KEY", "").strip()
    if env_key:
        return env_key
    runtime_dir = os.path.join(base_dir, ".runtime")
    key_path = os.path.join(runtime_dir, "secret_key")
    try:
        os.makedirs(runtime_dir, exist_ok=True)
        try:
            fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            pass
        else:
            generated = secrets.token_hex(32)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(generated)
            return generated
        with open(key_path, "r", encoding="utf-8") as handle:
            stored = handle.read().strip()
        if stored:
            return stored
    except OSError:
        pass
    return secrets.token_hex(32)


app = Flask(__name__)
app.secret_key = _load_secret_key(BASE_DIR)
app.permanent_session_lifetime = timedelta(days=30)
OMDB_API_KEY = os.environ.get("OMDB_API_KEY")

# Set SECRET_KEY in the production environment (e.g. PythonAnywhere) for explicit key management.
app.config.update(
    MAX_CONTENT_LENGTH=2 * 1024 * 1024,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.environ.get("SESSION_COOKIE_SECURE", "").lower() in ("1", "true", "yes"),
    SEND_FILE_MAX_AGE_DEFAULT=0,
)

DATA_DIR = os.path.join(BASE_DIR, "data")
POSTERS_DIR = os.path.join(BASE_DIR, "static", "posters")
app.config.update(
    DATA_DIR=DATA_DIR,
    POSTERS_DIR=POSTERS_DIR,
    LOCK_DIR=os.path.join(BASE_DIR, ".runtime", "locks"),
    CATALOG_CLIENT=CatalogClient(
        omdb_key=OMDB_API_KEY,
        tmdb_token=os.environ.get("TMDB_API_READ_ACCESS_TOKEN") or os.environ.get("TMDB_READ_ACCESS_TOKEN"),
        tmdb_key=os.environ.get("TMDB_API_KEY"),
    ),
)
MEDIA_TYPES = ("movies", "series", "wishlist_movies", "wishlist_series")
WISHLIST_TYPES = ("wishlist_movies", "wishlist_series")
MEDIA_ID = re.compile(r"(?:tt\d{7,12}|custom_[A-Za-z0-9_-]{1,100})\Z")
USERNAME = re.compile(r"[a-z0-9_-]+\Z")
_rate_entries = OrderedDict()
_rate_lock = threading.Lock()


class HttpsSessionInterface(SecureCookieSessionInterface):
    def get_cookie_secure(self, flask_app):
        return request.is_secure or super().get_cookie_secure(flask_app)


app.session_interface = HttpsSessionInterface()


def store():
    if "json_store" not in g:
        g.json_store = JsonStore(app.config["DATA_DIR"], app.config["LOCK_DIR"], lock_timeout=3)
    return g.json_store


def csrf_token():
    if not isinstance(session.get("csrf_token"), str):
        session["csrf_token"] = secrets.token_urlsafe(32)
    return session["csrf_token"]


@lru_cache(maxsize=16)
def _static_hash(filename, mtime_ns, size):
    with open(os.path.join(app.static_folder, filename), "rb") as source:
        return hashlib.sha256(source.read()).hexdigest()[:12]


def static_version(filename):
    if filename not in ("app.css", "app.js", "vendor/lucide.min.js", "vendor/flowbite.min.js"):
        raise ValueError("Unsupported static asset")
    try:
        st = os.stat(os.path.join(app.static_folder, filename))
        return _static_hash(filename, st.st_mtime_ns, st.st_size)
    except OSError:
        return "missing"


def asset_url(filename):
    return url_for("static", filename=filename, v=static_version(filename))


@app.context_processor
def template_context():
    return {"csrf_token": csrf_token(), "asset_url": asset_url}


def api_error(message, status=400, code="invalid_request"):
    return jsonify({"Error": message, "code": code}), status


def rate_allowed(key, limit, window):
    now = time.monotonic()
    with _rate_lock:
        started, count = _rate_entries.get(key, (now, 0))
        if now - started >= window:
            started, count = now, 0
        _rate_entries[key] = (started, count + 1)
        _rate_entries.move_to_end(key)
        while len(_rate_entries) > 2048:
            _rate_entries.popitem(last=False)
        return count < limit


@app.before_request
def protect_request():
    g.started_at = time.perf_counter()
    if request.endpoint == "static":
        return None

    protected = request.path == "/" or request.path == "/logout" or request.path.startswith("/api/")
    if protected:
        username = session.get("user")
        if not isinstance(username, str) or not USERNAME.fullmatch(username):
            if request.path.startswith("/api/"):
                return api_error("Oturumun sona erdi. Yeniden giriş yap.", 401, "unauthorized")
            return redirect(url_for("login"))
        if username not in store().load_users():
            session.clear()
            if request.path.startswith("/api/"):
                return api_error("Oturumun sona erdi. Yeniden giriş yap.", 401, "unauthorized")
            return redirect(url_for("login"))

    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        provided = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token", "")
        expected = session.get("csrf_token", "")
        if (not isinstance(provided, str) or not provided.isascii()
                or not isinstance(expected, str) or not expected.isascii() or not expected
                or not hmac.compare_digest(provided, expected)):
            if request.path.startswith("/api/"):
                return api_error("Sayfa oturumu yenilenmeli. Sayfayı yenileyip tekrar dene.", 403, "csrf_failed")
            return render_template_string(AUTH_TEMPLATE, error="Sayfayı yenileyip tekrar dene."), 403

    if request.method == "POST" and request.path in ("/login", "/register"):
        key = ("auth", request.remote_addr or "local")
        if not rate_allowed(key, 15, 300):
            return render_template_string(AUTH_TEMPLATE, error="Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar dene."), 429
    elif request.path.startswith(("/api/catalog/search", "/api/catalog/detail", "/api/omdb/", "/api/discover/")):
        if not rate_allowed(("catalog", session.get("user")), 90, 60):
            return api_error("Çok hızlı arama yapıldı. Biraz sonra tekrar dene.", 429, "rate_limit")
    return None


@app.after_request
def response_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.is_secure:
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    if request.endpoint != "static":
        response.headers["Cache-Control"] = "no-store"
    if request.path.startswith("/api/") and hasattr(g, "started_at"):
        elapsed = (time.perf_counter() - g.started_at) * 1000
        response.headers["Server-Timing"] = f"app;dur={elapsed:.1f}"
    return response


@app.errorhandler(StorageError)
def storage_failure(_error):
    # Paths, usernames, JSON content and credential values are never logged here.
    app.logger.error("Storage operation failed; existing file retained.")
    if request.path.startswith("/api/"):
        return api_error("Kayıt dosyası güvenle okunamadı veya kaydedilemedi. İşlem durduruldu; tekrar denemeden önce site yöneticisine bildir.",
                         503, "storage_unavailable")
    return render_template_string(AUTH_TEMPLATE, error="Kayıt dosyasına erişilemiyor. İşlem durduruldu; site yöneticisine bildir."), 503


@app.errorhandler(CatalogError)
def catalog_failure(error):
    return api_error(error.message, error.status, error.code)


@app.errorhandler(413)
def request_too_large(_error):
    return api_error("Gönderilen veri çok büyük.", 413, "payload_too_large")


def sort_media(items):
    def number(value):
        try:
            value = float(value or 0)
            return value if math.isfinite(value) else 0
        except (TypeError, ValueError):
            return 0
    return sorted(items, key=lambda item: (number(item.get("user_rating")),
                                          number(item.get("imdb_rating"))), reverse=True)


def present_item(item):
    result = dict(item)
    imdb_id = result.get("imdbID", "")
    result.pop("poster_local", None)
    if isinstance(imdb_id, str) and MEDIA_ID.fullmatch(imdb_id):
        path = os.path.join(app.config["POSTERS_DIR"], f"{imdb_id}.jpg")
        if os.path.isfile(path) and not os.path.islink(path) and os.path.getsize(path) > 0:
            result["poster_local"] = f"/static/posters/{imdb_id}.jpg"
    result["poster"] = safe_poster_url(result.get("poster", "")) or ""
    result["tags"] = normalize_tags(result.get("tags", []))
    return result


def library_counts(overrides=None):
    username = session["user"]
    counts = {}
    for kind in MEDIA_TYPES:
        if overrides and kind in overrides:
            counts[kind] = overrides[kind]
        else:
            counts[kind] = len(store().load_media(username, kind))
    counts["wishlist"] = counts["wishlist_movies"] + counts["wishlist_series"]
    return counts


def validate_item(payload, require_rating=True):
    if not isinstance(payload, dict):
        raise ValueError("Geçerli bir kayıt nesnesi gönderilmeli.")
    imdb_id = payload.get("imdbID")
    if not isinstance(imdb_id, str) or not MEDIA_ID.fullmatch(imdb_id):
        raise ValueError("Geçersiz film/dizi kimliği.")
    limits = {"title": 400, "year": 80, "runtime": 80, "director": 2000,
              "actors": 5000, "imdb_rating": 20, "plot": 20000,
              "notes": 20000, "poster": 2048}
    labels = {"title": "Film/dizi adı", "year": "Yıl", "runtime": "Süre",
              "director": "Yönetmen", "actors": "Oyuncular", "imdb_rating": "IMDb puanı",
              "plot": "Özet", "notes": "Not", "poster": "Afiş adresi"}
    cleaned = {"imdbID": imdb_id}
    for name, maximum in limits.items():
        if name not in payload:
            continue
        value = payload[name]
        if not isinstance(value, str) or len(value) > maximum:
            raise ValueError(f"{labels[name]} alanı geçersiz veya çok uzun.")
        cleaned[name] = value
    if not cleaned.get("title", "").strip():
        raise ValueError("Film/dizi adı boş bırakılamaz.")
    rating = payload.get("user_rating")
    if require_rating:
        if type(rating) is not int or not 1 <= rating <= 10:
            raise ValueError("Puan 1 ile 10 arasında tam sayı olmalı.")
        cleaned["user_rating"] = rating
    elif rating is not None:
        if type(rating) is not int or not 1 <= rating <= 10:
            raise ValueError("Puan 1 ile 10 arasında tam sayı olmalı.")
        cleaned["user_rating"] = rating
    tags = payload.get("tags", [])
    if (not isinstance(tags, list) or len(tags) > 50
            or any(not isinstance(tag, str) or len(tag) > 100 for tag in tags)):
        raise ValueError("Etiketler geçerli bir metin listesi olmalı.")
    cleaned["tags"] = normalize_tags(tags, max_items=50)
    if "tmdb_id" in payload and payload["tmdb_id"] is not None:
        tmdb_id = payload["tmdb_id"]
        if type(tmdb_id) is not int or not 1 <= tmdb_id <= 9999999999:
            raise ValueError("Geçersiz TMDB kimliği.")
        cleaned["tmdb_id"] = tmdb_id
    if "watched_year" in payload and payload["watched_year"] is not None:
        watched_year = payload["watched_year"]
        if type(watched_year) is not int or not 1900 <= watched_year <= 2100:
            raise ValueError("Geçersiz izlenme yılı.")
        cleaned["watched_year"] = watched_year
    if "added_at" in payload and payload["added_at"] is not None:
        added_at = payload["added_at"]
        if not isinstance(added_at, str) or len(added_at) > 40:
            raise ValueError("Geçersiz eklenme tarihi.")
        cleaned["added_at"] = added_at
    if "poster" in cleaned:
        poster = safe_poster_url(cleaned["poster"])
        if poster is None:
            raise ValueError("Afiş adresi desteklenen bir HTTPS kaynağından olmalı.")
        cleaned["poster"] = poster
    imdb_rating = cleaned.get("imdb_rating", "")
    if imdb_rating and imdb_rating != "N/A":
        try:
            numeric = float(imdb_rating)
        except ValueError:
            raise ValueError("IMDb puanı geçersiz.") from None
        if not math.isfinite(numeric) or not 0 <= numeric <= 10:
            raise ValueError("IMDb puanı geçersiz.")
    return cleaned


AUTH_TEMPLATE = """
<!DOCTYPE html>
<html lang="tr" class="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FilmTrack - Giriş / Kayıt</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='9' fill='%230d1424' stroke='%232563eb' stroke-width='1.5' stroke-opacity='0.4'/%3E%3Cg transform='translate(4,4)' stroke='%2360a5fa' stroke-width='2' fill='none' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Ccircle cx='12' cy='12' r='2' fill='%2360a5fa'/%3E%3Cpath d='M7 12a5 5 0 0 1 1.5-3.5'/%3E%3Cpath d='M17 12a5 5 0 0 1-1.5 3.5'/%3E%3C/g%3E%3C/svg%3E">
  <link rel="stylesheet" href="{{ asset_url('app.css') }}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    body.auth-body {
      font-family: 'Inter', sans-serif;
      background-color: #080d19;
      background-image:
        radial-gradient(680px circle at 24% 48%, rgba(37, 99, 235, 0.09), transparent 68%),
        radial-gradient(520px circle at 86% 14%, rgba(30, 58, 138, 0.075), transparent 62%);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem 1.25rem;
      color: #e2e8f0;
      -webkit-font-smoothing: antialiased;
    }

    .auth-shell {
      width: 100%;
      max-width: 1120px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1.85rem;
    }

    .auth-brand {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 0.9rem;
    }

    .auth-brand-header {
      display: inline-flex;
      align-items: center;
      gap: 0.95rem;
    }

    .auth-logo-mark {
      width: 56px;
      height: 56px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .auth-logo-img {
      width: 78px;
      height: 78px;
      max-width: none;
      object-fit: contain;
      filter: drop-shadow(0 12px 28px rgba(37, 99, 235, 0.24));
      user-select: none;
      -webkit-user-drag: none;
    }

    .auth-brand-title {
      font-size: clamp(2.15rem, 4.4vw, 3.5rem);
      font-weight: 800;
      letter-spacing: -0.04em;
      line-height: 1;
      color: #ffffff;
    }

    .auth-brand-tagline {
      font-size: clamp(1rem, 1.45vw, 1.28rem);
      font-weight: 400;
      color: #94a3b8;
      letter-spacing: -0.012em;
      line-height: 1.5;
    }

    .auth-brand-rule {
      width: 3.5rem;
      height: 1px;
      background: linear-gradient(90deg, transparent, rgba(59, 130, 246, 0.55), transparent);
      margin-top: 0.25rem;
    }

    .auth-github-link {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2.95rem;
      height: 2.95rem;
      margin-top: 0.1rem;
      border-radius: 0.9rem;
      background-color: #0d1424;
      border: 1px solid #1a263f;
      color: #cbd5e1;
      box-shadow: 0 10px 24px -12px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.035);
      transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease;
    }

    .auth-github-link:hover {
      background-color: #131d33;
      border-color: rgba(59, 130, 246, 0.48);
      color: #ffffff;
      transform: translateY(-1px);
      box-shadow: 0 14px 28px -12px rgba(37, 99, 235, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.05);
    }

    .auth-github-link:focus-visible {
      outline: 2px solid #3b82f6;
      outline-offset: 2px;
    }

    .auth-card {
      width: 100%;
      max-width: 28rem;
      background-color: #0d1424;
      border: 1px solid #1a263f;
      border-radius: 1.5rem;
      padding: 2rem 1.5rem;
      box-shadow: 0 28px 60px -18px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.035);
      display: flex;
      flex-direction: column;
      justify-content: center;
    }

    .auth-card-inner {
      display: flex;
      flex-direction: column;
      gap: 1.65rem;
    }

    .auth-card-title {
      font-size: 1.5rem;
      font-weight: 700;
      letter-spacing: -0.025em;
      line-height: 1.2;
      color: #ffffff;
      text-align: center;
    }

    .auth-tabs {
      display: flex;
      background-color: #080d19;
      padding: 0.28rem;
      border-radius: 0.8rem;
      border: 1px solid #1a263f;
    }

    .auth-tab-btn {
      flex: 1 1 0%;
      padding: 0.62rem 0.75rem;
      font-size: 0.8rem;
      font-weight: 600;
      border-radius: 0.58rem;
      color: #94a3b8;
      background-color: transparent;
      transition: background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
    }

    .auth-tab-btn:hover {
      color: #ffffff;
    }

    .auth-tab-btn.is-active-login {
      background-color: #2563eb;
      color: #ffffff;
      box-shadow: 0 4px 12px -4px rgba(37, 99, 235, 0.55);
    }

    .auth-tab-btn.is-active-register {
      background-color: #059669;
      color: #ffffff;
      box-shadow: 0 4px 12px -4px rgba(5, 150, 105, 0.5);
    }

    .auth-form {
      display: flex;
      flex-direction: column;
      gap: 1.3rem;
    }

    .auth-form.hidden {
      display: none;
    }

    .auth-label {
      display: block;
      font-size: 0.72rem;
      font-weight: 600;
      color: #94a3b8;
      text-transform: uppercase;
      letter-spacing: 0.055em;
      margin-bottom: 0.5rem;
    }

    .auth-input {
      width: 100%;
      background-color: #080d19;
      border: 1px solid #1a263f;
      border-radius: 0.75rem;
      padding: 0.84rem 1rem;
      font-size: 0.875rem;
      color: #ffffff;
      transition: border-color 0.16s ease, box-shadow 0.16s ease;
    }

    .auth-input::placeholder {
      color: #475569;
    }

    .auth-input:hover {
      border-color: #263657;
    }

    .auth-input:focus {
      outline: none;
      border-color: #3b82f6;
      box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.14);
    }

    .auth-remember {
      display: flex;
      align-items: center;
      padding-top: 0.2rem;
    }

    .auth-remember label {
      display: inline-flex;
      align-items: center;
      gap: 0.55rem;
      font-size: 0.78rem;
      color: #cbd5e1;
      cursor: pointer;
      transition: color 0.15s ease;
    }

    .auth-remember label:hover {
      color: #ffffff;
    }

    .auth-remember input[type="checkbox"] {
      width: 1rem;
      height: 1rem;
      border-radius: 0.25rem;
      background-color: #080d19;
      border: 1px solid #1a263f;
      accent-color: #2563eb;
      cursor: pointer;
    }

    .auth-submit {
      width: 100%;
      padding: 0.88rem 1rem;
      margin-top: 0.4rem;
      border-radius: 0.75rem;
      font-size: 0.875rem;
      font-weight: 600;
      color: #ffffff;
      transition: background-color 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease;
    }

    .auth-submit:active {
      transform: scale(0.99);
    }

    .auth-submit-login {
      background-color: #2563eb;
      box-shadow: 0 10px 24px -8px rgba(37, 99, 235, 0.55);
    }

    .auth-submit-login:hover {
      background-color: #3b82f6;
    }

    .auth-submit-register {
      background-color: #059669;
      box-shadow: 0 10px 24px -8px rgba(5, 150, 105, 0.5);
    }

    .auth-submit-register:hover {
      background-color: #10b981;
    }

    @media (min-width: 900px) {
      body.auth-body {
        padding: 2.5rem 3.5rem;
      }

      .auth-shell {
        display: grid;
        grid-template-columns: minmax(0, 1.15fr) minmax(400px, 456px);
        align-items: center;
        gap: clamp(3rem, 6vw, 6.5rem);
      }

      .auth-brand {
        align-items: flex-start;
        text-align: left;
        gap: 1.4rem;
        padding-right: 1rem;
      }

      .auth-brand-header {
        gap: 1.25rem;
      }

      .auth-logo-mark {
        width: 76px;
        height: 76px;
      }

      .auth-logo-img {
        width: 106px;
        height: 106px;
      }

      .auth-brand-rule {
        background: linear-gradient(90deg, rgba(59, 130, 246, 0.55), rgba(26, 38, 63, 0.15));
      }

      .auth-github-link {
        width: 3rem;
        height: 3rem;
      }

      .auth-card {
        max-width: none;
        min-height: clamp(540px, 68vh, 610px);
        padding: 3rem 2.6rem;
      }

      .auth-card-inner {
        gap: 2rem;
      }

      .auth-form {
        gap: 1.4rem;
      }
    }
  </style>
</head>
<body class="auth-body">
  <main class="auth-shell">
    <!-- SOL ALAN: MARKA, AÇIKLAMA VE GITHUB BAĞLANTISI -->
    <section class="auth-brand" aria-label="FilmTrack">
      <div class="auth-brand-header">
        <div class="auth-logo-mark">
          <img src="{{ url_for('static', filename='posters/logo.png') }}" alt="FilmTrack" class="auth-logo-img">
        </div>
        <h1 class="auth-brand-title">FilmTrack</h1>
      </div>

      <p class="auth-brand-tagline">Kişisel film ve dizi arşivin.</p>

      <div class="auth-brand-rule" aria-hidden="true"></div>

      <a
        href="https://github.com/azizinleyen/FilmTrack"
        target="_blank"
        rel="noopener noreferrer"
        class="auth-github-link"
        title="GitHub — azizinleyen/FilmTrack"
        aria-label="FilmTrack GitHub deposuna git"
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 0.297C5.37 0.297 0 5.67 0 12.297c0 5.303 3.438 9.8 8.205 11.385 0.6 0.113 0.82-0.258 0.82-0.577 0-0.285-0.01-1.04-0.015-2.04-3.338 0.724-4.042-1.61-4.042-1.61-0.546-1.385-1.335-1.755-1.335-1.755-1.087-0.744 0.084-0.729 0.084-0.729 1.205 0.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495 0.998 0.108-0.776 0.417-1.305 0.76-1.605-2.665-0.3-5.466-1.332-5.466-5.93 0-1.31 0.465-2.38 1.235-3.22-0.135-0.303-0.54-1.523 0.105-3.176 0 0 1.005-0.322 3.3 1.23 0.96-0.267 1.98-0.399 3-0.405 1.02 0.006 2.04 0.138 3 0.405 2.28-1.552 3.285-1.23 3.285-1.23 0.645 1.653 0.24 2.873 0.12 3.176 0.765 0.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92 0.42 0.36 0.81 1.096 0.81 2.22 0 1.606-0.015 2.896-0.015 3.286 0 0.315 0.21 0.69 0.825 0.57C20.565 22.092 24 17.592 24 12.297 24 5.67 18.627 0.297 12 0.297z"/>
        </svg>
      </a>
    </section>

    <!-- SAĞ ALAN: GİRİŞ / KAYIT KARTI -->
    <section class="auth-card" aria-label="Giriş ve Kayıt">
      <div class="auth-card-inner">
        <h2 class="auth-card-title">FilmTrack Girişi</h2>

        {% if error %}
        <div class="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs rounded-xl text-center font-medium">
          {{ error }}
        </div>
        {% endif %}

        <div class="auth-tabs">
          <button id="tab-login" type="button" onclick="showTab('login')" class="auth-tab-btn is-active-login">Giriş Yap</button>
          <button id="tab-register" type="button" onclick="showTab('register')" class="auth-tab-btn">Kayıt Ol</button>
        </div>

        <!-- GİRİŞ FORMU -->
        <form id="form-login" method="POST" action="/login" class="auth-form">
          <input type="hidden" name="csrf_token" value="{{ csrf_token }}">
          <div>
            <label for="login-username" class="auth-label">Kullanıcı Adı</label>
            <input id="login-username" type="text" name="username" required autocomplete="username" class="auth-input">
          </div>
          <div>
            <label for="login-password" class="auth-label">Şifre</label>
            <input id="login-password" type="password" name="password" required autocomplete="current-password" class="auth-input">
          </div>

          <!-- OTURUMU AÇIK TUT ONAY KUTUSU -->
          <div class="auth-remember">
            <label>
              <input type="checkbox" name="remember" checked>
              <span>Oturumu açık tut (30 Gün)</span>
            </label>
          </div>

          <button type="submit" class="auth-submit auth-submit-login">Koleksiyona Giriş Yap</button>
        </form>

        <!-- KAYIT FORMU -->
        <form id="form-register" method="POST" action="/register" class="auth-form hidden">
          <input type="hidden" name="csrf_token" value="{{ csrf_token }}">
          <div>
            <label for="register-username" class="auth-label">Kullanıcı Adı</label>
            <input id="register-username" type="text" name="username" required autocomplete="username" placeholder="Örn: kullanici" class="auth-input">
          </div>
          <div>
            <label for="register-password" class="auth-label">Şifre Belirleyin</label>
            <input id="register-password" type="password" name="password" required autocomplete="new-password" class="auth-input">
          </div>
          <div>
            <label for="register-confirm" class="auth-label">Şifre Tekrar</label>
            <input id="register-confirm" type="password" name="confirm_password" required autocomplete="new-password" class="auth-input">
          </div>
          <button type="submit" class="auth-submit auth-submit-register">Yeni Hesap Oluştur</button>
        </form>
      </div>
    </section>
  </main>

  <script>
    function showTab(type) {
      const fLog = document.getElementById('form-login');
      const fReg = document.getElementById('form-register');
      const tLog = document.getElementById('tab-login');
      const tReg = document.getElementById('tab-register');
      if (type === 'login') {
        fLog.classList.remove('hidden');
        fReg.classList.add('hidden');
        tLog.className = "auth-tab-btn is-active-login";
        tReg.className = "auth-tab-btn";
      } else {
        fReg.classList.remove('hidden');
        fLog.classList.add('hidden');
        tReg.className = "auth-tab-btn is-active-register";
        tLog.className = "auth-tab-btn";
      }
    }
  </script>
</body>
</html>
"""



# ==========================================
# ROUTES
# ==========================================
@app.route("/")
def index():
    return render_template("index.html", current_user=session["user"])


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "GET" and "user" in session:
        users = store().load_users()
        username = session["user"]
        if isinstance(username, str) and USERNAME.fullmatch(username) and username in users:
            return redirect(url_for("index"))
        session.clear()
    error = None
    if request.method == "POST":
        username = request.form.get("username", "").strip().lower()
        password = request.form.get("password", "")
        if len(username) > 100 or len(password) > 1024:
            error = "Kullanıcı adı veya şifre hatalı."
        else:
            users = store().load_users()
            entry = users.get(username)
            try:
                valid = bool(entry) and check_password_hash(entry["password"], password)
            except (ValueError, TypeError):
                valid = False
            if valid:
                session.clear()
                session["user"] = username
                session.permanent = bool(request.form.get("remember"))
                return redirect(url_for("index"))
            error = "Kullanıcı adı veya şifre hatalı."
    return render_template_string(AUTH_TEMPLATE, error=error)


@app.route("/register", methods=["POST"])
def register():
    username = request.form.get("username", "").strip().lower()
    password = request.form.get("password", "")
    confirm_password = request.form.get("confirm_password", "")
    if not 3 <= len(username) <= 50 or not USERNAME.fullmatch(username):
        return render_template_string(AUTH_TEMPLATE, error="Kullanıcı adı 3–50 karakter olmalı; harf, rakam, alt çizgi veya tire içerebilir."), 400
    if not 8 <= len(password) <= 1024:
        return render_template_string(AUTH_TEMPLATE, error="Yeni şifre en az 8 karakter olmalıdır."), 400
    if password != confirm_password:
        return render_template_string(AUTH_TEMPLATE, error="Şifreler birbiriyle uyuşmuyor."), 400
    password_hash = generate_password_hash(password)
    def add_user(users):
        if username in users:
            return False
        users[username] = {"password": password_hash}
        return True
    if not store().update_users(add_user):
        return render_template_string(AUTH_TEMPLATE, error="Bu kullanıcı adı zaten alınmış."), 409
    session.clear()
    session["user"] = username
    session.permanent = True
    # Empty collections stay virtual until the first intentional save.
    return redirect(url_for("index"))


@app.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect(url_for("login"))


@app.route("/api/counts")
def get_counts():
    return jsonify(library_counts())


@app.route("/api/<media_type>", methods=["GET"])
def get_media(media_type):
    if media_type not in MEDIA_TYPES:
        return api_error("Geçersiz kütüphane türü.")
    items = store().load_media(session["user"], media_type)
    return jsonify([present_item(item) for item in sort_media(items)])


@app.route("/api/<media_type>", methods=["POST"])
def save_single_media(media_type):
    if media_type not in MEDIA_TYPES:
        return api_error("Geçersiz kütüphane türü.")
    is_wishlist = media_type in WISHLIST_TYPES
    try:
        payload = validate_item(request.get_json(silent=True), require_rating=not is_wishlist)
    except ValueError as error:
        return api_error(str(error))
    username = session["user"]
    now_utc = datetime.now(timezone.utc)
    active_year = now_utc.year
    now_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    def update(items):
        existing = next((item for item in items if item["imdbID"] == payload["imdbID"]), None)
        if existing is None:
            existing = dict(payload)
            if "added_at" not in existing:
                existing["added_at"] = now_iso
            if not is_wishlist and "watched_year" not in existing:
                existing["watched_year"] = active_year
            items.append(existing)
        else:
            # Preserve metadata not represented by the edit form (including watched_year, added_at).
            existing.update(payload)
            if is_wishlist:
                existing.pop("user_rating", None)
                existing.pop("watched_year", None)
        items[:] = sort_media(items)
        return dict(existing), len(items)
    item, count = store().update_media(username, media_type, update)
    return jsonify({"success": True, "item": present_item(item),
                    "counts": library_counts({media_type: count})})


@app.route("/api/<media_type>/<imdb_id>", methods=["DELETE"])
def delete_single_media(media_type, imdb_id):
    if media_type not in MEDIA_TYPES or not MEDIA_ID.fullmatch(imdb_id):
        return api_error("Geçersiz kütüphane türü veya kimlik.")
    username = session["user"]
    def remove(items):
        items[:] = [item for item in items if item["imdbID"] != imdb_id]
        return len(items)
    count = store().update_media(username, media_type, remove)
    return jsonify({"success": True, "counts": library_counts({media_type: count})})


def search_arguments():
    query = request.args.get("q", "").strip()
    media_type = request.args.get("type", "movie").strip()
    try:
        page = int(request.args.get("page", "1"))
    except ValueError:
        raise ValueError("Geçersiz sonuç sayfası.") from None
    if len(query) > 200 or media_type not in ("movie", "series") or not 1 <= page <= 100:
        raise ValueError("Geçersiz arama veya sonuç sayfası.")
    return query, media_type, page


@app.route("/api/catalog/config")
def catalog_config():
    enabled = app.config["CATALOG_CLIENT"].tmdb_enabled
    return jsonify({"tmdb_enabled": enabled, "provider": "tmdb" if enabled else "omdb"})


@app.route("/api/catalog/search")
def catalog_search():
    try:
        query, kind, page = search_arguments()
    except ValueError as error:
        return api_error(str(error))
    if len(query) < 2:
        return jsonify({"Search": [], "Response": "False", "totalResults": "0"})
    return jsonify(app.config["CATALOG_CLIENT"].search(query, kind, page))


@app.route("/api/catalog/detail")
def catalog_detail():
    provider = request.args.get("provider", "omdb")
    item_id = request.args.get("id", "").strip()
    kind = request.args.get("type", "movie")
    query = request.args.get("q", "").strip()[:200]
    if provider not in ("tmdb", "omdb") or kind not in ("movie", "series"):
        return api_error("Geçersiz arama sağlayıcısı veya tür.")
    if provider == "omdb" and not IMDB_ID.fullmatch(item_id):
        return api_error("Geçersiz IMDb kimliği.")
    if provider == "tmdb" and (not re.fullmatch(r"[1-9]\d{0,9}", item_id)):
        return api_error("Geçersiz katalog kimliği.")
    return jsonify(app.config["CATALOG_CLIENT"].detail(provider, item_id, kind, query=query))


@app.route("/api/omdb/search")
def omdb_search():
    try:
        query, kind, page = search_arguments()
    except ValueError as error:
        return api_error(str(error))
    if len(query) < 2:
        return jsonify({"Search": [], "Response": "False", "totalResults": "0"})
    return jsonify(app.config["CATALOG_CLIENT"].omdb_search(query, kind, page))


@app.route("/api/omdb/detail")
def omdb_detail():
    imdb_id = request.args.get("id", "").strip()
    if not IMDB_ID.fullmatch(imdb_id):
        return api_error("Geçersiz IMDb kimliği.")
    return jsonify(app.config["CATALOG_CLIENT"].omdb_detail(imdb_id))


def _user_movie_index(username):
    watched = store().load_media(username, "movies")
    wishlist = store().load_media(username, "wishlist_movies")

    def build_sets(items):
        tmdb_ids = set()
        imdb_ids = set()
        title_years = set()
        for item in items:
            tid = item.get("tmdb_id")
            if type(tid) is int and tid > 0:
                tmdb_ids.add(tid)
            iid = item.get("imdbID")
            if isinstance(iid, str) and iid:
                imdb_ids.add(iid)
                if iid.startswith("custom_tmdb_"):
                    suffix = iid[len("custom_tmdb_"):]
                    if suffix.isdigit():
                        tmdb_ids.add(int(suffix))
            year = str(item.get("year") or "")[:4]
            for field in ("title", "localized_title", "original_title"):
                norm = normalize_match_title(item.get(field))
                if norm:
                    title_years.add((norm, year))
        return tmdb_ids, imdb_ids, title_years

    return build_sets(watched), build_sets(wishlist)


@app.route("/api/discover/surprise")
def discover_surprise():
    username = session["user"]
    (w_tmdb, w_imdb, w_ty), (wl_tmdb, wl_imdb, wl_ty) = _user_movie_index(username)
    exclude_tmdb = set(w_tmdb) | set(wl_tmdb)
    raw_exclude = request.args.get("exclude", "").strip()
    if raw_exclude:
        for part in raw_exclude.split(",")[:100]:
            part = part.strip()
            if part.isdigit():
                exclude_tmdb.add(int(part))
    movie = app.config["CATALOG_CLIENT"].surprise_movie(
        exclude_tmdb_ids=exclude_tmdb,
        exclude_imdb_ids=w_imdb | wl_imdb,
        exclude_title_years=w_ty | wl_ty,
    )
    return jsonify({"item": movie})


@app.route("/api/discover/trending")
def discover_trending():
    username = session["user"]
    (w_tmdb, _w_imdb, w_ty), (wl_tmdb, _wl_imdb, wl_ty) = _user_movie_index(username)
    items = app.config["CATALOG_CLIENT"].trending_movies_week()
    annotated = []
    for item in items:
        tid = item["tmdb_id"]
        year = item.get("year") or ""
        titles = {
            normalize_match_title(item.get(f))
            for f in ("title", "localized_title", "original_title")
            if item.get(f)
        }
        in_watched = tid in w_tmdb or any((t, year) in w_ty for t in titles if t)
        in_wishlist = (not in_watched) and (tid in wl_tmdb or any((t, year) in wl_ty for t in titles if t))
        annotated.append({
            **item,
            "status": "watched" if in_watched else ("wishlist" if in_wishlist else "none"),
        })
    return jsonify({"items": annotated})


@app.route("/api/discover/add-wishlist", methods=["POST"])
def discover_add_wishlist():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return api_error("Geçersiz istek gövdesi.")
    tmdb_id = body.get("tmdb_id")
    if type(tmdb_id) is not int or not 1 <= tmdb_id <= 9999999999:
        return api_error("Geçersiz TMDB kimliği.")
    record = app.config["CATALOG_CLIENT"].movie_for_wishlist(tmdb_id)
    try:
        payload = validate_item({
            "imdbID": record["imdbID"],
            "tmdb_id": record["tmdb_id"],
            "title": record["title"],
            "year": record["year"],
            "runtime": record["runtime_raw"] or record["runtime"],
            "director": record["director"],
            "actors": record["actors"],
            "imdb_rating": record["imdb_rating"],
            "plot": record["plot"],
            "tags": record["tags"],
            "notes": "",
            "poster": record["poster"],
        }, require_rating=False)
    except ValueError as error:
        return api_error(str(error))

    username = session["user"]
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    def update(items):
        existing = next(
            (it for it in items if it["imdbID"] == payload["imdbID"] or it.get("tmdb_id") == payload["tmdb_id"]),
            None,
        )
        if existing is None:
            existing = dict(payload)
            existing.setdefault("added_at", now_iso)
            items.append(existing)
        else:
            existing.update(payload)
            existing.pop("user_rating", None)
        items[:] = sort_media(items)
        return dict(existing), len(items)

    item, count = store().update_media(username, "wishlist_movies", update)
    return jsonify({
        "success": True,
        "item": present_item(item),
        "counts": library_counts({"wishlist_movies": count}),
    })


DEFAULT_YEARLY_GOAL_TARGET = 50


def _parse_runtime_minutes(value):
    if not isinstance(value, str):
        return 0
    text = value.strip().lower()
    if not text or text in ("n/a", "-") or "sezon" in text or "season" in text:
        return 0
    hm = re.search(r"(\d+)\s*(?:h|sa|saat)\s*(\d+)?\s*(?:m|min|dk)?", text)
    if hm:
        hours = int(hm.group(1))
        mins = int(hm.group(2) or 0)
        total = hours * 60 + mins
        return total if 0 < total <= 5000 else 0
    m = re.search(r"(\d+)\s*(?:min|dk|dakika)?\b", text)
    if m:
        minutes = int(m.group(1))
        return minutes if 0 < minutes <= 5000 else 0
    return 0


def _extract_release_year(value):
    if not isinstance(value, str):
        return None
    m = re.search(r"\b(19\d{2}|20\d{2})\b", value)
    return int(m.group(1)) if m else None


def _goal_for_year(meta, year, watched_items):
    goals = meta.get("goals") if isinstance(meta, dict) else {}
    entry = goals.get(str(year)) if isinstance(goals, dict) else None
    target = DEFAULT_YEARLY_GOAL_TARGET
    base_count = 0
    if isinstance(entry, dict):
        if type(entry.get("target")) is int and 1 <= entry["target"] <= 1000:
            target = entry["target"]
        if type(entry.get("base_count")) is int and 0 <= entry["base_count"] <= 10000:
            base_count = entry["base_count"]
    recorded = sum(1 for item in watched_items if item.get("watched_year") == year)
    current = base_count + recorded
    percent = min(100, round((current / target) * 100)) if target > 0 else 0
    return {
        "year": year,
        "target": target,
        "base_count": base_count,
        "recorded_count": recorded,
        "current_count": current,
        "percent": percent,
    }


def compute_user_summary(username):
    movies = store().load_media(username, "movies")
    series = store().load_media(username, "series")
    wishlist_movies = store().load_media(username, "wishlist_movies")
    wishlist_series = store().load_media(username, "wishlist_series")
    meta = store().load_meta(username)

    watched = movies + series
    total_watched = len(watched)
    movies_count = len(movies)
    series_count = len(series)

    ratings = [
        item["user_rating"]
        for item in watched
        if type(item.get("user_rating")) is int and 1 <= item["user_rating"] <= 10
    ]
    average_rating = round(sum(ratings) / len(ratings), 1) if ratings else None

    total_minutes = 0
    runtime_items = 0
    for item in watched:
        mins = _parse_runtime_minutes(item.get("runtime", ""))
        if mins > 0:
            total_minutes += mins
            runtime_items += 1
    total_hours = round(total_minutes / 60, 1) if total_minutes > 0 else 0

    rating_counter = Counter(ratings)
    rating_distribution = [{"rating": r, "count": rating_counter.get(r, 0)} for r in range(10, 0, -1)]

    genre_counter = Counter()
    director_counter = Counter()
    decade_counter = Counter()
    for item in watched:
        for tag in normalize_tags(item.get("tags", [])):
            genre_counter[tag] += 1
        director_raw = item.get("director", "")
        if isinstance(director_raw, str) and director_raw.strip() and director_raw.strip() not in ("N/A", "-"):
            for name in director_raw.split(","):
                clean_name = name.strip()
                if clean_name and clean_name not in ("N/A", "-"):
                    director_counter[clean_name] += 1
        yr = _extract_release_year(item.get("year", ""))
        if yr is not None:
            decade = (yr // 10) * 10
            decade_counter[decade] += 1

    top_genres = [{"name": name, "count": cnt} for name, cnt in genre_counter.most_common(8)]
    top_directors = [{"name": name, "count": cnt} for name, cnt in director_counter.most_common(6)]
    decades = [
        {"decade": f"{dec}'lar" if dec % 100 in (0, 10, 20, 30, 40, 60, 90) else f"{dec}'ler", "start": dec, "count": decade_counter[dec]}
        for dec in sorted(decade_counter.keys())
    ]

    active_year = datetime.now().year
    goal = _goal_for_year(meta, active_year, watched)

    movie_pct = round((movies_count / total_watched) * 100) if total_watched else 0
    series_pct = 100 - movie_pct if total_watched else 0

    return {
        "counts": {
            "movies": movies_count,
            "series": series_count,
            "wishlist_movies": len(wishlist_movies),
            "wishlist_series": len(wishlist_series),
            "wishlist": len(wishlist_movies) + len(wishlist_series),
        },
        "overview": {
            "total_watched": total_watched,
            "movies_count": movies_count,
            "series_count": series_count,
            "average_rating": average_rating,
            "total_minutes": total_minutes,
            "total_hours": total_hours,
            "runtime_items": runtime_items,
        },
        "goal": goal,
        "stats": {
            "media_split": {
                "movies": movies_count,
                "series": series_count,
                "movie_pct": movie_pct,
                "series_pct": series_pct,
            },
            "rating_distribution": rating_distribution,
            "top_genres": top_genres,
            "top_directors": top_directors,
            "decades": decades,
        },
    }


@app.route("/api/summary")
def get_summary():
    return jsonify(compute_user_summary(session["user"]))


@app.route("/api/goal", methods=["GET", "POST", "PUT"])
def manage_goal():
    username = session["user"]
    active_year = datetime.now().year
    if request.method == "GET":
        watched = store().load_media(username, "movies") + store().load_media(username, "series")
        meta = store().load_meta(username)
        return jsonify({"goal": _goal_for_year(meta, active_year, watched)})

    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return api_error("Geçerli bir hedef nesnesi gönderilmeli.")
    target = body.get("target")
    base_count = body.get("base_count", 0)
    year = body.get("year", active_year)
    if type(target) is not int or not 1 <= target <= 1000:
        return api_error("Yıllık hedef 1 ile 1000 arasında tam sayı olmalı.")
    if type(base_count) is not int or not 0 <= base_count <= 10000:
        return api_error("Başlangıç sayacı 0 ile 10000 arasında tam sayı olmalı.")
    if type(year) is not int or not 2000 <= year <= 2100:
        return api_error("Geçersiz hedef yılı.")

    def update(meta):
        goals = meta.setdefault("goals", {})
        goals[str(year)] = {"target": target, "base_count": base_count}
        return goals[str(year)]

    store().update_meta(username, update)
    summary = compute_user_summary(username)
    return jsonify({"success": True, "goal": summary["goal"], "summary": summary})


@app.route("/api/backup/export")
def export_backup():
    username = session["user"]
    fmt = request.args.get("format", "json").strip().lower()
    if fmt not in ("json", "csv"):
        return api_error("Desteklenmeyen dışa aktarma biçimi. 'json' veya 'csv' seçin.")

    movies = store().load_media(username, "movies")
    series = store().load_media(username, "series")
    wishlist_movies = store().load_media(username, "wishlist_movies")
    wishlist_series = store().load_media(username, "wishlist_series")
    meta = store().load_meta(username)
    stamp = datetime.now().strftime("%Y-%m-%d")

    if fmt == "json":
        payload = {
            "app": "FilmTrack",
            "schema_version": 1,
            "exported_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "user": username,
            "data": {
                "movies": movies,
                "series": series,
                "wishlist_movies": wishlist_movies,
                "wishlist_series": wishlist_series,
            },
            "meta": meta,
        }
        encoded = json.dumps(payload, ensure_ascii=False, indent=2)
        return Response(
            encoded,
            mimetype="application/json; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="filmtrack-yedek-{stamp}.json"'},
        )

    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for clean Turkish character support in Excel
    writer = csv.writer(buf)
    writer.writerow([
        "Liste", "Tür", "IMDb ID", "Başlık", "Yıl", "Süre",
        "Yönetmen / Yapımcı", "Türler / Etiketler", "Puanım", "IMDb Puanı",
        "İzlenme Yılı", "Kişisel Not",
    ])
    sections = (
        ("Arşiv", "Film", movies),
        ("Arşiv", "Dizi", series),
        ("İstek Listesi", "Film", wishlist_movies),
        ("İstek Listesi", "Dizi", wishlist_series),
    )
    for list_label, kind_label, items in sections:
        for item in items:
            writer.writerow([
                list_label,
                kind_label,
                item.get("imdbID", ""),
                item.get("title", ""),
                item.get("year", ""),
                item.get("runtime", ""),
                item.get("director", ""),
                ", ".join(normalize_tags(item.get("tags", []))),
                item.get("user_rating", ""),
                item.get("imdb_rating", ""),
                item.get("watched_year", ""),
                item.get("notes", ""),
            ])
    return Response(
        buf.getvalue(),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="filmtrack-yedek-{stamp}.csv"'},
    )


def _validate_backup_payload(raw_backup):
    if not isinstance(raw_backup, dict):
        raise ValueError("Yedek dosyası geçerli bir JSON nesnesi değil.")
    data_section = raw_backup.get("data")
    if not isinstance(data_section, dict):
        raise ValueError("Yedek dosyasında 'data' bölümü eksik veya geçersiz.")

    cleaned_collections = {}
    for media_type in MEDIA_TYPES:
        raw_list = data_section.get(media_type, [])
        if raw_list is None:
            raw_list = []
        if not isinstance(raw_list, list):
            raise ValueError(f"Yedek dosyasındaki '{media_type}' alanı bir liste olmalı.")
        if len(raw_list) > 5000:
            raise ValueError(f"'{media_type}' listesi izin verilen sınırı aşıyor.")
        is_wishlist = media_type in WISHLIST_TYPES
        validated = []
        seen_ids = set()
        for idx, raw_item in enumerate(raw_list, start=1):
            if not isinstance(raw_item, dict):
                raise ValueError(f"'{media_type}' içinde {idx}. kayıt geçersiz.")
            candidate = dict(raw_item)
            # Strip display-only fields that older exports might contain.
            candidate.pop("poster_local", None)
            if "poster" in candidate and candidate["poster"]:
                if safe_poster_url(candidate["poster"]) is None:
                    candidate["poster"] = ""
            try:
                clean_item = validate_item(candidate, require_rating=not is_wishlist)
            except ValueError as err:
                raise ValueError(f"'{media_type}' ({idx}. kayıt): {err}") from None
            if is_wishlist:
                clean_item.pop("user_rating", None)
                clean_item.pop("watched_year", None)
            if clean_item["imdbID"] in seen_ids:
                continue
            seen_ids.add(clean_item["imdbID"])
            validated.append(clean_item)
        cleaned_collections[media_type] = validated

    cleaned_goals = {}
    raw_meta = raw_backup.get("meta")
    if raw_meta is not None:
        if not isinstance(raw_meta, dict):
            raise ValueError("Yedek dosyasındaki 'meta' alanı geçersiz.")
        raw_goals = raw_meta.get("goals", {})
        if raw_goals is not None:
            if not isinstance(raw_goals, dict):
                raise ValueError("Yedek dosyasındaki hedef verileri geçersiz.")
            for y_key, entry in raw_goals.items():
                if not isinstance(y_key, str) or not re.fullmatch(r"20\d{2}", y_key) or not isinstance(entry, dict):
                    continue
                target = entry.get("target")
                base_count = entry.get("base_count", 0)
                if type(target) is int and 1 <= target <= 1000 and type(base_count) is int and 0 <= base_count <= 10000:
                    cleaned_goals[y_key] = {"target": target, "base_count": base_count}

    return cleaned_collections, cleaned_goals


@app.route("/api/backup/restore", methods=["POST"])
def restore_backup():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return api_error("Geçersiz geri yükleme isteği.")
    mode = body.get("mode", "merge")
    if mode not in ("merge", "overwrite"):
        return api_error("Geri yükleme modu 'merge' veya 'overwrite' olmalı.")
    try:
        collections, goals = _validate_backup_payload(body.get("backup"))
    except ValueError as error:
        return api_error(str(error), 400, "invalid_backup")

    username = session["user"]
    restored_counts = {}
    for media_type in MEDIA_TYPES:
        incoming = collections[media_type]
        def apply_collection(existing_items, incoming_items=incoming):
            if mode == "overwrite":
                existing_items[:] = sort_media([dict(it) for it in incoming_items])
                return len(existing_items)
            by_id = {it["imdbID"]: it for it in existing_items}
            added = 0
            for item in incoming_items:
                if item["imdbID"] not in by_id:
                    existing_items.append(dict(item))
                    by_id[item["imdbID"]] = item
                    added += 1
            existing_items[:] = sort_media(existing_items)
            return added
        restored_counts[media_type] = store().update_media(username, media_type, apply_collection)

    if goals or mode == "overwrite":
        def apply_meta(meta):
            if mode == "overwrite":
                meta["goals"] = dict(goals)
            else:
                target_goals = meta.setdefault("goals", {})
                for y_key, entry in goals.items():
                    if y_key not in target_goals:
                        target_goals[y_key] = dict(entry)
            return True
        store().update_meta(username, apply_meta)

    summary = compute_user_summary(username)
    return jsonify({
        "success": True,
        "mode": mode,
        "restored": restored_counts,
        "counts": summary["counts"],
        "summary": summary,
    })


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000)

