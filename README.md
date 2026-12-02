<div align="center">
  <img src="static/posters/logo.png" alt="FilmTrack logo" width="76" />
  <h1>FilmTrack</h1>
  <p><strong>A personal movie and TV show archive built around the joy of collecting.</strong></p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3b82f6.svg" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Python-3.9%2B-3776AB?logo=python&logoColor=white" alt="Python 3.9+" />
    <img src="https://img.shields.io/badge/Flask-3-0f172a?logo=flask&logoColor=white" alt="Flask 3" />
  </p>
  <p>
    <a href="https://filmtrack.pythonanywhere.com/"><strong>Try Live App ↗</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="#interface-walkthrough">Walkthrough</a>
    &nbsp;&middot;&nbsp;
    <a href="#features">Features</a>
    &nbsp;&middot;&nbsp;
    <a href="#quick-start">Self-Host</a>
  </p>
</div>

<p align="center">
  <img src="docs/screenshots/hero-overview.png" alt="FilmTrack movies archive list view with personal ratings, IMDb scores, filters, and yearly watch goal" width="100%" />
</p>

FilmTrack brings everything you have watched—and everything you plan to watch—into one quiet, focused workspace. Rather than treating films and series like rows in a disposable checklist, it is designed for people who enjoy curating a personal library: attaching your own 1–10 ratings, leaving notes and memories on individual titles, organizing with custom tags, and browsing your collection visually.

The live app at **[filmtrack.pythonanywhere.com](https://filmtrack.pythonanywhere.com/)** is open to everyone—create a free account and start building your collection right away, or self-host your own instance using the [Quick Start](#quick-start) guide below.

> [!NOTE]
> The web interface and built-in genre tags are currently in Turkish, while catalog search supports both English/original and Turkish titles.

---

## Why FilmTrack

Most tracking platforms either feel like noisy social networks or bare-bones spreadsheets. FilmTrack sits in between as a lightweight, personal-first archive—ready to use live or easy to self-host:

- **Built for collectors:** Personal ratings, notes, custom tags, poster-first gallery browsing, and archive analytics turn watch tracking into a curated shelf you actually want to revisit.
- **Zero-database simplicity:** Every user's library, watchlist, and yearly goals are stored in atomic, file-locked JSON files—no database server to maintain, and full portability via one-click JSON/CSV backups.
- **Self-contained frontend:** Prebuilt Tailwind CSS with locally vendored Lucide icons and Flowbite components—no Node.js build pipeline required to run the app.

---

## Interface Walkthrough

A quick tour of FilmTrack's interface, personal archive workflow, and discovery tools:

<!-- DEMO_VIDEO_START -->
[filmtrack-walkthrough.webm](https://github.com/user-attachments/assets/4a78af77-653b-4050-8eb8-f6fa5484f3ac)
<!-- DEMO_VIDEO_END -->

---

## Features

### Personal Archive & Watchlist

- **Separate Movie & TV Libraries:** Dedicated spaces for watched movies and TV series (the interface dynamically shifts between *FilmTrack* and *DiziTrack*), plus a tabbed **Watchlist** split into Movies and Series.
- **Two Views:** Switch between a structured **List View** (full table on desktop, responsive cards on mobile) and a poster-focused **Gallery View** with a scrollable filmstrip and full synopsis/notes panel.
- **One-Click Promotion:** Move any movie or show from your Watchlist straight into your watched collection once you finish it, adding your personal rating and notes in the same step.
- **Ratings, Notes & Custom Tags:** Score titles from 1 to 10 alongside IMDb ratings, write personal reflections (with inline hover previews in the list), and organize entries using normalized genres and custom tags.
- **Catalog Lookup + Manual Entry:** Two-step add flow that fetches posters, directors/creators, cast, runtime, plot, and ratings from TMDB and OMDb—with a manual entry fallback for obscure or unlisted titles.

<p align="center">
  <img src="docs/screenshots/gallery-view.png" alt="FilmTrack Gallery View displaying Fight Club details, synopsis, personal notes, and collection poster filmstrip" width="100%" />
  <br />
  <sub><em>Gallery View — poster-first detail card with metadata, personal notes, and scrollable collection filmstrip.</em></sub>
</p>

### Discovery

- **What to Watch (*Ne İzlesem*):** Randomly picks a title from your own watchlist when you cannot decide what to play next, with instant re-roll and direct jump to its gallery card.
- **Surprise Me (*Beni Şaşırt*):** Surfaces a random critically acclaimed movie from TMDB (7.5+ average rating, 2,500+ votes) while automatically excluding titles already in your archive or watchlist, with one-click watchlist saving.
- **Weekly Trending (*Haftanın Trendleri*):** Browse TMDB's weekly trending films with live status badges showing whether a title is already watched or in your watchlist.

<p align="center">
  <img src="docs/screenshots/weekly-trending.png" alt="FilmTrack Weekly Trending view showing popular TMDB movies with ratings and one-click watchlist buttons" width="100%" />
  <br />
  <sub><em>Weekly Trending — explore what is popular on TMDB and add titles to your watchlist in one click.</em></sub>
</p>

<p align="center">
  <img src="docs/screenshots/surprise-me.png" alt="FilmTrack Surprise Me discovery modal recommending Cinema Paradiso with re-roll and add to watchlist actions" width="100%" />
  <br />
  <sub><em>Surprise Me — random high-rated recommendations filtered against everything you have already seen or saved.</em></sub>
</p>

### Search, Filtering & Sorting
- **Instant Local Search:** Filter your active library by title, director/creator, cast, tags, or notes—plus inline score queries such as `rating:9`, `score:8`, or `puan:10`.
- **Flexible Rating Filters:** Filter by either your personal rating or IMDb score using quick presets (`10`, `9+`, `8.5+`, `8+`, `7+`, `<7`) or custom expressions (`7-9`, `7.5-9.2`, `6+`, `<=7`, `5`).
- **Multi-Genre & Sort Controls:** Combine searchable genre filters with sorting by default rank, most recently added, personal rating, IMDb score, release year (newest/oldest), or alphabetical order.

### Goals, Insights & Backups
- **Yearly Watch Goal:** Set an annual viewing target (with an optional starting offset for titles watched earlier in the year) tracked persistently in the sidebar.
- **Archive Statistics:** Pure-CSS visual breakdown of total watched titles, average personal rating, estimated hours watched, rating distribution, top genres, top directors, and release decades.
- **Export & Restore:** Download your entire archive, watchlist, notes, and goals as a timestamped `.json` backup or an Excel-compatible `.csv` file (UTF-8 with BOM). Restore `.json` backups in **Merge** (preserve existing entries, add missing ones) or **Overwrite** mode.

### Security & Multi-User Support
- **Isolated User Accounts:** Registration and login with Werkzeug password hashing and optional 30-day persistent sessions.
- **Hardened Defaults:** CSRF token verification on all state-changing requests, `HttpOnly` and `SameSite=Lax` cookies, automatic `Secure` cookies over HTTPS, rate limiting on authentication and catalog lookups, strict input validation, and server-side API key isolation.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Backend | Python 3, Flask 3, Werkzeug, Requests |
| Storage | Transactional JSON files with cross-platform file locking (`fcntl` / `msvcrt`) and atomic writes |
| Metadata APIs | TMDB API v3 (primary search, discovery, trending) and OMDb API (IMDb ratings, runtimes, fallback search) with in-memory TTL caching |
| Frontend | Jinja2, Vanilla JavaScript, prebuilt Tailwind CSS, Lucide Icons, Flowbite |
| Deployment | Local Flask dev server or any WSGI host (includes `flask_app.py` entry point for PythonAnywhere) |

---

## Quick Start

### Prerequisites
- Python 3.9 or newer
- A [TMDB API](https://www.themoviedb.org/settings/api) Read Access Token (or API Key) and/or an [OMDb API](https://www.omdbapi.com/apikey.aspx) key

### 1. Clone and Install

```bash
git clone https://github.com/azizinleyen/FilmTrack.git
cd FilmTrack
python3 -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### 2. Configure Credentials

FilmTrack reads API credentials from environment variables or an optional `.filmtrack-api.env` file in the project root (ignored by Git via `*.env`). Existing environment variables always take precedence.

Create `.filmtrack-api.env` for your metadata providers:

```env
TMDB_API_READ_ACCESS_TOKEN=your_tmdb_v4_read_access_token
OMDB_API_KEY=your_omdb_api_key
```

Supported configuration variables:

| Variable | Where to set | Purpose |
| --- | --- | --- |
| `TMDB_API_READ_ACCESS_TOKEN` (or `TMDB_API_KEY`) | Env var or `.filmtrack-api.env` | Enables TMDB catalog search, *Surprise Me*, and *Weekly Trending* |
| `OMDB_API_KEY` | Env var or `.filmtrack-api.env` | Enriches titles with IMDb ratings and runtimes; acts as fallback search if TMDB is unset |
| `SECRET_KEY` | Environment variable only | Signs Flask session cookies; recommended in production (if unset, a random key is auto-generated and saved in `.runtime/secret_key`) |
| `SESSION_COOKIE_SECURE` | Environment variable only | Set to `true` when serving strictly over HTTPS |

> [!NOTE]
> `.filmtrack-api.env` only accepts the API key variables (`TMDB_API_READ_ACCESS_TOKEN`, `TMDB_READ_ACCESS_TOKEN`, `TMDB_API_KEY`, `OMDB_API_KEY`). Always set `SECRET_KEY` and `SESSION_COOKIE_SECURE` as standard environment variables.

Generate a strong `SECRET_KEY`:

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

### 3. Run Locally

```bash
export SECRET_KEY="your-generated-secret-key"
python3 app.py
```

Open `http://127.0.0.1:5000` in your browser. User accounts and collection files will be created automatically under `data/` on first save.

---

## Usage Guide

1. **Create an account:** On first visit, switch to the **Register (*Kayıt Ol*)** tab and create a username (3–50 characters) and password (minimum 8 characters).
2. **Add your first title:** Click **Add Movie (*Film Ekle*)** or switch to **Series (*Diziler*)** and click **Add Series (*Dizi Ekle*)**.
   - **Step 1:** Search by title (English or Turkish) and pick a result from the dropdown—or choose **Add Manually (*Elle ekle*)**.
   - **Step 2:** Drag the 1–10 slider to set your personal rating, write any personal notes, add custom tags, and save to your collection.
3. **Use the Watchlist:** Switch to **Watchlist (*İstek Listesi*)** to keep track of movies and series you want to watch next. Once you finish one, click the checkmark icon (**Watched / *İzledim***) to rate it and promote it straight into your watched archive.
4. **Browse & filter:**
   - Toggle between **List (*Liste*)** and **Gallery (*Galeri*)** in the top-right header, or click any row/card to open its full gallery view.
   - Use the top search bar to filter instantly (try typing `rating:10` or `puan:9` alongside keywords), and combine the **Sort (*Sırala*)**, **Rating (*Puan*)**, and **Genres (*Türler*)** menus—including custom ranges like `7-9` or `8.5+`.
5. **Discover what to watch next:**
   - Open **What to Watch (*Ne İzlesem*)** to pick a random title from your watchlist.
   - Open **Surprise Me (*Beni Şaşırt*)** to roll a highly rated film you have not seen yet and add it to your watchlist in one click.
   - Open **Weekly Trending (*Haftanın Trendleri*)** to explore what is popular this week on TMDB.
6. **Track goals & back up your archive:** Click the yearly progress bar at the bottom of the sidebar to adjust your annual target, open **Stats (*İstatistikler*)** for collection breakdowns, or open **Backup (*Yedekle*)** to export JSON/CSV snapshots and restore them anytime.

---

## Project Structure

```text
FilmTrack/
├── app.py               # Flask routes, auth, CSRF/rate limiting, stats, and backup APIs
├── catalog.py           # TMDB & OMDb clients, genre normalization, discovery, and TTL cache
├── storage.py           # Atomic, file-locked JSON persistence layer
├── settings.py          # Strict loader for optional .filmtrack-api.env credentials
├── flask_app.py         # WSGI compatibility entry point (e.g., PythonAnywhere)
├── requirements.txt     # Python dependencies
├── docs/
│   └── screenshots/     # README visual assets
├── templates/
│   └── index.html       # Main single-page application template and modals
└── static/
    ├── app.js           # Client-side state, rendering, filtering, discovery, and modals
    ├── app.css          # Prebuilt Tailwind stylesheet and custom component rules
    ├── posters/         # App icon/logo assets (and optional local poster cache)
    └── vendor/          # Locally vendored Lucide and Flowbite scripts + licenses
```

---

## Built with AI

FilmTrack is an AI-assisted (*vibe coding*) project. The product vision, collector-oriented experience, feature design, and overall architecture were conceived and directed by the author, while the implementation was written collaboratively with AI coding assistants.

---

## Attribution

- This product uses the [TMDB API](https://www.themoviedb.org/) but is not endorsed or certified by TMDB.
- IMDb ratings and supplementary metadata are retrieved via the [OMDb API](https://www.omdbapi.com/).

---

## License

Distributed under the MIT License. See [`LICENSE`](LICENSE) for more information.

Third-party frontend assets vendored under `static/vendor/` retain their respective licenses (Flowbite: MIT, Lucide: ISC).
