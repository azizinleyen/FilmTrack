const NO_POSTER_SVG = "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='150' viewBox='0 0 100 150'%3E%3Crect width='100%25' height='100%25' fill='%23111a2e'/%3E%3Ctext x='50%25' y='50%25' fill='%2364748b' font-size='11' font-family='sans-serif' text-anchor='middle' dy='.3em'%3EAfi%C5%9F Yok%3C/text%3E%3C/svg%3E";

    let currentSection = 'movies'; // 'movies', 'series', 'wishlist' veya 'trending'
    let wishlistSubType = 'movies'; // 'movies' veya 'series'
    let currentMediaType = 'movies'; // 'movies', 'series', 'wishlist_movies' veya 'wishlist_series'
    let currentItems = [];
    const filterState = {
      search: '',
      genres: [],
      ratingSource: 'user', // 'user' | 'imdb'
      ratingRule: 'all',    // 'all' | '10' | '9+' | '8.5+' | '8+' | '7+' | 'under7' | 'custom'
      ratingCustom: null,   // { type, min?, max?, value?, display }
      sortBy: 'default',    // 'default' | 'added_desc' | 'user_rating_desc' | 'imdb_desc' | 'year_desc' | 'year_asc' | 'title_asc'
    };
    const SORT_OPTIONS = [
      { id: 'default', label: 'Varsayılan', wishlist: true },
      { id: 'added_desc', label: 'En Son Eklenen', wishlist: true },
      { id: 'user_rating_desc', label: 'Puanım (Yüksek → Düşük)', wishlist: false },
      { id: 'imdb_desc', label: 'IMDb (Yüksek → Düşük)', wishlist: true },
      { id: 'year_desc', label: 'Çıkış Yılı (Yeni → Eski)', wishlist: true },
      { id: 'year_asc', label: 'Çıkış Yılı (Eski → Yeni)', wishlist: true },
      { id: 'title_asc', label: 'Alfabetik (A → Z)', wishlist: true },
    ];
    const RATING_CHIPS = {
      user: [
        { id: 'all', label: 'Tümü' },
        { id: '10', label: '10' },
        { id: '9+', label: '9+' },
        { id: '8+', label: '8+' },
        { id: '7+', label: '7+' },
        { id: 'under7', label: '7 Altı' },
      ],
      imdb: [
        { id: 'all', label: 'Tümü' },
        { id: '8.5+', label: '8.5+' },
        { id: '8+', label: '8+' },
        { id: '7+', label: '7+' },
        { id: 'under7', label: '7 Altı' },
      ],
    };
    let openControlPopover = null; // null | 'sort' | 'rating'
    let genreDropdownSearchQuery = "";
    let currentView = 'list';
    let selectedGalleryItemId = null;
    let currentFormTags = [];
    let omdbDebounceTimer = null;
    let isEditMode = false;
    let isPromoteToWatched = false;
    let promoteSourceType = null;
    let suppressWishlistTabCallback = false;
    let discoveryModalMode = null; // null, 'what-to-watch', 'surprise'
    let discoveryRequestId = 0;
    let discoveryController = null;
    let discoveryReturnFocus = null;
    let discoveryBodyOverflow = '';
    let whatToWatchPool = [];
    let whatToWatchCurrent = null;
    let surpriseCurrent = null;
    let surpriseSeenIds = new Set();
    let surpriseAdding = false;
    let trendingItems = [];
    let trendingLoaded = false;
    let trendingRequestId = 0;
    let trendingController = null;
    const pendingTrendingAdds = new Set();
    let userSummary = null;
    let summaryRequestId = 0;
    let activeUtilityModalId = null;
    let utilityReturnFocus = null;
    let utilityBodyOverflow = '';
    let parsedBackupPayload = null;
    let backupRestoreInFlight = false;
    let goalSaveInFlight = false;
    let libraryRequestId = 0;
    let libraryController = null;
    let libraryReadyType = null;
    let countsRequestId = 0;
    let modalContextId = 0;
    let modalMediaType = null;
    let modalStep = 1;
    let modalReturnFocus = null;
    let modalFocusTimer = null;
    let modalBodyOverflow = '';
    let searchRequestId = 0;
    let searchController = null;
    let detailRequestId = 0;
    let detailController = null;
    let saveInFlight = false;
    const pendingDeletes = new Set();
    let catalogConfig = { tmdb_enabled: false, provider: 'omdb' };
    let catalogConfigState = 'loading';
    let catalogConfigError = null;
    let catalogConfigRequestId = 0;
    let desktopLayout = window.innerWidth >= 768;
    let iconFrame = null;
    let galleryStripKey = '';

    function isWishlistType(mediaType = currentMediaType) {
      return mediaType === 'wishlist_movies' || mediaType === 'wishlist_series';
    }

    function isMovieType(mediaType = currentMediaType) {
      return mediaType === 'movies' || mediaType === 'wishlist_movies';
    }

    function catalogSearchKind(mediaType = currentMediaType) {
      return isMovieType(mediaType) ? 'movie' : 'series';
    }

    function resolveMediaType(section = currentSection, subType = wishlistSubType) {
      if (section === 'wishlist') {
        return subType === 'series' ? 'wishlist_series' : 'wishlist_movies';
      }
      return section === 'series' ? 'series' : 'movies';
    }

    // Encode data in both HTML text and quoted attributes. User data stays unchanged.
    function escapeHtml(value) {
      return String(value ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[c]));
    }

    function validMediaId(value) {
      return typeof value === 'string' && /^(?:tt\d{7,12}|custom_[A-Za-z0-9_-]{1,100})$/.test(value);
    }

    function safePosterUrl(value) {
      if (typeof value !== 'string' || !value || value === 'N/A') return '';
      if (/^\/static\/posters\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(value)) return value;
      try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
        const host = url.hostname.toLowerCase();
        if (['m.media-amazon.com', 'ia.media-imdb.com', 'images-na.ssl-images-amazon.com',
             'images-eu.ssl-images-amazon.com', 'image.tmdb.org'].includes(host)) return url.href;
      } catch (_) { /* Untrusted or malformed image URL. */ }
      return '';
    }

    function posterSource(item) {
      return safePosterUrl(item.poster_local) || safePosterUrl(item.poster) || NO_POSTER_SVG;
    }

    function handlePosterError(img) {
      const fallback = safePosterUrl(img.dataset.fallback);
      img.onerror = null;
      if (fallback && img.src !== fallback) {
        img.onerror = () => { img.onerror = null; img.src = NO_POSTER_SVG; };
        img.src = fallback;
      } else img.src = NO_POSTER_SVG;
    }

    // Combine repeated icon work from the same render into one browser frame.
    function refreshIcons() {
      if (iconFrame !== null || typeof lucide === 'undefined') return;
      iconFrame = window.requestAnimationFrame(() => {
        iconFrame = null;
        if (typeof lucide !== 'undefined') lucide.createIcons();
      });
    }

    class ApiError extends Error {
      constructor(message, status = 0) { super(message); this.status = status; }
    }

    async function requestJson(url, options = {}) {
      const method = (options.method || 'GET').toUpperCase();
      const headers = { Accept: 'application/json', ...options.headers };
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        headers['X-CSRF-Token'] = document.querySelector('meta[name="csrf-token"]')?.content || '';
      }
      const response = await fetch(url, { ...options, method, headers, credentials: 'same-origin' });
      if (response.status === 401) throw new ApiError('Oturumunuz sona erdi. Tekrar giriş yapın; formdaki bilgileri önce kopyalayabilirsiniz.', 401);
      if (response.status === 403) throw new ApiError('Oturum doğrulaması yenilenmeli. Formdaki bilgileri kopyalayıp sayfayı yenileyin.', 403);
      let data;
      try { data = await response.json(); }
      catch (_) { throw new ApiError('Sunucu yanıtı okunamadı. Lütfen tekrar deneyin.', response.status); }
      if (!response.ok) {
        throw new ApiError(data.Error || data.error || 'İşlem tamamlanamadı. Lütfen tekrar deneyin.', response.status);
      }
      return data;
    }

    function showStatus(id, message = '', options = {}) {
      const element = document.getElementById(id);
      element.replaceChildren();
      element.classList.toggle('hidden', !message);
      element.setAttribute('role', options.error ? 'alert' : 'status');
      if (!message) return;
      const text = document.createElement('span');
      text.textContent = message;
      element.appendChild(text);
      if (options.login) {
        const link = document.createElement('a');
        link.href = '/login';
        link.className = 'ml-2 underline text-blue-300';
        link.textContent = 'Giriş yap';
        element.appendChild(link);
      } else if (options.retry) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ml-2 underline text-blue-300';
        button.textContent = 'Tekrar dene';
        button.addEventListener('click', () => fetchLibraryData());
        element.appendChild(button);
      }
    }

    function showError(id, error) {
      showStatus(id, error instanceof ApiError ? error.message : 'Bağlantı kurulamadı. Lütfen tekrar deneyin.', {
        error: true, login: error.status === 401, retry: id === 'library-status' && error.status !== 401
      });
    }

    function setDropdownVisible(visible) {
      document.getElementById('omdb-dropdown').classList.toggle('hidden', !visible);
      document.getElementById('omdb-search-input').setAttribute('aria-expanded', String(visible));
    }

    function cancelCatalogRequests() {
      clearTimeout(omdbDebounceTimer);
      ++searchRequestId;
      ++detailRequestId;
      searchController?.abort();
      detailController?.abort();
      document.getElementById('omdb-spinner').classList.add('hidden');
      document.getElementById('omdb-search-input').setAttribute('aria-busy', 'false');
    }

    function modalIsCurrent(context, mediaType, step = null) {
      return context === modalContextId && mediaType === modalMediaType && mediaType === currentMediaType &&
        !document.getElementById('item-modal').classList.contains('hidden') && (step === null || step === modalStep);
    }

    async function loadCatalogConfig() {
      const requestId = ++catalogConfigRequestId;
      catalogConfigState = 'loading';
      catalogConfigError = null;
      updateCatalogDescription();
      try {
        const config = await requestJson('/api/catalog/config');
        if (requestId !== catalogConfigRequestId) return;
        if (!config || typeof config.tmdb_enabled !== 'boolean' ||
            config.provider !== (config.tmdb_enabled ? 'tmdb' : 'omdb')) {
          throw new ApiError('Arama seçenekleri için geçerli bir yanıt alınamadı. Lütfen tekrar deneyin.');
        }
        catalogConfig = { tmdb_enabled: config.tmdb_enabled === true, provider: config.provider };
        catalogConfigState = 'ready';
        document.getElementById('tmdb-attribution').classList.toggle('hidden', !catalogConfig.tmdb_enabled);
        updateCatalogDescription();
      } catch (error) {
        if (requestId !== catalogConfigRequestId) return;
        catalogConfigState = 'error';
        catalogConfigError = error.status === 405 ?
          new ApiError('Sunucu arama ayarları isteğini kabul etmiyor (405). Sayfayı yenileyin; sorun sürerse site yöneticisine bildirin.', 405) : error;
        updateCatalogDescription();
        if (error.status === 401) showError('library-status', error);
      }
    }

    function updateCatalogDescription() {
      const targetType = modalMediaType || currentMediaType;
      const isMovie = isMovieType(targetType);
      const isWishlist = isWishlistType(targetType);
      const description = document.getElementById('omdb-step1-desc');
      const input = document.getElementById('omdb-search-input');
      document.getElementById('catalog-provider-label').textContent = isMovie ? 'Film ara' : 'Dizi ara';
      description.replaceChildren();
      description.setAttribute('aria-live', 'polite');
      description.setAttribute('role', catalogConfigState === 'error' ? 'alert' : 'status');
      input.placeholder = isMovie ? 'Film adıyla arayın…' : 'Dizi adıyla arayın…';

      if (catalogConfigState === 'loading') {
        description.textContent = `${isMovie ? 'Film' : 'Dizi'} adını yazın. Arama seçenekleri kontrol ediliyor…`;
      } else if (catalogConfigState === 'error') {
        const message = catalogConfigError instanceof ApiError ? catalogConfigError.message : 'Bağlantı kurulamadı. Lütfen tekrar deneyin.';
        description.textContent = `Arama seçenekleri doğrulanamadı. ${message} Aramayı yine de deneyebilir veya bilgileri elle ekleyebilirsiniz.`;
        const action = document.createElement(catalogConfigError?.status === 401 ? 'a' : 'button');
        action.className = 'ml-2 underline text-blue-300';
        if (catalogConfigError?.status === 401) {
          action.href = '/login';
          action.textContent = 'Giriş yap';
        } else {
          action.type = 'button';
          action.textContent = 'Yeniden kontrol et';
          action.addEventListener('click', () => loadCatalogConfig());
        }
        description.appendChild(action);
      } else if (catalogConfig.tmdb_enabled) {
        description.textContent = isWishlist
          ? `${isMovie ? 'Film' : 'Dizi'} adını İngilizce veya Türkçe yazın; seçtiğinizde otomatik olarak istek listenize eklenir.`
          : `${isMovie ? 'Film' : 'Dizi'} adını İngilizce veya Türkçe yazın; İngilizce aramada isim İngilizce, Türkçe aramada isim Türkçe gelir. Özet, süre ve türler her zaman Türkçe doldurulur.`;
        input.placeholder = isMovie ? 'Örn. Inception veya Esaretin Bedeli' : 'Örn. Dark veya Taht Oyunları';
      } else {
        description.textContent = isWishlist
          ? `${isMovie ? 'Film' : 'Dizi'} adını İngilizce yazın; listeden seçtiğinizde otomatik olarak istek listenize eklenir.`
          : `${isMovie ? 'Film' : 'Dizi'} adını İngilizce yazın, ardından doğru yapımı seçin. Bilgileri elle de ekleyebilirsiniz.`;
        input.placeholder = isMovie ? 'Örn. Dune' : 'Örn. Dark';
      }
    }

    // Mobil Kenar Çubuğu (Sidebar) Açma/Kapatma
    function toggleSidebar(open) {
      const sidebar = document.getElementById('app-sidebar');
      const backdrop = document.getElementById('sidebar-backdrop');
      if (open) {
        sidebar.classList.remove('-translate-x-full');
        backdrop.classList.remove('hidden');
        document.body.classList.add('overflow-hidden');
      } else {
        sidebar.classList.add('-translate-x-full');
        backdrop.classList.add('hidden');
        document.body.classList.remove('overflow-hidden');
      }
    }

    function sortMediaList(list) {
      return [...list].sort((a, b) => {
        const userA = Number(a.user_rating) || 0;
        const userB = Number(b.user_rating) || 0;
        if (userB !== userA) {
          return userB - userA;
        }
        const imdbA = parseFloat(a.imdb_rating) || 0;
        const imdbB = parseFloat(b.imdb_rating) || 0;
        return imdbB - imdbA;
      });
    }

    const GENRE_ALIASES_RAW = {
      'action': ['Aksiyon'],
      'aksiyon': ['Aksiyon'],
      'adventure': ['Macera'],
      'macera': ['Macera'],
      'action & adventure': ['Aksiyon', 'Macera'],
      'action and adventure': ['Aksiyon', 'Macera'],
      'aksiyon & macera': ['Aksiyon', 'Macera'],
      'aksiyon ve macera': ['Aksiyon', 'Macera'],
      'animation': ['Animasyon'],
      'animasyon': ['Animasyon'],
      'biography': ['Biyografi'],
      'biyografi': ['Biyografi'],
      'comedy': ['Komedi'],
      'komedi': ['Komedi'],
      'crime': ['Suç'],
      'suç': ['Suç'],
      'suc': ['Suç'],
      'documentary': ['Belgesel'],
      'belgesel': ['Belgesel'],
      'drama': ['Dram'],
      'dram': ['Dram'],
      'family': ['Aile'],
      'aile': ['Aile'],
      'kids': ['Çocuk'],
      'çocuk': ['Çocuk'],
      'çocuklar': ['Çocuk'],
      'fantasy': ['Fantastik'],
      'fantastik': ['Fantastik'],
      'fantazi': ['Fantastik'],
      'sci-fi': ['Bilim Kurgu'],
      'sci fi': ['Bilim Kurgu'],
      'scifi': ['Bilim Kurgu'],
      'science fiction': ['Bilim Kurgu'],
      'bilim-kurgu': ['Bilim Kurgu'],
      'bilim kurgu': ['Bilim Kurgu'],
      'sci-fi & fantasy': ['Bilim Kurgu', 'Fantastik'],
      'sci-fi and fantasy': ['Bilim Kurgu', 'Fantastik'],
      'bilim kurgu & fantazi': ['Bilim Kurgu', 'Fantastik'],
      'bilim-kurgu & fantazi': ['Bilim Kurgu', 'Fantastik'],
      'bilim kurgu & fantastik': ['Bilim Kurgu', 'Fantastik'],
      'bilim kurgu ve fantastik': ['Bilim Kurgu', 'Fantastik'],
      'film-noir': ['Kara Film'],
      'film noir': ['Kara Film'],
      'kara film': ['Kara Film'],
      'game-show': ['Yarışma'],
      'game show': ['Yarışma'],
      'yarışma': ['Yarışma'],
      'reality-tv': ['Reality'],
      'reality tv': ['Reality'],
      'reality': ['Reality'],
      'gerçeklik': ['Reality'],
      'soap': ['Pembe Dizi'],
      'pembe dizi': ['Pembe Dizi'],
      'talk-show': ['Talk Show'],
      'talk show': ['Talk Show'],
      'talk': ['Talk Show'],
      'history': ['Tarih'],
      'tarih': ['Tarih'],
      'horror': ['Korku'],
      'korku': ['Korku'],
      'music': ['Müzik'],
      'müzik': ['Müzik'],
      'muzik': ['Müzik'],
      'musical': ['Müzikal'],
      'müzikal': ['Müzikal'],
      'muzikal': ['Müzikal'],
      'mystery': ['Gizem'],
      'gizem': ['Gizem'],
      'news': ['Haber'],
      'haber': ['Haber'],
      'haberler': ['Haber'],
      'politics': ['Politik'],
      'politik': ['Politik'],
      'war': ['Savaş'],
      'savaş': ['Savaş'],
      'savas': ['Savaş'],
      'war & politics': ['Savaş', 'Politik'],
      'war and politics': ['Savaş', 'Politik'],
      'savaş & politik': ['Savaş', 'Politik'],
      'savaş ve politik': ['Savaş', 'Politik'],
      'romance': ['Romantik'],
      'romantik': ['Romantik'],
      'short': ['Kısa Film'],
      'kısa film': ['Kısa Film'],
      'tv movie': ['TV Filmi'],
      'tv film': ['TV Filmi'],
      'tv filmi': ['TV Filmi'],
      'sport': ['Spor'],
      'sports': ['Spor'],
      'spor': ['Spor'],
      'thriller': ['Gerilim'],
      'gerilim': ['Gerilim'],
      'western': ['Vahşi Batı'],
      'vahşi batı': ['Vahşi Batı'],
      'vahsi bati': ['Vahşi Batı'],
    };

    function foldGenreKey(value) {
      return String(value || '')
        .normalize('NFC')
        .trim()
        .replace(/[İIı]/g, 'i')
        .toLowerCase()
        .replace(/\s+/g, ' ');
    }

    const GENRE_ALIASES = Object.fromEntries(
      Object.entries(GENRE_ALIASES_RAW).map(([key, targets]) => [foldGenreKey(key), targets])
    );

    function normalizeTags(tags, maxItems = 50) {
      if (!Array.isArray(tags)) return [];
      const normalized = [];
      const seen = new Set();
      for (const raw of tags) {
        if (typeof raw !== 'string') continue;
        const cleaned = raw.normalize('NFC').trim();
        if (!cleaned || cleaned === 'N/A') continue;
        const key = foldGenreKey(cleaned);
        const mapped = GENRE_ALIASES[key] || [cleaned];
        for (const candidate of mapped) {
          const candidateKey = foldGenreKey(candidate);
          if (candidateKey && !seen.has(candidateKey)) {
            seen.add(candidateKey);
            normalized.push(candidate);
            if (normalized.length >= maxItems) return normalized;
          }
        }
      }
      return normalized;
    }

    function getTagStyle(tag) {
      return { bg: 'bg-slate-800/80', border: 'border-slate-700', text: 'text-slate-300', icon: 'tag' };
    }

    function getGenresDropdownInstance() {
      return window.FlowbiteInstances?.getInstance('Dropdown', 'genresDropdown') || null;
    }

    function hideGenresDropdown() {
      const instance = getGenresDropdownInstance();
      if (instance && instance.isVisible()) instance.hide();
    }

    function setupGenresDropdown() {
      if (!getGenresDropdownInstance() && typeof initFlowbite === 'function') {
        initFlowbite();
      }
      const instance = getGenresDropdownInstance();
      const chevron = document.getElementById('genres-chevron');
      if (instance) {
        instance.updateOnShow(() => {
          closeAllControlPopovers('genres');
          chevron?.classList.add('rotate-180');
          if (window.innerWidth >= 768) {
            setTimeout(() => document.getElementById('genre-dropdown-search')?.focus(), 20);
          }
        });
        instance.updateOnHide(() => {
          chevron?.classList.remove('rotate-180');
          if (genreDropdownSearchQuery) {
            clearGenreDropdownSearch();
          }
        });
      }
      document.addEventListener('click', event => {
        if (!openControlPopover) return;
        const sortWrap = document.getElementById('sort-control-wrapper');
        const ratingWrap = document.getElementById('rating-control-wrapper');
        if (openControlPopover === 'sort' && sortWrap && !sortWrap.contains(event.target)) {
          closeAllControlPopovers();
        } else if (openControlPopover === 'rating' && ratingWrap && !ratingWrap.contains(event.target)) {
          closeAllControlPopovers();
        }
      });
      document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        if (openControlPopover) {
          const prev = openControlPopover;
          closeAllControlPopovers();
          document.getElementById(prev === 'sort' ? 'sort-dropdown-btn' : 'rating-dropdown-btn')?.focus();
          return;
        }
        if (getGenresDropdownInstance()?.isVisible()) {
          hideGenresDropdown();
          document.getElementById('genresDropdownButton')?.focus();
        }
      });
    }

    function closeAllControlPopovers(except = null) {
      if (except !== 'sort') {
        document.getElementById('sort-popover')?.classList.add('hidden');
        document.getElementById('sort-dropdown-btn')?.setAttribute('aria-expanded', 'false');
        if (openControlPopover === 'sort') openControlPopover = null;
      }
      if (except !== 'rating') {
        document.getElementById('rating-popover')?.classList.add('hidden');
        document.getElementById('rating-dropdown-btn')?.setAttribute('aria-expanded', 'false');
        if (openControlPopover === 'rating') openControlPopover = null;
      }
      if (except !== 'genres') {
        hideGenresDropdown();
      }
    }

    function toggleControlPopover(kind) {
      if (kind !== 'sort' && kind !== 'rating') return;
      const isAlreadyOpen = openControlPopover === kind;
      closeAllControlPopovers(isAlreadyOpen ? null : kind);
      if (isAlreadyOpen) return;
      renderFilterControls();
      const popover = document.getElementById(kind === 'sort' ? 'sort-popover' : 'rating-popover');
      const btn = document.getElementById(kind === 'sort' ? 'sort-dropdown-btn' : 'rating-dropdown-btn');
      if (popover && btn) {
        popover.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
        openControlPopover = kind;
      }
      refreshIcons();
    }

    function filterGenreDropdownList(query) {
      genreDropdownSearchQuery = (query || '').trim();
      const clearBtn = document.getElementById('clear-genre-search-btn');
      if (clearBtn) clearBtn.classList.toggle('hidden', !genreDropdownSearchQuery);
      renderSidebar();
    }

    function clearGenreDropdownSearch() {
      const input = document.getElementById('genre-dropdown-search');
      if (input) input.value = '';
      filterGenreDropdownList('');
    }

    function getWishlistTabsInstance() {
      return window.FlowbiteInstances?.getInstance('Tabs', 'wishlist-tabs') || null;
    }

    function updateWishlistTabBadges(activeSubType = wishlistSubType) {
      const moviesCount = document.getElementById('wishlist-tab-movies-count');
      const seriesCount = document.getElementById('wishlist-tab-series-count');
      const activeBadgeClass = 'text-[11px] bg-blue-500/20 text-blue-300 font-semibold px-2 py-0.5 rounded-full';
      const inactiveBadgeClass = 'text-[11px] bg-slate-800 text-slate-400 font-semibold px-2 py-0.5 rounded-full';
      if (moviesCount) moviesCount.className = activeSubType === 'movies' ? activeBadgeClass : inactiveBadgeClass;
      if (seriesCount) seriesCount.className = activeSubType === 'series' ? activeBadgeClass : inactiveBadgeClass;
    }

    function setupWishlistTabs() {
      if (!getWishlistTabsInstance() && typeof initFlowbite === 'function') {
        initFlowbite();
      }
      const tabs = getWishlistTabsInstance();
      if (tabs) {
        tabs.updateOnShow((_instance, tab) => {
          const nextSubType = tab?.id === '#wishlist-panel-series' ? 'series' : 'movies';
          updateWishlistTabBadges(nextSubType);
          if (!suppressWishlistTabCallback && currentSection === 'wishlist' && wishlistSubType !== nextSubType) {
            switchWishlistSubType(nextSubType);
          }
        });
      } else {
        document.getElementById('wishlist-tab-movies')?.addEventListener('click', () => {
          if (currentSection === 'wishlist') switchWishlistSubType('movies');
        });
        document.getElementById('wishlist-tab-series')?.addEventListener('click', () => {
          if (currentSection === 'wishlist') switchWishlistSubType('series');
        });
      }
    }

    document.addEventListener("DOMContentLoaded", () => {
      // Sayfa yenilendiğinde hash kontrolü
      if (window.location.hash === '#galeri') {
        currentView = 'gallery';
        switchView('gallery', false);
      } else {
        history.replaceState({ view: 'list' }, '', window.location.pathname + window.location.search);
      }

      setupGenresDropdown();
      setupWishlistTabs();
      setupRatingWheel();
      renderFilterControls();
      fetchLibraryData();
      fetchUserSummary();
      setupOmdbSearchListener();
      loadCatalogConfig();
      setupMediaActions();
      refreshIcons();
    });

    // Mobil ve Tarayıcı Geri Tuşu Dinleyicisi
    window.addEventListener('popstate', (event) => {
      if (window.location.hash === '#galeri' || (event.state && event.state.view === 'gallery')) {
        switchView('gallery', false);
      } else {
        switchView('list', false);
      }
    });

    function applyCounts(counts) {
      if (!counts || !Number.isInteger(counts.movies) || !Number.isInteger(counts.series)) return;
      ++countsRequestId;
      document.getElementById('nav-movies-count').textContent = counts.movies;
      document.getElementById('nav-series-count').textContent = counts.series;
      const wishlistMovies = Number.isInteger(counts.wishlist_movies) ? counts.wishlist_movies : 0;
      const wishlistSeries = Number.isInteger(counts.wishlist_series) ? counts.wishlist_series : 0;
      const wishlistTotal = Number.isInteger(counts.wishlist) ? counts.wishlist : (wishlistMovies + wishlistSeries);
      const navWishlistCount = document.getElementById('nav-wishlist-count');
      if (navWishlistCount) navWishlistCount.textContent = wishlistTotal;
      const tabMoviesCount = document.getElementById('wishlist-tab-movies-count');
      if (tabMoviesCount) tabMoviesCount.textContent = wishlistMovies;
      const tabSeriesCount = document.getElementById('wishlist-tab-series-count');
      if (tabSeriesCount) tabSeriesCount.textContent = wishlistSeries;
    }

    async function updateLibraryCounts() {
      const requestId = ++countsRequestId;
      try {
        const counts = await requestJson('/api/counts');
        if (requestId === countsRequestId) applyCounts(counts);
      } catch (error) {
        if (requestId === countsRequestId) showError('library-status', error);
      }
    }

    function invalidateLibraryRequest() {
      ++libraryRequestId;
      libraryController?.abort();
    }

    async function fetchLibraryData(includeCounts = true) {
      const type = currentMediaType;
      invalidateLibraryRequest();
      const requestId = libraryRequestId;
      libraryController = new AbortController();
      document.getElementById('main-add-button').disabled = libraryReadyType !== type;
      const countsPromise = includeCounts ? updateLibraryCounts() : Promise.resolve();
      showStatus('library-status', 'Koleksiyon yükleniyor…');
      try {
        const data = await requestJson(`/api/${type}`, { signal: libraryController.signal });
        if (requestId !== libraryRequestId || type !== currentMediaType) return;
        if (!Array.isArray(data)) throw new ApiError('Koleksiyon yanıtı okunamadı. Tekrar deneyin.');
        currentItems = [...data];
        libraryReadyType = type;
        document.getElementById('main-add-button').disabled = false;
        if (!currentItems.some(item => item.imdbID === selectedGalleryItemId)) {
          selectedGalleryItemId = currentItems[0]?.imdbID || null;
        }
        renderSidebar();
        renderFilterControls();
        renderActiveView();
        showStatus('library-status');
      } catch (error) {
        if (error.name !== 'AbortError' && requestId === libraryRequestId && type === currentMediaType) {
          showError('library-status', error);
        }
      }
      await countsPromise;
    }

    function syncDiscoveryNavStyles() {
      const inactiveDiscoveryClass = "w-full flex items-center gap-2.5 px-3 py-2 rounded-xl font-medium text-xs text-slate-400/80 hover:text-slate-100 hover:bg-slate-800/40 border border-transparent transition-all";
      const activeDiscoveryClass = "w-full flex items-center gap-2.5 px-3 py-2 rounded-xl font-medium text-xs bg-blue-600/20 text-blue-400 border border-blue-500/30 transition-all";
      const wtwBtn = document.getElementById('nav-what-to-watch-btn');
      const surpBtn = document.getElementById('nav-surprise-btn');
      const trendBtn = document.getElementById('nav-trending-btn');
      if (wtwBtn) wtwBtn.className = discoveryModalMode === 'what-to-watch' ? activeDiscoveryClass : inactiveDiscoveryClass;
      if (surpBtn) surpBtn.className = discoveryModalMode === 'surprise' ? activeDiscoveryClass : inactiveDiscoveryClass;
      if (trendBtn) trendBtn.className = currentSection === 'trending' ? activeDiscoveryClass : inactiveDiscoveryClass;
    }

    function syncMediaChrome() {
      const isWishlist = currentSection === 'wishlist';
      const isTrending = currentSection === 'trending';
      const isMovie = isMovieType(currentMediaType);

      // Marka ve Arayüz Metinlerini Güncelle
      const brandLabel = (!isWishlist && !isTrending && !isMovie) ? "DiziTrack" : "FilmTrack";
      document.getElementById('page-title').innerText = isTrending
        ? "FilmTrack - Haftanın Trendleri"
        : (isWishlist ? "FilmTrack - İstek Listesi" : brandLabel);
      document.getElementById('brand-title').innerText = brandLabel;
      const mobileTitle = document.getElementById('mobile-brand-title');
      if (mobileTitle) mobileTitle.innerText = brandLabel;

      document.getElementById('add-btn-text').innerText = isMovie ? "Film Ekle" : "Dizi Ekle";
      document.getElementById('th-title-col').innerText = isMovie ? "Film Adı & Yıl" : "Dizi Adı & Yıl";
      document.getElementById('th-creator-col').innerText = isMovie ? "Yönetmen" : "Yaratıcı / Yönetmen";
      document.getElementById('th-rating-col')?.classList.toggle('hidden', isWishlist);
      document.getElementById('gallery-strip-title').innerText = isWishlist
        ? (isMovie ? "İstek Listesindeki Diğer Filmler" : "İstek Listesindeki Diğer Diziler")
        : (isMovie ? "Koleksiyondaki Diğer Filmler" : "Koleksiyondaki Diğer Diziler");

      const searchInput = document.getElementById('local-search-input');
      if (searchInput) {
        searchInput.placeholder = isTrending
          ? "Trendlerde ara..."
          : (isWishlist ? "İstek listesinde ara..." : "Koleksiyonunda ara...");
      }

      // Koleksiyon üst kontrolleri & görünümler
      document.getElementById('header-collection-controls')?.classList.toggle('hidden', isTrending);
      document.getElementById('view-trending')?.classList.toggle('hidden', !isTrending);
      if (isTrending) {
        document.getElementById('view-list')?.classList.add('hidden');
        document.getElementById('view-gallery')?.classList.add('hidden');
      } else {
        document.getElementById('view-list')?.classList.toggle('hidden', currentView !== 'list');
        document.getElementById('view-gallery')?.classList.toggle('hidden', currentView !== 'gallery');
      }

      // İstek Listesi Sekmeleri Görünürlüğü
      const tabsWrapper = document.getElementById('wishlist-tabs-wrapper');
      if (tabsWrapper) {
        tabsWrapper.classList.toggle('hidden', !isWishlist);
      }

      // Sidebar Aktif Sekme Stili
      const activeBtnClass = "w-full flex items-center justify-between px-3 py-2.5 rounded-xl font-medium text-xs md:text-sm bg-blue-600/20 text-blue-400 border border-blue-500/30 shadow-lg shadow-blue-900/20 transition-all";
      const inactiveBtnClass = "w-full flex items-center justify-between px-3 py-2.5 rounded-xl font-medium text-xs md:text-sm text-slate-400 hover:text-white hover:bg-slate-800/40 border border-transparent transition-all";
      const activeBadgeClass = "text-[11px] bg-blue-500/20 text-blue-300 font-semibold px-2 py-0.5 rounded-full";
      const inactiveBadgeClass = "text-[11px] bg-slate-800 text-slate-400 font-semibold px-2 py-0.5 rounded-full";

      const navItems = [
        { section: 'movies', btnId: 'nav-movies-btn', countId: 'nav-movies-count' },
        { section: 'series', btnId: 'nav-series-btn', countId: 'nav-series-count' },
        { section: 'wishlist', btnId: 'nav-wishlist-btn', countId: 'nav-wishlist-count' },
      ];
      navItems.forEach(({ section, btnId, countId }) => {
        const isActive = currentSection === section;
        const btn = document.getElementById(btnId);
        const badge = document.getElementById(countId);
        if (btn) btn.className = isActive ? activeBtnClass : inactiveBtnClass;
        if (badge) badge.className = isActive ? activeBadgeClass : inactiveBadgeClass;
      });
      syncDiscoveryNavStyles();
    }

    function resetFilterState(targetType = currentMediaType) {
      const isWishlist = isWishlistType(targetType);
      filterState.search = '';
      filterState.genres = [];
      filterState.ratingSource = isWishlist ? 'imdb' : 'user';
      filterState.ratingRule = 'all';
      filterState.ratingCustom = null;
      filterState.sortBy = 'default';
      genreDropdownSearchQuery = '';
      const genreSearchInput = document.getElementById('genre-dropdown-search');
      if (genreSearchInput) genreSearchInput.value = '';
      document.getElementById('clear-genre-search-btn')?.classList.add('hidden');
      const localInput = document.getElementById('local-search-input');
      if (localInput) localInput.value = '';
      document.getElementById('clear-search-btn')?.classList.add('hidden');
      const customRatingInput = document.getElementById('rating-custom-input');
      if (customRatingInput) customRatingInput.value = '';
      const customRatingErr = document.getElementById('rating-custom-error');
      if (customRatingErr) {
        customRatingErr.textContent = '';
        customRatingErr.classList.add('hidden');
      }
    }

    function resetAllFilters() {
      closeAllControlPopovers();
      resetFilterState(currentMediaType);
      renderSidebar();
      renderFilterControls();
      renderActiveView();
    }

    function activateLibrary(section, subType = 'movies', options = {}) {
      closeModal();
      closeDiscoveryModal();
      closeAllControlPopovers();
      currentSection = section;
      if (section === 'wishlist') {
        wishlistSubType = subType === 'series' ? 'series' : 'movies';
      }
      currentMediaType = resolveMediaType(currentSection, wishlistSubType);
      currentItems = [];
      libraryReadyType = null;
      galleryStripKey = '';
      resetFilterState(currentMediaType);
      selectedGalleryItemId = options.selectedId || null;

      if (options.view && currentView !== options.view) {
        switchView(options.view, true);
      }

      syncMediaChrome();

      if (section === 'wishlist') {
        const targetPanel = wishlistSubType === 'series' ? '#wishlist-panel-series' : '#wishlist-panel-movies';
        const tabs = getWishlistTabsInstance();
        if (tabs) {
          suppressWishlistTabCallback = true;
          try {
            tabs.show(targetPanel, true);
          } finally {
            suppressWishlistTabCallback = false;
          }
        }
        updateWishlistTabBadges(wishlistSubType);
      }

      if (window.innerWidth < 768) toggleSidebar(false);
      renderSidebar();
      renderFilterControls();
      renderActiveView();
      fetchLibraryData(false);
    }

    function switchMediaType(type) {
      if (!['movies', 'series', 'wishlist', 'trending'].includes(type)) return;
      if (type === 'trending') {
        closeModal();
        closeDiscoveryModal();
        closeAllControlPopovers();
        if (currentSection === 'trending') {
          if (window.innerWidth < 768) toggleSidebar(false);
          return;
        }
        currentSection = 'trending';
        filterState.search = '';
        document.getElementById('local-search-input').value = '';
        document.getElementById('clear-search-btn').classList.add('hidden');
        showStatus('library-status');
        syncMediaChrome();
        if (window.innerWidth < 768) toggleSidebar(false);
        fetchTrendingMovies(!trendingLoaded);
        return;
      }
      if (currentSection === type) {
        resetAllFilters();
        if (window.innerWidth < 768) toggleSidebar(false);
        return;
      }
      // İstek listesi açıldığında Filmler sekmesi varsayılan olarak açık gelir.
      activateLibrary(type, 'movies');
    }

    function switchWishlistSubType(subType) {
      if (!['movies', 'series'].includes(subType)) return;
      if (currentSection === 'wishlist' && wishlistSubType === subType) {
        resetAllFilters();
        return;
      }
      activateLibrary('wishlist', subType);
    }

    function resetToHome() {
      closeModal();
      closeDiscoveryModal();
      closeAllControlPopovers();
      if (currentView !== 'list') {
        switchView('list', true);
      }
      if (currentSection !== 'movies') {
        activateLibrary('movies', 'movies');
      } else {
        resetFilterState('movies');
        if (window.innerWidth < 768) toggleSidebar(false);
        renderSidebar();
        renderFilterControls();
        renderActiveView();
      }
      document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function handleLocalSearch(query) {
      filterState.search = (query || "").trim();
      const clearBtn = document.getElementById('clear-search-btn');
      if (filterState.search.length > 0) {
        clearBtn.classList.remove('hidden');
      } else {
        clearBtn.classList.add('hidden');
      }
      if (currentSection === 'trending') {
        renderTrendingView();
      } else {
        renderFilterControls();
        renderActiveView();
      }
    }

    function clearLocalSearch() {
      document.getElementById('local-search-input').value = '';
      handleLocalSearch('');
    }

    function parseSearchQuery(query) {
      let ratingFilter = null;
      let textFilter = query || '';

      const puanMatch = textFilter.match(/(?:puan|score|rating):\s*(\d+)/i);
      if (puanMatch) {
        ratingFilter = parseInt(puanMatch[1], 10);
        textFilter = textFilter.replace(puanMatch[0], '').trim();
      }

      return {
        ratingFilter,
        textFilter: textFilter.normalize('NFC').toLocaleLowerCase('tr-TR')
      };
    }

    function parseUserScore(item) {
      const v = item?.user_rating;
      if (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 10) return v;
      if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 1 && n <= 10) return n;
      }
      return null;
    }

    function parseImdbScore(item) {
      const raw = item?.imdb_rating;
      if (raw === null || raw === undefined) return null;
      const text = String(raw).trim();
      if (!text || text === 'N/A' || text === '-') return null;
      const n = parseFloat(text.replace(',', '.'));
      return Number.isFinite(n) && n > 0 && n <= 10 ? n : null;
    }

    function parseReleaseYear(item) {
      const match = String(item?.year || '').match(/\b(18\d{2}|19\d{2}|20\d{2}|21\d{2})\b/);
      return match ? parseInt(match[1], 10) : null;
    }

    function parseAddedTimestamp(item) {
      const raw = item?.added_at;
      if (typeof raw !== 'string' || !raw.trim()) return null;
      const ms = Date.parse(raw);
      return Number.isFinite(ms) ? ms : null;
    }

    function formatRatingNumber(num) {
      const rounded = Math.round(num * 10) / 10;
      return Number.isInteger(rounded) ? String(rounded) : String(rounded);
    }

    // Desteklenen biçimler: "7-9", "7.5-9.2", "6+", ">=7", ">7", "7-", "<=7", "<7", "5", "8.4"
    function parseCustomRatingExpr(raw) {
      const text = String(raw || '').trim().replace(/,/g, '.').replace(/[–—]/g, '-');
      if (!text) return null;

      const validNum = s => {
        const n = Number(s);
        return Number.isFinite(n) && n >= 0 && n <= 10 ? Math.round(n * 10) / 10 : null;
      };

      // Aralık: "7-9" veya "7.5 - 9.2"
      const rangeMatch = text.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/);
      if (rangeMatch) {
        const a = validNum(rangeMatch[1]);
        const b = validNum(rangeMatch[2]);
        if (a === null || b === null) return null;
        const min = Math.min(a, b);
        const max = Math.max(a, b);
        return { type: 'range', min, max, display: `${formatRatingNumber(min)}-${formatRatingNumber(max)}` };
      }

      // En az: "6+" veya ">=6"
      const minMatch = text.match(/^(?:>=\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*\+)$/);
      if (minMatch) {
        const min = validNum(minMatch[1] || minMatch[2]);
        if (min === null) return null;
        return { type: 'min', min, display: `${formatRatingNumber(min)}+` };
      }

      // Büyüktür: ">7"
      const gtMatch = text.match(/^>\s*(\d+(?:\.\d+)?)$/);
      if (gtMatch) {
        const min = validNum(gtMatch[1]);
        if (min === null) return null;
        return { type: 'gt', min, display: `>${formatRatingNumber(min)}` };
      }

      // En fazla: "7-" veya "<=7"
      const maxMatch = text.match(/^(?:<=\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*-)$/);
      if (maxMatch) {
        const max = validNum(maxMatch[1] || maxMatch[2]);
        if (max === null) return null;
        return { type: 'max', max, display: `≤${formatRatingNumber(max)}` };
      }

      // Küçüktür: "<7"
      const ltMatch = text.match(/^<\s*(\d+(?:\.\d+)?)$/);
      if (ltMatch) {
        const max = validNum(ltMatch[1]);
        if (max === null) return null;
        return { type: 'lt', max, display: `<${formatRatingNumber(max)}` };
      }

      // Tam puan: "5" veya "8.4"
      const exactMatch = text.match(/^(\d+(?:\.\d+)?)$/);
      if (exactMatch) {
        const value = validNum(exactMatch[1]);
        if (value === null) return null;
        return { type: 'exact', value, display: formatRatingNumber(value) };
      }

      return null;
    }

    function matchesRatingRule(score, rule, customExpr = null) {
      if (rule === 'all') return true;
      if (score === null) return false;
      if (rule === 'custom' && customExpr) {
        if (customExpr.type === 'range') return score >= customExpr.min - 1e-6 && score <= customExpr.max + 1e-6;
        if (customExpr.type === 'min') return score >= customExpr.min - 1e-6;
        if (customExpr.type === 'gt') return score > customExpr.min + 1e-6;
        if (customExpr.type === 'max') return score <= customExpr.max + 1e-6;
        if (customExpr.type === 'lt') return score < customExpr.max - 1e-6;
        if (customExpr.type === 'exact') return Math.abs(score - customExpr.value) < 1e-6;
        return true;
      }
      if (rule === '10') return score === 10;
      if (rule === '9+') return score >= 9;
      if (rule === '8.5+') return score >= 8.5;
      if (rule === '8+') return score >= 8;
      if (rule === '7+') return score >= 7;
      if (rule === 'under7') return score < 7;
      return true;
    }

    function getActiveRatingDisplayLabel() {
      if (filterState.ratingRule === 'all') return null;
      if (filterState.ratingRule === 'custom' && filterState.ratingCustom) {
        return filterState.ratingCustom.display;
      }
      const source = isWishlistType(currentMediaType) ? 'imdb' : filterState.ratingSource;
      const chip = (RATING_CHIPS[source] || RATING_CHIPS.imdb).find(c => c.id === filterState.ratingRule);
      return chip ? chip.label : null;
    }

    function compareNullableNumber(a, b, desc = true) {
      if (a === null && b === null) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return desc ? b - a : a - b;
    }

    function hasNarrowingFilter() {
      return Boolean(filterState.search) || filterState.genres.length > 0 || filterState.ratingRule !== 'all';
    }

    function hasActiveFiltersOrSort() {
      return hasNarrowingFilter() || filterState.sortBy !== 'default';
    }

    function setSortBy(sortId) {
      if (!SORT_OPTIONS.some(opt => opt.id === sortId)) return;
      if (isWishlistType(currentMediaType) && sortId === 'user_rating_desc') return;
      filterState.sortBy = sortId;
      closeAllControlPopovers();
      renderFilterControls();
      renderActiveView();
    }

    function setRatingSource(source) {
      const isWishlist = isWishlistType(currentMediaType);
      const nextSource = isWishlist ? 'imdb' : (source === 'imdb' ? 'imdb' : 'user');
      if (filterState.ratingSource === nextSource) return;
      filterState.ratingSource = nextSource;
      filterState.ratingRule = 'all';
      filterState.ratingCustom = null;
      const customInput = document.getElementById('rating-custom-input');
      if (customInput) customInput.value = '';
      const errEl = document.getElementById('rating-custom-error');
      if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
      renderFilterControls();
      renderActiveView();
    }

    function setRatingFilter(rule) {
      const source = isWishlistType(currentMediaType) ? 'imdb' : filterState.ratingSource;
      const validChips = RATING_CHIPS[source] || RATING_CHIPS.imdb;
      if (!validChips.some(chip => chip.id === rule)) return;
      filterState.ratingSource = source;
      filterState.ratingRule = rule;
      filterState.ratingCustom = null;
      const customInput = document.getElementById('rating-custom-input');
      if (customInput) customInput.value = '';
      const errEl = document.getElementById('rating-custom-error');
      if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
      closeAllControlPopovers();
      renderFilterControls();
      renderActiveView();
    }

    function applyCustomRatingInput(event) {
      event.preventDefault();
      const input = document.getElementById('rating-custom-input');
      const errEl = document.getElementById('rating-custom-error');
      const raw = (input?.value || '').trim();
      if (!raw) {
        setRatingFilter('all');
        return;
      }
      const parsed = parseCustomRatingExpr(raw);
      if (!parsed) {
        if (errEl) {
          errEl.textContent = 'Geçerli biçim girin: örn. 7-9, 6+, 5 veya <7 (0–10 arası).';
          errEl.classList.remove('hidden');
        }
        return;
      }
      if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
      const source = isWishlistType(currentMediaType) ? 'imdb' : filterState.ratingSource;
      filterState.ratingSource = source;
      filterState.ratingRule = 'custom';
      filterState.ratingCustom = parsed;
      closeAllControlPopovers();
      renderFilterControls();
      renderActiveView();
    }

    function renderFilterControls() {
      const isWishlist = isWishlistType(currentMediaType);
      if (isWishlist) {
        if (filterState.ratingSource !== 'imdb') {
          filterState.ratingSource = 'imdb';
          if (filterState.ratingRule !== 'custom' && !RATING_CHIPS.imdb.some(c => c.id === filterState.ratingRule)) {
            filterState.ratingRule = 'all';
          }
        }
        if (filterState.sortBy === 'user_rating_desc') {
          filterState.sortBy = 'default';
        }
      }

      const activeBtnClass = 'inline-flex items-center justify-between gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold bg-blue-600/20 border border-blue-500/40 text-blue-300 hover:bg-blue-600/30 hover:text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-sm transition-all';
      const defaultBtnClass = 'inline-flex items-center justify-between gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold bg-app-sidebar border border-app-border text-slate-200 hover:bg-app-hover hover:text-white hover:border-slate-700 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-sm transition-all';

      // Koşullu Sıfırla butonu
      document.getElementById('reset-filters-btn')?.classList.toggle('hidden', !hasActiveFiltersOrSort());

      // Sırala butonu & menüsü
      const sortBtn = document.getElementById('sort-dropdown-btn');
      const isSortActive = filterState.sortBy !== 'default';
      if (sortBtn) sortBtn.className = isSortActive ? activeBtnClass : defaultBtnClass;

      const sortList = document.getElementById('sort-options-list');
      if (sortList) {
        sortList.replaceChildren();
        SORT_OPTIONS.filter(opt => !isWishlist || opt.wishlist).forEach(opt => {
          const isSelected = filterState.sortBy === opt.id;
          const li = document.createElement('li');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('role', 'menuitemradio');
          btn.setAttribute('aria-checked', String(isSelected));
          btn.onclick = () => setSortBy(opt.id);
          btn.className = `w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium border transition-all ${
            isSelected
              ? 'bg-blue-600/20 text-blue-300 border-blue-500/40 font-semibold'
              : 'bg-transparent border-transparent text-slate-300 hover:bg-app-hover hover:text-white'
          }`;
          btn.innerHTML = `<span>${escapeHtml(opt.label)}</span>${isSelected ? '<i data-lucide="check" class="w-3.5 h-3.5 text-blue-400 shrink-0"></i>' : ''}`;
          li.appendChild(btn);
          sortList.appendChild(li);
        });
      }

      // Puan butonu & popover
      const ratingBtn = document.getElementById('rating-dropdown-btn');
      const ratingLabel = document.getElementById('rating-btn-label');
      const clearRatingBtn = document.getElementById('clear-rating-filter-btn');
      const isRatingActive = filterState.ratingRule !== 'all';
      const activeSource = isWishlist ? 'imdb' : filterState.ratingSource;
      const activeDisplay = getActiveRatingDisplayLabel();

      if (ratingBtn) ratingBtn.className = isRatingActive ? activeBtnClass : defaultBtnClass;
      if (ratingLabel) {
        ratingLabel.textContent = isRatingActive && activeDisplay
          ? `${activeSource === 'user' ? 'Puanım' : 'IMDb'}: ${activeDisplay}`
          : 'Puan';
      }
      if (clearRatingBtn) clearRatingBtn.classList.toggle('hidden', !isRatingActive);

      const sourceTabs = document.getElementById('rating-source-tabs');
      const userTab = document.getElementById('rating-tab-user');
      const imdbTab = document.getElementById('rating-tab-imdb');
      if (sourceTabs && userTab && imdbTab) {
        if (isWishlist) {
          userTab.classList.add('hidden');
          sourceTabs.className = 'grid grid-cols-1 p-1 rounded-xl bg-app-sidebar border border-app-border';
          imdbTab.className = 'py-1.5 rounded-lg text-xs font-semibold bg-blue-600/20 text-blue-300 border border-blue-500/30 transition';
        } else {
          userTab.classList.remove('hidden');
          sourceTabs.className = 'grid grid-cols-2 gap-1 p-1 rounded-xl bg-app-sidebar border border-app-border';
          const tabActive = 'py-1.5 rounded-lg text-xs font-semibold bg-blue-600/20 text-blue-300 border border-blue-500/30 transition';
          const tabInactive = 'py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white border border-transparent transition';
          userTab.className = activeSource === 'user' ? tabActive : tabInactive;
          imdbTab.className = activeSource === 'imdb' ? tabActive : tabInactive;
        }
      }

      const chipsBox = document.getElementById('rating-chips-container');
      if (chipsBox) {
        chipsBox.replaceChildren();
        (RATING_CHIPS[activeSource] || RATING_CHIPS.imdb).forEach(chip => {
          const isSelected = filterState.ratingRule === chip.id;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('aria-pressed', String(isSelected));
          btn.onclick = () => setRatingFilter(chip.id);
          btn.className = `rating-chip${isSelected ? ' rating-chip-active' : ''}`;
          btn.textContent = chip.label;
          chipsBox.appendChild(btn);
        });
      }

      const customInput = document.getElementById('rating-custom-input');
      if (customInput) {
        customInput.placeholder = activeSource === 'imdb' ? 'Örn: 7.5-9, 8+, 7.2' : 'Örn: 7-9, 6+, 5';
        if (filterState.ratingRule === 'custom' && filterState.ratingCustom && document.activeElement !== customInput) {
          customInput.value = filterState.ratingCustom.display;
        }
      }

      refreshIcons();
    }

    // Merkezi Filtreleme ve Sıralama Hattı:
    // Ham Liste -> Arama -> Türler -> Puan Kaynağı & Eşiği -> Sıralama
    function applyFilters(sourceList = currentItems) {
      const isWishlist = isWishlistType(currentMediaType);
      const { ratingFilter, textFilter } = parseSearchQuery(filterState.search);
      const fold = value => String(value || '').normalize('NFC').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i');
      const foldedSearch = textFilter ? fold(textFilter) : '';
      const activeSource = isWishlist ? 'imdb' : filterState.ratingSource;

      // 1. Arama -> 2. Türler -> 3. Puan Kaynağı & Eşiği
      const filtered = sourceList.filter(item => {
        const itemTags = normalizeTags(item.tags || []);

        // 1. Arama
        if (ratingFilter !== null && !isWishlist) {
          if (parseUserScore(item) !== ratingFilter) return false;
        }
        if (foldedSearch) {
          const fields = [item.title, item.localized_title, item.original_title, item.director, item.actors, item.notes, ...itemTags];
          if (!fields.some(value => fold(value).includes(foldedSearch))) return false;
        }

        // 2. Türler
        if (filterState.genres.length > 0 && !filterState.genres.some(tag => itemTags.includes(tag))) {
          return false;
        }

        // 3. Puan Kaynağı & Eşiği (Hazır chipler + özel metin ifadesi)
        if (filterState.ratingRule !== 'all') {
          const score = activeSource === 'user' ? parseUserScore(item) : parseImdbScore(item);
          if (!matchesRatingRule(score, filterState.ratingRule, filterState.ratingCustom)) return false;
        }

        return true;
      });

      // 4. Sıralama (boş/null değerler her zaman en alta)
      const sortBy = isWishlist && filterState.sortBy === 'user_rating_desc' ? 'default' : filterState.sortBy;
      if (sortBy === 'default') return filtered;

      return filtered
        .map((item, idx) => ({ item, idx }))
        .sort((a, b) => {
          let cmp = 0;
          if (sortBy === 'added_desc') {
            cmp = compareNullableNumber(parseAddedTimestamp(a.item), parseAddedTimestamp(b.item), true);
          } else if (sortBy === 'user_rating_desc') {
            cmp = compareNullableNumber(parseUserScore(a.item), parseUserScore(b.item), true);
            if (cmp === 0) cmp = compareNullableNumber(parseImdbScore(a.item), parseImdbScore(b.item), true);
          } else if (sortBy === 'imdb_desc') {
            cmp = compareNullableNumber(parseImdbScore(a.item), parseImdbScore(b.item), true);
          } else if (sortBy === 'year_desc') {
            cmp = compareNullableNumber(parseReleaseYear(a.item), parseReleaseYear(b.item), true);
          } else if (sortBy === 'year_asc') {
            cmp = compareNullableNumber(parseReleaseYear(a.item), parseReleaseYear(b.item), false);
          } else if (sortBy === 'title_asc') {
            cmp = String(a.item.title || '').localeCompare(String(b.item.title || ''), 'tr-TR', { sensitivity: 'base' });
          }
          return cmp !== 0 ? cmp : a.idx - b.idx;
        })
        .map(entry => entry.item);
    }

    function getFilteredItems() {
      return applyFilters(currentItems);
    }

    function renderSidebar() {
      const tagCounts = Object.create(null);
      currentItems.forEach(m => {
        normalizeTags(m.tags || []).forEach(t => {
          tagCounts[t] = (tagCounts[t] || 0) + 1;
        });
      });

      if (libraryReadyType === currentMediaType && filterState.genres.length > 0) {
        filterState.genres = filterState.genres.filter(tag => Boolean(tagCounts[tag]));
      }

      const hasActiveFilter = filterState.genres.length > 0;
      const triggerBtn = document.getElementById('genresDropdownButton');
      const activeBadge = document.getElementById('genres-active-badge');
      const clearFilterBtn = document.getElementById('clear-genre-filter-btn');
      if (triggerBtn) {
        triggerBtn.className = hasActiveFilter
          ? 'inline-flex items-center justify-between gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold bg-blue-600/20 border border-blue-500/40 text-blue-300 hover:bg-blue-600/30 hover:text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-sm transition-all'
          : 'inline-flex items-center justify-between gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold bg-app-sidebar border border-app-border text-slate-200 hover:bg-app-hover hover:text-white hover:border-slate-700 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-sm transition-all';
      }
      if (activeBadge) {
        activeBadge.textContent = filterState.genres.length === 1
          ? filterState.genres[0]
          : (filterState.genres.length > 1 ? `${filterState.genres.length} seçili` : '');
        activeBadge.classList.toggle('hidden', !hasActiveFilter);
      }
      if (clearFilterBtn) {
        clearFilterBtn.classList.toggle('hidden', !hasActiveFilter);
      }

      const tagsContainer = document.getElementById('genres-dropdown-list');
      if (!tagsContainer) return;
      tagsContainer.replaceChildren();

      const allTags = Object.keys(tagCounts).sort((a, b) => a.localeCompare(b, 'tr-TR'));
      const fold = value => String(value || '').normalize('NFC').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i');
      const queryFolded = fold(genreDropdownSearchQuery);
      const visibleTags = queryFolded ? allTags.filter(tag => fold(tag).includes(queryFolded)) : allTags;

      if (visibleTags.length === 0) {
        const emptyLi = document.createElement('li');
        emptyLi.className = 'py-4 px-2 text-center text-xs text-slate-500';
        emptyLi.textContent = queryFolded ? 'Eşleşen tür bulunamadı.' : 'Henüz tür bulunmuyor.';
        tagsContainer.appendChild(emptyLi);
        refreshIcons();
        return;
      }

      visibleTags.forEach(tag => {
        const style = getTagStyle(tag);
        const isActive = filterState.genres.includes(tag);
        const li = document.createElement('li');
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.setAttribute('aria-pressed', String(isActive));
        tab.onclick = event => {
          event.stopPropagation();
          filterByTag(tag);
        };
        tab.className = `w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium border transition-all ${
          isActive
            ? 'bg-blue-600/20 text-blue-400 border-blue-500/40 shadow-sm font-semibold'
            : 'bg-app-bg/60 border-app-border/70 text-slate-300 hover:bg-app-hover hover:text-white hover:border-slate-700'
        }`;
        tab.innerHTML = `
          <div class="flex items-center gap-2 truncate">
            <i data-lucide="${isActive ? 'check' : style.icon}" class="w-3.5 h-3.5 flex-shrink-0 ${isActive ? 'text-blue-400' : style.text}"></i>
            <span class="truncate">${escapeHtml(tag)}</span>
          </div>
          <span class="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-800/90 text-slate-400 font-semibold ml-1.5 flex-shrink-0">${escapeHtml(tagCounts[tag])}</span>
        `;
        li.appendChild(tab);
        tagsContainer.appendChild(li);
      });

      refreshIcons();
    }

    function filterByTag(tag, closeDropdown = false) {
      if (tag === null) {
        filterState.genres = [];
      } else if (filterState.genres.includes(tag)) {
        filterState.genres = filterState.genres.filter(item => item !== tag);
      } else {
        filterState.genres = [...filterState.genres, tag];
      }
      renderSidebar();
      renderFilterControls();
      renderActiveView();
      if (closeDropdown) hideGenresDropdown();
    }

    function switchView(view, pushHistory = true) {
      const previousView = currentView;
      if (view === 'list' && pushHistory && window.location.hash === '#galeri') {
        if (history.state?.view === 'gallery' && history.state.fromList === true) {
          history.back();
          return;
        }
        // A directly opened gallery URL has no in-app list entry to go back to.
        history.replaceState({ view: 'list' }, '', window.location.pathname + window.location.search);
      }
      currentView = view;
      const btnGal = document.getElementById('view-btn-gallery');
      const btnList = document.getElementById('view-btn-list');

      if (currentSection === 'trending') return;
      if (view === 'gallery') {
        btnGal.className = "flex items-center gap-1.5 px-2.5 md:px-3.5 py-1.5 md:py-2 rounded-lg text-xs md:text-sm font-medium bg-blue-600 text-white shadow-md shadow-blue-600/30 transition";
        btnList.className = "flex items-center gap-1.5 px-2.5 md:px-3.5 py-1.5 md:py-2 rounded-lg text-xs md:text-sm font-medium text-slate-400 hover:text-white transition";
        document.getElementById('view-list').classList.add('hidden');
        document.getElementById('view-gallery').classList.remove('hidden');

        if (pushHistory && window.location.hash !== '#galeri') {
          history.pushState({ view: 'gallery', fromList: previousView === 'list' }, '', '#galeri');
        }
      } else {
        btnList.className = "flex items-center gap-1.5 px-2.5 md:px-3.5 py-1.5 md:py-2 rounded-lg text-xs md:text-sm font-medium bg-blue-600 text-white shadow-md shadow-blue-600/30 transition";
        btnGal.className = "flex items-center gap-1.5 px-2.5 md:px-3.5 py-1.5 md:py-2 rounded-lg text-xs md:text-sm font-medium text-slate-400 hover:text-white transition";
        document.getElementById('view-gallery').classList.add('hidden');
        document.getElementById('view-list').classList.remove('hidden');
      }
      renderActiveView();
      if (typeof lucide !== 'undefined') refreshIcons();
    }

    // Galeriden Listeye Geri Dönme Fonksiyonu
    function goBackToList() {
      switchView('list', true);
    }

    function renderActiveView() {
      const filtered = applyFilters();
      const titleEl = document.getElementById('view-title');
      const subEl = document.getElementById('view-subtitle');
      const isMovie = isMovieType(currentMediaType);
      const isWishlist = isWishlistType(currentMediaType);
      const termSingle = isMovie ? "film" : "dizi";
      const termPlural = isMovie ? "Filmler" : "Diziler";
      const collectionScope = isWishlist ? "İstek listenizde" : "Koleksiyonunuzda";

      const { ratingFilter, textFilter } = parseSearchQuery(filterState.search);
      const activeRatingFilter = isWishlist ? null : ratingFilter;
      const activeSource = isWishlist ? 'imdb' : filterState.ratingSource;
      const activeRatingLabel = getActiveRatingDisplayLabel();

      if (activeRatingFilter !== null && textFilter) {
        titleEl.innerText = `"${textFilter}" & ★ ${activeRatingFilter} Puan`;
        subEl.innerText = `${activeRatingFilter} puan verdiğiniz ve "${textFilter}" ile eşleşen ${termPlural.toLowerCase()} listeleniyor.`;
      } else if (activeRatingFilter !== null) {
        titleEl.innerText = `★ ${activeRatingFilter} Puan Verdiğim ${termPlural}`;
        subEl.innerText = `Koleksiyonunuzda ${activeRatingFilter} puan verdiğiniz ${termPlural.toLowerCase()} listeleniyor.`;
      } else if (textFilter) {
        titleEl.innerText = `Arama: "${textFilter}"`;
        subEl.innerText = `${collectionScope} eşleşen sonuçlar listeleniyor.`;
      } else if (filterState.genres.length === 1) {
        titleEl.innerText = isWishlist ? `İstek Listesi · ${filterState.genres[0]}` : `${filterState.genres[0]} ${termPlural}`;
        subEl.innerText = `${collectionScope} "${filterState.genres[0]}" türüne sahip ${termPlural.toLowerCase()} listeleniyor.`;
      } else if (filterState.genres.length > 1) {
        const formatOrList = list => `${list.slice(0, -1).join(', ')} veya ${list[list.length - 1]}`;
        titleEl.innerText = formatOrList(filterState.genres);
        subEl.innerText = `${collectionScope} ${formatOrList(filterState.genres.map(t => `"${t}"`))} türlerinden en az birine sahip ${termPlural.toLowerCase()} listeleniyor.`;
      } else if (activeRatingLabel) {
        const srcLabel = activeSource === 'user' ? 'Puanım' : 'IMDb';
        titleEl.innerText = `${srcLabel}: ${activeRatingLabel}`;
        subEl.innerText = `${collectionScope} ${srcLabel} kriterine uyan ${termPlural.toLowerCase()} listeleniyor.`;
      } else if (isWishlist) {
        titleEl.innerText = `İstek Listesi — ${termPlural}`;
        subEl.innerText = `İzlemek istediğin ${isMovie ? 'filmleri' : 'dizileri'} burada takip edebilirsin.`;
      } else {
        titleEl.innerText = `Tüm ${termPlural}`;
        subEl.innerText = `Koleksiyonundaki tüm ${termPlural.toLowerCase()} burada görebilirsin.`;
      }

      const badgeCountEl = document.getElementById('media-badge-count');
      if (badgeCountEl) {
        badgeCountEl.innerText = hasNarrowingFilter()
          ? `${filtered.length} / ${currentItems.length} ${termSingle}`
          : `${currentItems.length} ${termSingle}`;
      }

      if (currentView === 'list') {
        renderTableView(filtered);
      } else {
        renderGalleryView(filtered);
      }
    }

    function renderEmptyStateHtml(isMovie, isWishlist) {
      const hasFilters = hasNarrowingFilter();
      if (hasFilters) {
        return `
          <div class="space-y-3">
            <p class="text-slate-400 text-sm">Seçili filtrelere uygun ${isMovie ? 'film' : 'dizi'} bulunamadı.</p>
            <button type="button" onclick="resetAllFilters()" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-app-border transition">
              <i data-lucide="x" class="w-3.5 h-3.5"></i>
              <span>Filtreleri Temizle</span>
            </button>
          </div>`;
      }
      const emptyText = isWishlist
        ? `İstek listenizde henüz ${isMovie ? 'film' : 'dizi'} yok. Sağ üstteki ekle butonundan kolayca ekleyebilirsiniz.`
        : `Koleksiyonunuzda henüz ${isMovie ? 'film' : 'dizi'} bulunmuyor.`;
      return `<p class="text-slate-500 text-sm">${escapeHtml(emptyText)}</p>`;
    }

    // ================= 1. LİSTE GÖRÜNÜMÜ (Masaüstü Tablo + Mobil Kartlar) =================
    function renderTableView(items) {
      const tbody = document.getElementById('media-table-body');
      const mobileCards = document.getElementById('media-mobile-cards');
      tbody.innerHTML = '';
      if (mobileCards) mobileCards.innerHTML = '';
      const isMovie = isMovieType(currentMediaType);
      const isWishlist = isWishlistType(currentMediaType);

      if (items.length === 0) {
        const emptyHtml = renderEmptyStateHtml(isMovie, isWishlist);
        if (desktopLayout) tbody.innerHTML = `<tr><td colspan="${isWishlist ? 6 : 7}" class="text-center py-12 px-4">${emptyHtml}</td></tr>`;
        if (!desktopLayout && mobileCards) {
          mobileCards.innerHTML = `<div class="text-center py-12 px-4 col-span-full">${emptyHtml}</div>`;
        }
        refreshIcons();
        return;
      }

      items.forEach(item => {
        const posterSrc = posterSource(item);
        const trimmedNote = String(item.notes || '').trim();
        const inlineNoteHtml = trimmedNote ? `
            <div class="table-note-preview" tabindex="0" title="${escapeHtml(trimmedNote)}">
              <i data-lucide="file-text" class="w-3.5 h-3.5 text-blue-400/70 shrink-0"></i>
              <span class="table-note-text">${escapeHtml(trimmedNote)}</span>
              <span class="table-note-popover" role="tooltip">${escapeHtml(trimmedNote)}</span>
            </div>` : '';

        const tagsHtml = normalizeTags(item.tags || []).map(t => {
          const st = getTagStyle(t);
          return `<span class="inline-block text-[11px] font-medium px-2 py-0.5 rounded-full border ${st.bg} ${st.border} ${st.text}">${escapeHtml(t)}</span>`;
        }).join(' ');

        const ratingCellHtml = isWishlist ? '' : `
          <td class="py-3 px-4 text-center whitespace-nowrap">
            <span class="badge-rating-std inline-flex items-center gap-1.5 rounded-full text-xs font-bold bg-amber-500/10 text-amber-300 border border-amber-500/40">
              <i data-lucide="star" class="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0"></i>
              <span>${escapeHtml(item.user_rating || 0)}/10</span>
            </span>
          </td>`;

        const promoteDesktopBtn = isWishlist ? `
              <button data-media-action="promote" data-media-id="${escapeHtml(item.imdbID)}" class="p-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 hover:text-emerald-300 transition" title="İzledim (Koleksiyona Taşı)">
                <i data-lucide="check" class="w-4 h-4"></i>
              </button>` : '';

        // Only the visible layout receives record nodes.
        if (desktopLayout) {
        const tr = document.createElement('tr');
        tr.className = "hover:bg-app-hover/50 group";
        tr.innerHTML = `
          <td class="py-3 px-4">
            <div class="w-16 aspect-[2/3] shrink-0 overflow-hidden rounded-lg border border-slate-700/60 shadow-md bg-slate-900 flex items-center justify-center">
              <img src="${escapeHtml(posterSrc)}" data-fallback="${escapeHtml(safePosterUrl(item.poster))}" loading="lazy" decoding="async" onerror="handlePosterError(this)" alt="${escapeHtml(item.title)}" class="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform duration-200" data-media-action="gallery" data-media-id="${escapeHtml(item.imdbID)}">
            </div>
          </td>
          <td class="py-3 px-4">
            <div class="font-bold text-white text-base hover:text-blue-400 cursor-pointer" data-media-action="gallery" data-media-id="${escapeHtml(item.imdbID)}">${escapeHtml(item.title)}</div>
            <div class="text-xs text-slate-400 font-medium">${escapeHtml(item.year)}</div>
            ${inlineNoteHtml}
          </td>
          <td class="py-3 px-4 text-slate-300 font-medium text-sm">${escapeHtml(item.director || '-')}</td>
          <td class="py-3 px-4"><div class="flex flex-wrap gap-1.5 max-w-xs">${tagsHtml}</div></td>
          ${ratingCellHtml}
          <td class="py-3 px-4 text-center whitespace-nowrap">
            <span class="badge-imdb-std inline-flex items-center gap-1 rounded bg-[#f5c518] text-black font-black text-xs shadow-sm">
              IMDb ${escapeHtml(item.imdb_rating || '-')}
            </span>
          </td>
          <td class="py-3 px-4 text-center whitespace-nowrap">
            <div class="flex items-center justify-center gap-2">
              ${promoteDesktopBtn}
              <button data-media-action="edit" data-media-id="${escapeHtml(item.imdbID)}" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition" title="Düzenle">
                <i data-lucide="pencil" class="w-4 h-4"></i>
              </button>
              <button data-media-action="delete" data-media-id="${escapeHtml(item.imdbID)}" class="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 transition" title="Sil">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </div>
          </td>
        `;
        tbody.appendChild(tr);
        }

        // 2. Mobil Kart Satırı (Dikey ve Yatay Ekranlar İçin Kusursuz UI)
        if (!desktopLayout && mobileCards) {
          const mobileRatingHtml = isWishlist ? '' : `
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/40">
                    <i data-lucide="star" class="w-3 h-3 fill-amber-400 text-amber-400"></i>
                    ${escapeHtml(item.user_rating || 0)}/10
                  </span>`;
          const promoteMobileBtn = isWishlist ? `
                  <button data-media-action="promote" data-media-id="${escapeHtml(item.imdbID)}" class="p-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 hover:text-emerald-300 transition" title="İzledim (Koleksiyona Taşı)">
                    <i data-lucide="check" class="w-3.5 h-3.5"></i>
                  </button>` : '';
          const card = document.createElement('div');
          card.className = "bg-app-sidebar/80 border border-app-border/90 rounded-2xl p-3 flex gap-3 shadow-lg relative group transition hover:border-slate-700";
          card.innerHTML = `
            <div class="w-20 aspect-[2/3] shrink-0 overflow-hidden rounded-xl border border-slate-700/60 shadow bg-slate-900 flex items-center justify-center cursor-pointer" data-media-action="gallery" data-media-id="${escapeHtml(item.imdbID)}">
              <img src="${escapeHtml(posterSrc)}" data-fallback="${escapeHtml(safePosterUrl(item.poster))}" loading="lazy" decoding="async" onerror="handlePosterError(this)" alt="${escapeHtml(item.title)}" class="w-full h-full object-cover">
            </div>
            <div class="flex-1 min-w-0 flex flex-col justify-between">
              <div>
                <div class="flex items-start justify-between gap-1">
                  <h3 class="font-bold text-white text-sm line-clamp-1 hover:text-blue-400 cursor-pointer" data-media-action="gallery" data-media-id="${escapeHtml(item.imdbID)}">${escapeHtml(item.title)}</h3>
                  <span class="text-xs text-slate-400 font-semibold flex-shrink-0">${escapeHtml(item.year || '')}</span>
                </div>
                <p class="text-xs text-slate-400 line-clamp-1 mt-0.5">${escapeHtml(item.director || '-')}</p>

                <div class="flex items-center gap-1.5 mt-2 flex-wrap">
                  ${mobileRatingHtml}
                  <span class="inline-flex items-center px-1.5 py-0.5 rounded bg-[#f5c518] text-black font-black text-[10px]">
                    IMDb ${escapeHtml(item.imdb_rating || '-')}
                  </span>
                </div>

                <div class="flex flex-wrap gap-1 mt-2">
                  ${tagsHtml}
                </div>
              </div>

              <div class="flex items-center justify-between mt-2.5 pt-2 border-t border-app-border/60">
                <p class="text-[11px] text-slate-400 line-clamp-1 italic max-w-[150px] sm:max-w-xs">${escapeHtml(item.notes ? item.notes : 'Not eklenmemiş')}</p>
                <div class="flex items-center gap-1 flex-shrink-0">
                  ${promoteMobileBtn}
                  <button data-media-action="edit" data-media-id="${escapeHtml(item.imdbID)}" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition" title="Düzenle">
                    <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                  </button>
                  <button data-media-action="delete" data-media-id="${escapeHtml(item.imdbID)}" class="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 transition" title="Sil">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  </button>
                </div>
              </div>
            </div>
          `;
          mobileCards.appendChild(card);
        }
      });
      refreshIcons();
    }

    // ================= 2. GALERİ GÖRÜNÜMÜ =================
    function renderGalleryView(items) {
      const container = document.getElementById('gallery-container');
      const strip = document.getElementById('gallery-strip');
      const isMovie = isMovieType(currentMediaType);
      const isWishlist = isWishlistType(currentMediaType);
      if (!items.length) {
        container.innerHTML = `<div class="text-center py-20 px-4">${renderEmptyStateHtml(isMovie, isWishlist)}</div>`;
        strip.replaceChildren();
        galleryStripKey = '';
        refreshIcons();
        return;
      }
      const activeItem = items.find(item => item.imdbID === selectedGalleryItemId) || items[0];
      selectedGalleryItemId = activeItem.imdbID;
      const posterSrc = posterSource(activeItem);
      const tagsHtml = normalizeTags(activeItem.tags || []).map(tag => {
        const style = getTagStyle(tag);
        return `<span class="inline-block text-xs font-semibold px-2.5 sm:px-3 py-1 rounded-full border ${style.bg} ${style.border} ${style.text}">${escapeHtml(tag)}</span>`;
      }).join(' ');
      const galleryRatingBadge = isWishlist ? '' : `
                <span class="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-xs font-bold bg-amber-500/10 text-amber-300 border border-amber-500/40 shadow-sm">
                  <i data-lucide="star" class="w-3.5 h-3.5 fill-amber-400 text-amber-400"></i>${escapeHtml(activeItem.user_rating || 0)}/10
                </span>`;
      const galleryPromoteBtn = isWishlist ? `
                <button type="button" data-media-action="promote" data-media-id="${escapeHtml(activeItem.imdbID)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 hover:text-emerald-300 border border-emerald-500/30 text-xs font-semibold transition" title="İzledim (Koleksiyona Taşı)">
                  <i data-lucide="check" class="w-3.5 h-3.5"></i><span>İzledim</span>
                </button>` : '';
      container.innerHTML = `
        <div class="space-y-5 md:space-y-6">
          <div class="flex flex-col landscape:flex-row lg:flex-row gap-5 md:gap-8 items-center landscape:items-start lg:items-start">
            <div class="w-48 sm:w-56 landscape:w-44 lg:w-[340px] flex-shrink-0">
              <div class="w-full aspect-[2/3] max-h-[480px] lg:max-h-[520px] rounded-2xl shadow-2xl border border-app-border overflow-hidden bg-slate-900">
                <img src="${escapeHtml(posterSrc)}" data-fallback="${escapeHtml(safePosterUrl(activeItem.poster))}" loading="lazy" decoding="async" onerror="handlePosterError(this)" alt="${escapeHtml(activeItem.title)}" class="w-full h-full object-cover">
              </div>
            </div>
            <div class="flex-1 space-y-4 md:space-y-5 w-full">
              <div class="flex flex-wrap items-center gap-2.5 md:gap-3">
                <h1 class="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-white tracking-tight">${escapeHtml(activeItem.title)}</h1>
                ${galleryRatingBadge}
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#f5c518] text-black font-black text-xs shadow-sm">IMDb ${escapeHtml(activeItem.imdb_rating || '-')}</span>
              </div>
              <div class="text-xs sm:text-sm font-semibold text-slate-400">
                Yıl: <span class="text-white">${escapeHtml(activeItem.year)}</span><span class="mx-2 text-slate-600">|</span>
                Süre: <span class="text-white">${escapeHtml(activeItem.runtime || '-')}</span>
              </div>
              <div class="space-y-1">
                <div class="flex items-center gap-2 text-xs font-bold text-slate-400 uppercase tracking-wider">
                  <i data-lucide="user" class="w-4 h-4 text-slate-400"></i><span>${isMovie ? 'YÖNETMEN' : 'YARATICI / YÖNETMEN'}</span>
                </div>
                <p class="text-white font-medium pl-6 text-sm">${escapeHtml(activeItem.director || '-')}</p>
              </div>
              <div class="space-y-1">
                <div class="flex items-center gap-2 text-xs font-bold text-slate-400 uppercase tracking-wider">
                  <i data-lucide="users" class="w-4 h-4 text-slate-400"></i><span>OYUNCULAR</span>
                </div>
                <p class="text-slate-300 font-medium pl-6 text-sm leading-relaxed">${escapeHtml(activeItem.actors || '-')}</p>
              </div>
              <div class="space-y-2">
                <div class="flex items-center gap-2 text-xs font-bold text-slate-400 uppercase tracking-wider">
                  <i data-lucide="tag" class="w-4 h-4 text-slate-400"></i><span>ETİKETLER</span>
                </div>
                <div class="flex flex-wrap gap-2 pl-6">${tagsHtml || '<span class="text-slate-500 text-xs">Etiket eklenmemiş</span>'}</div>
              </div>
              <p class="text-slate-300 text-sm leading-relaxed pt-2">${escapeHtml(activeItem.plot || '-')}</p>
            </div>
          </div>
          <div class="bg-app-sidebar/80 border border-app-border/80 rounded-2xl p-4 sm:p-6 shadow-xl relative">
            <div class="flex items-center justify-between mb-3 border-b border-app-border/60 pb-3">
              <div class="flex items-center gap-2 text-white font-bold text-sm sm:text-base">
                <i data-lucide="file-text" class="w-4 h-4 text-blue-400"></i><span>Kişisel Notlar</span>
              </div>
              <div class="flex items-center gap-2">
                ${galleryPromoteBtn}
                <button type="button" data-media-action="edit" data-media-id="${escapeHtml(activeItem.imdbID)}" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition" title="Notu Düzenle" aria-label="Notu Düzenle">
                  <i data-lucide="pencil" class="w-4 h-4"></i>
                </button>
              </div>
            </div>
            <p class="text-slate-300 text-sm leading-relaxed">${escapeHtml(activeItem.notes || 'Bu yapım için henüz kişisel not eklenmemiş.')}</p>
          </div>
        </div>`;
      const stripKey = JSON.stringify(items.map(item => [item.imdbID, item.title, item.poster_local, item.poster]));
      if (galleryStripKey !== stripKey) {
        strip.replaceChildren();
        galleryStripKey = stripKey;
        items.forEach(item => {
          const thumb = document.createElement('button');
          thumb.type = 'button';
          thumb.dataset.mediaAction = 'gallery';
          thumb.dataset.mediaId = item.imdbID;
          thumb.setAttribute('aria-label', item.title);
          const img = document.createElement('img');
          img.src = posterSource(item);
          img.dataset.fallback = safePosterUrl(item.poster);
          img.loading = 'lazy';
          img.decoding = 'async';
          img.alt = item.title;
          img.className = 'w-full h-full object-cover';
          img.onerror = () => handlePosterError(img);
          thumb.appendChild(img);
          strip.appendChild(thumb);
        });
      }
      for (const thumb of strip.children) {
        const isCurrent = thumb.dataset.mediaId === activeItem.imdbID;
        thumb.setAttribute('aria-pressed', String(isCurrent));
        thumb.className = `w-16 sm:w-20 aspect-[2/3] flex-shrink-0 cursor-pointer rounded-xl overflow-hidden border-2 transition-all ${
          isCurrent ? 'border-blue-500 ring-2 ring-blue-500/30 scale-105 shadow-lg shadow-blue-500/20' : 'border-app-border opacity-70 hover:opacity-100 hover:border-slate-600'
        }`;
      }
      refreshIcons();
    }

    function selectAndOpenGallery(imdbID) {
      if (!validMediaId(imdbID)) return;
      selectedGalleryItemId = imdbID;
      if (currentView === 'gallery') renderActiveView();
      else switchView('gallery');
    }

    function setupMediaActions() {
      document.addEventListener('click', event => {
        const target = event.target.closest('[data-media-action]');
        if (!target) return;
        const id = target.dataset.mediaId;
        if (!validMediaId(id) || !currentItems.some(item => item.imdbID === id)) return;
        if (target.dataset.mediaAction === 'gallery') selectAndOpenGallery(id);
        else if (target.dataset.mediaAction === 'edit') openEditModal(id);
        else if (target.dataset.mediaAction === 'promote') openPromoteModal(id);
        else if (target.dataset.mediaAction === 'delete') deleteItem(id);
      });
      let resizeTimer;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          const nextLayout = window.innerWidth >= 768;
          if (nextLayout === desktopLayout) return;
          desktopLayout = nextLayout;
          if (currentView === 'list') renderActiveView();
        }, 100);
      });
    }

    // Catalog queries and selected details belong to one modal, type and step.
    async function executeOmdbSearch() {
      const input = document.getElementById('omdb-search-input');
      const context = modalContextId;
      const mediaType = modalMediaType;
      if (!modalIsCurrent(context, mediaType, 1)) return;
      const query = input.value.trim();
      if (query.length < 2) {
        setDropdownVisible(false);
        showStatus('modal-status', 'Aramak için en az 2 karakter yazın.');
        input.focus();
        return;
      }
      searchController?.abort();
      const requestId = ++searchRequestId;
      searchController = new AbortController();
      const spinner = document.getElementById('omdb-spinner');
      spinner.classList.remove('hidden');
      input.setAttribute('aria-busy', 'true');
      showStatus('modal-status', 'Aranıyor…');
      const current = () => requestId === searchRequestId && modalIsCurrent(context, mediaType, 1) && input.value.trim() === query;
      try {
        const type = catalogSearchKind(mediaType);
        const data = await requestJson(`/api/catalog/search?q=${encodeURIComponent(query)}&type=${type}`, { signal: searchController.signal });
        if (!current()) return;
        showStatus('modal-status');
        if (Array.isArray(data.Search) && data.Search.length) renderOmdbDropdown(data.Search, data.totalResults);
        else {
          const dropdown = document.getElementById('omdb-dropdown');
          const message = document.createElement('p');
          message.className = 'p-3 text-center text-xs text-amber-400 font-medium';
          message.textContent = data.Error || 'Sonuç bulunamadı. Başka bir ad deneyebilir veya bilgileri elle ekleyebilirsiniz.';
          dropdown.replaceChildren(message);
          setDropdownVisible(true);
        }
      } catch (error) {
        if (error.name !== 'AbortError' && current()) { setDropdownVisible(false); showError('modal-status', error); }
      } finally {
        if (requestId === searchRequestId && modalIsCurrent(context, mediaType, 1)) {
          spinner.classList.add('hidden');
          input.setAttribute('aria-busy', 'false');
        }
      }
    }

    function setupOmdbSearchListener() {
      const input = document.getElementById('omdb-search-input');
      const dropdown = document.getElementById('omdb-dropdown');
      document.getElementById('catalog-search-button').addEventListener('click', () => {
        cancelCatalogRequests();
        executeOmdbSearch();
      });
      input.addEventListener('input', () => {
        cancelCatalogRequests();
        setDropdownVisible(false);
        dropdown.replaceChildren();
        showStatus('modal-status');
        if (input.value.trim().length >= 2) omdbDebounceTimer = setTimeout(executeOmdbSearch, 280);
      });
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          cancelCatalogRequests();
          executeOmdbSearch();
        } else if (event.key === 'ArrowDown' && !dropdown.classList.contains('hidden')) {
          event.preventDefault();
          dropdown.querySelector('button')?.focus();
        }
      });
      document.addEventListener('click', event => {
        if (!input.contains(event.target) && !dropdown.contains(event.target)) setDropdownVisible(false);
      });
    }

    function renderOmdbDropdown(results, totalResults = null) {
      const dropdown = document.getElementById('omdb-dropdown');
      dropdown.replaceChildren();
      // The UI requests page 1 only: OMDb returns up to 10, TMDB up to 20.
      // Retain every valid result on that page, with a defensive cap of 20.
      const validResults = results.filter(item => {
        if (!item || typeof item.Title !== 'string' || !item.Title.trim()) return false;
        if (item.provider === 'tmdb') return /^\d{1,12}$/.test(String(item.tmdbID));
        return (!item.provider || item.provider === 'omdb') && /^tt\d{7,12}$/.test(item.imdbID);
      }).slice(0, 20);
      if (!validResults.length) {
        setDropdownVisible(false);
        showStatus('modal-status', 'Geçerli arama sonucu bulunamadı. Başka bir ad deneyebilirsiniz.');
        return;
      }
      if (Number(totalResults) > validResults.length) {
        showStatus('modal-status', `İlk sayfadaki ${validResults.length} sonuç gösteriliyor. Başlığı daha ayrıntılı yazarak aramanızı daraltabilirsiniz.`);
      }
      const actionBadgeText = isWishlistType(modalMediaType) ? 'Ekle +' : 'Seç →';
      validResults.forEach(item => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'w-full text-left flex items-center gap-3 p-2.5 hover:bg-slate-800/90 focus:bg-slate-800/90 cursor-pointer border-b border-app-border/40 last:border-b-0 transition';
        const posterImg = safePosterUrl(item.Poster) || NO_POSTER_SVG;
        row.innerHTML = `
          <img src="${escapeHtml(posterImg)}" loading="lazy" decoding="async" onerror="handlePosterError(this)" alt="${escapeHtml(item.Title)}" class="w-8 h-12 object-cover rounded shadow flex-shrink-0">
          <div class="flex-1 min-w-0">
            <h5 class="text-xs font-bold text-white truncate">${escapeHtml(item.Title)}</h5>
            <p class="text-[11px] text-slate-400">${escapeHtml(item.Year)} • ${(item.Type || item.mediaType) === 'series' ? 'Dizi' : 'Film'}</p>
            ${item.OriginalTitle && item.OriginalTitle !== item.Title ? `<p class="text-[11px] text-slate-500 truncate">${escapeHtml(item.OriginalTitle)}</p>` : ''}
          </div>
          <span class="px-2.5 py-1 bg-blue-600/30 text-blue-300 text-[11px] font-semibold rounded border border-blue-500/40 flex-shrink-0">${actionBadgeText}</span>`;
        row.addEventListener('click', () => selectItemFromOMDb(item));
        dropdown.appendChild(row);
      });
      setDropdownVisible(true);
      dropdown.scrollTop = 0;
    }

    async function saveWishlistItemDirectly(itemData, context, mediaType) {
      if (saveInFlight || !modalIsCurrent(context, mediaType, 1)) return;
      saveInFlight = true;
      showStatus('modal-status', 'İstek listenize ekleniyor…');
      try {
        const data = await requestJson(`/api/${mediaType}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(itemData),
        });
        if (!data.item || data.item.imdbID !== itemData.imdbID) {
          throw new ApiError('Kayıt yanıtı doğrulanamadı. Yeniden eklemeden önce listeyi yenileyin.');
        }
        applyCounts(data.counts);
        if (currentMediaType === mediaType) {
          if (libraryReadyType === mediaType) {
            invalidateLibraryRequest();
            upsertCurrentItem(data.item);
            selectedGalleryItemId = data.item.imdbID;
            renderSidebar();
            renderFilterControls();
            renderActiveView();
            showStatus('library-status', `"${data.item.title}" istek listenize eklendi.`);
          } else {
            fetchLibraryData(false);
          }
        }
        if (modalIsCurrent(context, mediaType)) closeModal();
      } catch (error) {
        if (modalIsCurrent(context, mediaType)) showError('modal-status', error);
        else showError('library-status', error);
      } finally {
        saveInFlight = false;
      }
    }

    async function selectItemFromOMDb(selection) {
      const context = modalContextId;
      const mediaType = modalMediaType;
      if (saveInFlight || !modalIsCurrent(context, mediaType, 1)) return;
      const item = typeof selection === 'string' ? { imdbID: selection, provider: 'omdb' } : selection;
      const provider = item.provider === 'tmdb' ? 'tmdb' : 'omdb';
      const id = String(provider === 'tmdb' ? item.tmdbID : item.imdbID);
      if ((provider === 'tmdb' && !/^\d{1,12}$/.test(id)) || (provider === 'omdb' && !/^tt\d{7,12}$/.test(id))) {
        showStatus('modal-status', 'Bu sonuç seçilemiyor. Başka bir sonuç seçin.', { error: true });
        return;
      }
      cancelCatalogRequests();
      setDropdownVisible(false);
      const requestId = ++detailRequestId;
      detailController = new AbortController();
      const spinner = document.getElementById('omdb-spinner');
      spinner.classList.remove('hidden');
      showStatus('modal-status', 'Bilgiler getiriliyor…');
      const current = () => requestId === detailRequestId && modalIsCurrent(context, mediaType, 1);
      try {
        const type = catalogSearchKind(mediaType);
        const searchQuery = (document.getElementById('omdb-search-input')?.value || '').trim();
        const qParam = searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : '';
        const data = await requestJson(`/api/catalog/detail?provider=${provider}&type=${type}&id=${encodeURIComponent(id)}${qParam}`, { signal: detailController.signal });
        if (!current()) return;
        if (data.Response !== 'True' || !/^tt\d{7,12}$/.test(data.imdbID)) {
          throw new ApiError(data.Error || 'Ayrıntılar alınamadı. Tekrar deneyebilir veya bilgileri elle ekleyebilirsiniz.');
        }
        const isWishlist = isWishlistType(mediaType);
        if (currentItems.some(existing => existing.imdbID === data.imdbID)) {
          if (isWishlist) {
            showStatus('modal-status', 'Bu yapım zaten istek listenizde.');
            return;
          }
          openEditModal(data.imdbID);
          showStatus('modal-status', 'Bu yapım zaten koleksiyonunuzda. Mevcut puanınız ve notlarınızla birlikte düzenlemek için açıldı.');
          return;
        }
        const rawGenres = data.Genre && data.Genre !== 'N/A' ? normalizeTags(data.Genre.split(',').map(value => value.trim()).filter(Boolean)) : [];
        const fetchedItem = {
          imdbID: data.imdbID,
          ...(Number.isInteger(data.tmdb_id) && data.tmdb_id > 0 ? { tmdb_id: data.tmdb_id } : {}),
          title: data.display_title || data.Title || data.localized_title,
          year: data.Year || '',
          runtime: data.Runtime || '',
          director: data.Director && data.Director !== 'N/A' ? data.Director : (data.Writer && data.Writer !== 'N/A' ? data.Writer : ''),
          actors: data.Actors !== 'N/A' ? (data.Actors || '') : '',
          plot: data.Plot !== 'N/A' ? (data.Plot || '') : '',
          tags: rawGenres,
          imdb_rating: data.imdbRating !== 'N/A' ? (data.imdbRating || '') : '',
          notes: '',
          poster: safePosterUrl(data.Poster),
        };
        if (isWishlist) {
          await saveWishlistItemDirectly(fetchedItem, context, mediaType);
          return;
        }
        fillModalForm({
          ...fetchedItem,
          user_rating: 8,
        });
        showStatus('modal-status');
        goToStep(2);
      } catch (error) {
        if (error.name !== 'AbortError' && current()) showError('modal-status', error);
      } finally {
        if (requestId === detailRequestId && modalIsCurrent(context, mediaType)) spinner.classList.add('hidden');
      }
    }

    // ================= 2 AŞAMALI MODAL AKIŞI =================
    function goToStep(step) {
      cancelCatalogRequests();
      clearTimeout(modalFocusTimer);
      modalStep = step;
      setDropdownVisible(false);
      const context = modalContextId;
      const mediaType = modalMediaType;
      const step1 = document.getElementById('modal-step-1');
      const step2 = document.getElementById('item-form');
      const badge1 = document.getElementById('step-badge-1');
      const badge2 = document.getElementById('step-badge-2');
      const backBtn = document.getElementById('btn-back-step1');

      if (step === 1) {
        step1.classList.remove('hidden');
        step2.classList.add('hidden');
        badge1.className = "flex items-center gap-2 text-xs font-bold text-blue-400";
        badge1.querySelector('span').className = "w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] shadow-sm";
        badge2.className = "flex items-center gap-2 text-xs font-medium text-slate-500";
        badge2.querySelector('span').className = "w-5 h-5 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center text-[10px]";

        modalFocusTimer = setTimeout(() => {
          if (modalIsCurrent(context, mediaType, 1)) document.getElementById('omdb-search-input').focus();
        }, 0);
      } else {
        step1.classList.add('hidden');
        step2.classList.remove('hidden');
        badge1.className = "flex items-center gap-2 text-xs font-medium text-emerald-400";
        badge1.querySelector('span').className = "w-5 h-5 rounded-full bg-emerald-600/30 text-emerald-400 border border-emerald-500/40 flex items-center justify-center text-[10px]";
        badge2.className = "flex items-center gap-2 text-xs font-bold text-blue-400";
        badge2.querySelector('span').className = "w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] shadow-sm";

        modalFocusTimer = setTimeout(() => {
          if (modalIsCurrent(context, mediaType, 2)) document.getElementById('form-title').focus();
        }, 0);
        if (isEditMode) {
          backBtn.classList.add('hidden');
        } else {
          backBtn.classList.remove('hidden');
        }
      }
      refreshIcons();
    }

    function upsertCurrentItem(item) {
      const idx = currentItems.findIndex(existing => existing.imdbID === item.imdbID);
      if (idx === -1) {
        currentItems = [item, ...currentItems];
      } else {
        currentItems = currentItems.map((existing, i) => (i === idx ? item : existing));
      }
    }

    function beginModal() {
      closeAllControlPopovers();
      const modal = document.getElementById('item-modal');
      if (modal.classList.contains('hidden')) {
        modalReturnFocus = document.activeElement;
        modalBodyOverflow = document.body.style.overflow;
      }
      cancelCatalogRequests();
      ++modalContextId;
      modalMediaType = currentMediaType;
      showStatus('modal-status');
      document.getElementById('tag-input').value = '';
      document.getElementById('form-submit-btn').disabled = saveInFlight;
      modal.classList.remove('hidden');
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      for (const element of [document.querySelector('main'), document.getElementById('app-sidebar'), document.getElementById('sidebar-backdrop')]) {
        if (element) element.inert = true;
      }
    }

    function setSubmitButtonLabel(label) {
      const submitBtn = document.getElementById('form-submit-btn');
      if (!submitBtn) return;
      submitBtn.innerHTML = `<i data-lucide="check" class="w-4 h-4"></i><span>${escapeHtml(label)}</span>`;
    }

    function openAddModal() {
      if (libraryReadyType !== currentMediaType) {
        showStatus('library-status', 'Liste yüklenmeden yeni kayıt eklenemez. Yükleme tamamlanınca tekrar deneyin.', { retry: true });
        return;
      }
      beginModal();
      isEditMode = false;
      isPromoteToWatched = false;
      promoteSourceType = null;
      const isMovie = isMovieType(currentMediaType);
      const isWishlist = isWishlistType(currentMediaType);
      const labelSingle = isMovie ? "Film" : "Dizi";

      document.getElementById('modal-step-indicator').classList.toggle('hidden', isWishlist);
      document.getElementById('rating-field-group')?.classList.toggle('hidden', isWishlist);
      document.getElementById('modal-heading').innerText = isWishlist
        ? `İstek listesine ${labelSingle.toLowerCase()} ekle`
        : `${labelSingle} ekle`;
      document.getElementById('modal-heading-icon').setAttribute('data-lucide', isWishlist ? 'bookmark' : 'plus-circle');
      document.getElementById('step-1-title').innerText = `${labelSingle} bul`;
      updateCatalogDescription();
      document.getElementById('lbl-form-title').innerText = `${labelSingle} Adı`;
      document.getElementById('btn-back-text').innerText = 'Aramaya dön';
      setSubmitButtonLabel(isWishlist ? 'İstek Listesine Ekle' : 'Koleksiyona Kaydet');

      document.getElementById('omdb-search-input').value = '';
      setDropdownVisible(false);

      fillModalForm({
        imdbID: 'custom_' + Date.now(),
        title: '',
        year: '',
        runtime: '',
        director: '',
        actors: '',
        plot: '',
        tags: [],
        user_rating: 8,
        imdb_rating: '',
        notes: '',
        poster: ''
      });

      goToStep(1);
      document.getElementById('item-modal').classList.remove('hidden');
      refreshIcons();
    }

    function skipToStep2Manual() {
      goToStep(2);
    }

    function openEditModal(imdbID) {
      const item = currentItems.find(m => m.imdbID === imdbID);
      if (!item || !validMediaId(imdbID)) return;
      beginModal();
      isEditMode = true;
      isPromoteToWatched = false;
      promoteSourceType = null;
      const isMovie = isMovieType(currentMediaType);
      const isWishlist = isWishlistType(currentMediaType);
      const labelSingle = isMovie ? "Film" : "Dizi";

      document.getElementById('modal-step-indicator').classList.add('hidden');
      document.getElementById('rating-field-group')?.classList.toggle('hidden', isWishlist);
      document.getElementById('modal-heading').innerText = `${labelSingle} bilgilerini düzenle`;
      document.getElementById('modal-heading-icon').setAttribute('data-lucide', 'pencil');
      document.getElementById('lbl-form-title').innerText = `${labelSingle} Adı`;
      setSubmitButtonLabel('Kaydet');

      fillModalForm(item);
      goToStep(2);
      document.getElementById('item-modal').classList.remove('hidden');
      refreshIcons();
    }

    function openPromoteModal(imdbID) {
      if (!isWishlistType(currentMediaType)) return;
      const item = currentItems.find(m => m.imdbID === imdbID);
      if (!item || !validMediaId(imdbID)) return;
      beginModal();
      isEditMode = true;
      isPromoteToWatched = true;
      promoteSourceType = currentMediaType;
      const isMovie = isMovieType(currentMediaType);
      const labelSingle = isMovie ? "Film" : "Dizi";

      document.getElementById('modal-step-indicator').classList.add('hidden');
      document.getElementById('rating-field-group')?.classList.remove('hidden');
      document.getElementById('modal-heading').innerText = `İzlendi olarak ekle (${isMovie ? 'Filmler' : 'Diziler'})`;
      document.getElementById('modal-heading-icon').setAttribute('data-lucide', 'check');
      document.getElementById('lbl-form-title').innerText = `${labelSingle} Adı`;
      setSubmitButtonLabel('Koleksiyona Taşı');

      fillModalForm({ ...item, user_rating: item.user_rating || 8 });
      goToStep(2);
      document.getElementById('item-modal').classList.remove('hidden');
      refreshIcons();
    }

    function fillModalForm(data) {
      document.getElementById('form-imdbID').value = data.imdbID || '';
      document.getElementById('form-poster').value = data.poster || '';
      document.getElementById('form-title').value = data.title || '';
      document.getElementById('form-year').value = data.year || '';
      document.getElementById('form-runtime').value = data.runtime || '';
      document.getElementById('form-director').value = data.director || '';
      document.getElementById('form-actors').value = data.actors || '';
      document.getElementById('form-imdb-rating').value = data.imdb_rating || '';
      document.getElementById('form-plot').value = data.plot || '';
      document.getElementById('form-notes').value = data.notes || '';

      const rating = data.user_rating || 8;
      document.getElementById('form-rating').value = rating;
      updateRatingDisplay(rating);

      currentFormTags = normalizeTags(Array.isArray(data.tags) ? data.tags.filter(tag => typeof tag === 'string') : []);
      renderModalTags();
    }

    function closeModal() {
      const modal = document.getElementById('item-modal');
      const wasOpen = !modal.classList.contains('hidden');
      cancelCatalogRequests();
      clearTimeout(modalFocusTimer);
      ++modalContextId;
      modalMediaType = null;
      isPromoteToWatched = false;
      promoteSourceType = null;
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
      setDropdownVisible(false);
      resetRatingWheelTransientState();
      for (const element of [document.querySelector('main'), document.getElementById('app-sidebar'), document.getElementById('sidebar-backdrop')]) {
        if (element) element.inert = false;
      }
      if (wasOpen) {
        document.body.style.overflow = modalBodyOverflow;
        if (modalReturnFocus?.isConnected) modalReturnFocus.focus();
        else document.getElementById('main-add-button').focus();
      }
    }

    const RATING_WHEEL_CX = 128;
    const RATING_WHEEL_CY = 128;
    const RATING_WHEEL_R_OUT = 93;
    const RATING_WHEEL_R_IN = 45;
    const RATING_WHEEL_R_LABEL = 115;
    const RATING_WHEEL_HALF_GAP = 2.2;
    let ratingWheelInitialized = false;
    let ratingWheelSelected = 9;
    let ratingWheelHover = null;
    let ratingWheelFlash = null;
    let ratingWheelFlashTimer = null;
    let ratingWheelDragging = false;
    let ratingWheelWedges = [];
    let ratingWheelLabels = [];

    function clampRating(val) {
      const parsed = parseInt(val, 10);
      if (!Number.isFinite(parsed)) return 8;
      return Math.min(10, Math.max(1, parsed));
    }

    function buildRatingWedgePath(cx, cy, rIn, rOut, startAngle, endAngle, halfGap) {
      const dOut = halfGap > 0 ? Math.asin(halfGap / rOut) : 0;
      const dIn = halfGap > 0 ? Math.asin(halfGap / rIn) : 0;
      const aOut1 = startAngle + dOut;
      const aOut2 = endAngle - dOut;
      const aIn1 = startAngle + dIn;
      const aIn2 = endAngle - dIn;

      const x1 = cx + rOut * Math.cos(aOut1);
      const y1 = cy + rOut * Math.sin(aOut1);
      const x2 = cx + rOut * Math.cos(aOut2);
      const y2 = cy + rOut * Math.sin(aOut2);
      const x3 = cx + rIn * Math.cos(aIn2);
      const y3 = cy + rIn * Math.sin(aIn2);
      const x4 = cx + rIn * Math.cos(aIn1);
      const y4 = cy + rIn * Math.sin(aIn1);

      return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOut} ${rOut} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${rIn} ${rIn} 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;
    }

    function ratingFromWheelPoint(svg, clientX, clientY) {
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const scaleX = rect.width / (RATING_WHEEL_CX * 2);
      const scaleY = rect.height / (RATING_WHEEL_CY * 2);
      const dx = (clientX - (rect.left + rect.width / 2)) / scaleX;
      const dy = (clientY - (rect.top + rect.height / 2)) / scaleY;
      if (Math.hypot(dx, dy) < 34) return null;
      const cwDeg = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;
      return Math.min(10, Math.max(1, Math.floor(cwDeg / 36) + 1));
    }

    function clearRatingWheelFlash() {
      if (ratingWheelFlashTimer) {
        clearTimeout(ratingWheelFlashTimer);
        ratingWheelFlashTimer = null;
      }
      ratingWheelFlash = null;
    }

    function flashRatingWheelSegment(rating, durationMs = 500) {
      clearRatingWheelFlash();
      ratingWheelFlash = clampRating(rating);
      renderRatingWheel();
      ratingWheelFlashTimer = setTimeout(() => {
        ratingWheelFlashTimer = null;
        ratingWheelFlash = null;
        renderRatingWheel();
      }, durationMs);
    }

    function resetRatingWheelTransientState() {
      clearRatingWheelFlash();
      ratingWheelHover = null;
      ratingWheelDragging = false;
      renderRatingWheel();
    }

    function syncRatingAriaAndInput(val) {
      const clamped = clampRating(val);
      ratingWheelSelected = clamped;
      const input = document.getElementById('form-rating');
      if (input) input.value = String(clamped);
      const wheel = document.getElementById('rating-wheel');
      if (wheel) {
        wheel.setAttribute('aria-valuenow', String(clamped));
        wheel.setAttribute('aria-valuetext', `${clamped} / 10`);
      }
    }

    function renderRatingWheel() {
      const wheel = document.getElementById('rating-wheel');
      const centerEl = document.getElementById('rating-wheel-center');
      const badgeEl = document.getElementById('rating-val-number');
      const activeHighlight = ratingWheelHover !== null ? ratingWheelHover : ratingWheelFlash;
      const displayVal = ratingWheelHover !== null ? ratingWheelHover : ratingWheelSelected;

      if (wheel) wheel.classList.toggle('is-previewing', ratingWheelHover !== null);
      if (centerEl) centerEl.textContent = String(displayVal);
      if (badgeEl) badgeEl.textContent = String(displayVal);

      for (let i = 1; i <= 10; i++) {
        const wedge = ratingWheelWedges[i];
        if (wedge) {
          wedge.classList.toggle('is-filled', i <= displayVal);
          wedge.classList.toggle('is-hovered', i === activeHighlight);
        }
        const label = ratingWheelLabels[i];
        if (label) {
          label.classList.toggle('is-visible', i === activeHighlight);
        }
      }
    }

    function setFormRating(val) {
      setupRatingWheel();
      syncRatingAriaAndInput(val);
      renderRatingWheel();
    }

    function setupRatingWheel() {
      if (ratingWheelInitialized) return;
      const wheel = document.getElementById('rating-wheel');
      const svg = document.getElementById('rating-wheel-svg');
      const segmentsGroup = document.getElementById('rating-wheel-segments');
      const labelsGroup = document.getElementById('rating-wheel-labels');
      const hitsGroup = document.getElementById('rating-wheel-hits');
      if (!wheel || !svg || !segmentsGroup || !labelsGroup || !hitsGroup) return;

      const SVG_NS = 'http://www.w3.org/2000/svg';
      const step = (Math.PI * 2) / 10;
      segmentsGroup.replaceChildren();
      labelsGroup.replaceChildren();
      hitsGroup.replaceChildren();
      ratingWheelWedges = [];
      ratingWheelLabels = [];

      for (let i = 1; i <= 10; i++) {
        const startBase = -Math.PI / 2 + (i - 1) * step;
        const endBase = startBase + step;
        const midAngle = (startBase + endBase) / 2;

        const wedge = document.createElementNS(SVG_NS, 'path');
        wedge.setAttribute('d', buildRatingWedgePath(
          RATING_WHEEL_CX,
          RATING_WHEEL_CY,
          RATING_WHEEL_R_IN,
          RATING_WHEEL_R_OUT,
          startBase,
          endBase,
          RATING_WHEEL_HALF_GAP
        ));
        wedge.setAttribute('class', 'rating-wheel-wedge');
        wedge.dataset.rating = String(i);
        segmentsGroup.appendChild(wedge);
        ratingWheelWedges[i] = wedge;

        const lx = RATING_WHEEL_CX + RATING_WHEEL_R_LABEL * Math.cos(midAngle);
        const ly = RATING_WHEEL_CY + RATING_WHEEL_R_LABEL * Math.sin(midAngle);
        const label = document.createElementNS(SVG_NS, 'text');
        label.setAttribute('x', lx.toFixed(2));
        label.setAttribute('y', ly.toFixed(2));
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('dominant-baseline', 'central');
        label.setAttribute('class', 'rating-wheel-label');
        label.style.transformOrigin = `${lx.toFixed(2)}px ${ly.toFixed(2)}px`;
        label.dataset.rating = String(i);
        label.textContent = String(i);
        labelsGroup.appendChild(label);
        ratingWheelLabels[i] = label;

        const hit = document.createElementNS(SVG_NS, 'path');
        hit.setAttribute('d', buildRatingWedgePath(
          RATING_WHEEL_CX,
          RATING_WHEEL_CY,
          RATING_WHEEL_R_IN - 4,
          RATING_WHEEL_R_OUT + 9,
          startBase,
          endBase,
          0
        ));
        hit.setAttribute('class', 'rating-wheel-hit');
        hit.dataset.rating = String(i);
        hitsGroup.appendChild(hit);
      }

      hitsGroup.addEventListener('pointerover', event => {
        if (event.pointerType === 'touch' || ratingWheelDragging) return;
        const rating = parseInt(event.target?.dataset?.rating || '', 10);
        if (!rating) return;
        clearRatingWheelFlash();
        ratingWheelHover = rating;
        renderRatingWheel();
      });

      hitsGroup.addEventListener('pointerleave', () => {
        if (ratingWheelDragging) return;
        ratingWheelHover = null;
        renderRatingWheel();
      });

      hitsGroup.addEventListener('pointerdown', event => {
        const rating = parseInt(event.target?.dataset?.rating || '', 10);
        if (!rating) return;
        if (event.pointerType === 'mouse') {
          if (event.button !== 0) return;
          event.preventDefault();
          wheel.focus({ preventScroll: true });
          clearRatingWheelFlash();
          ratingWheelDragging = true;
          ratingWheelHover = rating;
          setFormRating(rating);
          try { hitsGroup.setPointerCapture(event.pointerId); } catch (_) {}
        }
      });

      hitsGroup.addEventListener('pointermove', event => {
        if (!ratingWheelDragging) return;
        const dragged = ratingFromWheelPoint(svg, event.clientX, event.clientY);
        if (dragged !== null) {
          ratingWheelHover = dragged;
          setFormRating(dragged);
        }
      });

      const endMouseDrag = event => {
        if (!ratingWheelDragging) return;
        ratingWheelDragging = false;
        try {
          if (hitsGroup.hasPointerCapture(event.pointerId)) hitsGroup.releasePointerCapture(event.pointerId);
        } catch (_) {}
        const under = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.rating-wheel-hit');
        ratingWheelHover = under?.dataset?.rating ? parseInt(under.dataset.rating, 10) : null;
        renderRatingWheel();
      };

      hitsGroup.addEventListener('pointerup', endMouseDrag);
      hitsGroup.addEventListener('pointercancel', endMouseDrag);

      hitsGroup.addEventListener('click', event => {
        const rating = parseInt(event.target?.dataset?.rating || '', 10);
        if (!rating) return;
        setFormRating(rating);
        if (ratingWheelHover === null) {
          flashRatingWheelSegment(rating, 480);
        }
      });

      wheel.addEventListener('keydown', event => {
        let next = null;
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
          next = Math.min(10, ratingWheelSelected + 1);
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
          next = Math.max(1, ratingWheelSelected - 1);
        } else if (event.key === 'Home') {
          next = 1;
        } else if (event.key === 'End') {
          next = 10;
        } else if (event.key >= '1' && event.key <= '9') {
          next = parseInt(event.key, 10);
        } else if (event.key === '0') {
          next = 10;
        }
        if (next === null) return;
        event.preventDefault();
        setFormRating(next);
        flashRatingWheelSegment(next, 550);
      });

      wheel.addEventListener('blur', () => {
        if (ratingWheelFlash !== null) {
          clearRatingWheelFlash();
          renderRatingWheel();
        }
      });

      document.getElementById('rating-field-label')?.addEventListener('click', () => {
        wheel.focus();
      });

      ratingWheelInitialized = true;
      const initialVal = document.getElementById('form-rating')?.value;
      syncRatingAriaAndInput(initialVal);
      renderRatingWheel();
    }

    function updateRatingDisplay(val) {
      setupRatingWheel();
      clearRatingWheelFlash();
      ratingWheelHover = null;
      ratingWheelDragging = false;
      syncRatingAriaAndInput(val);
      renderRatingWheel();
    }

    function renderModalTags() {
      const container = document.getElementById('modal-tags-container');
      container.replaceChildren();
      currentFormTags.forEach((tag, index) => {
        const style = getTagStyle(tag);
        const badge = document.createElement('span');
        badge.className = `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${style.bg} ${style.border} ${style.text}`;
        const label = document.createElement('span');
        label.textContent = tag;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'hover:text-red-400 ml-1 font-bold';
        button.textContent = '×';
        button.setAttribute('aria-label', `${tag} etiketini kaldır`);
        button.addEventListener('click', () => removeCustomTag(index));
        badge.appendChild(label);
        badge.appendChild(button);
        container.appendChild(badge);
      });
    }

    function addCustomTag() {
      const input = document.getElementById('tag-input');
      const val = input.value.trim();
      if (val) {
        currentFormTags = normalizeTags([...currentFormTags, val]);
        renderModalTags();
      }
      input.value = '';
    }

    function removeCustomTag(index) {
      currentFormTags.splice(index, 1);
      renderModalTags();
    }

    async function handleFormSubmit(event) {
      event.preventDefault();
      const context = modalContextId;
      const mediaType = modalMediaType;
      const promoting = isPromoteToWatched;
      const sourceWishlistType = promoteSourceType;
      if (saveInFlight || !modalIsCurrent(context, mediaType, 2)) return;
      const isWishlistSave = isWishlistType(mediaType) && !promoting;
      const targetApiType = promoting ? (isMovieType(mediaType) ? 'movies' : 'series') : mediaType;
      const submitBtn = document.getElementById('form-submit-btn');
      saveInFlight = true;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Kaydediliyor…';
      showStatus('modal-status', promoting
        ? 'Koleksiyonunuza taşınıyor…'
        : (isWishlistSave ? 'İstek listenize kaydediliyor…' : 'Koleksiyonunuza kaydediliyor…'));
      const itemData = {
        imdbID: document.getElementById('form-imdbID').value,
        title: document.getElementById('form-title').value,
        year: document.getElementById('form-year').value,
        runtime: document.getElementById('form-runtime').value,
        director: document.getElementById('form-director').value,
        actors: document.getElementById('form-actors').value,
        imdb_rating: document.getElementById('form-imdb-rating').value,
        plot: document.getElementById('form-plot').value,
        tags: [...currentFormTags],
        notes: document.getElementById('form-notes').value,
        poster: document.getElementById('form-poster').value,
      };
      if (!isWishlistSave) {
        itemData.user_rating = parseInt(document.getElementById('form-rating').value, 10);
      }
      try {
        const data = await requestJson(`/api/${targetApiType}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(itemData)
        });
        if (!data.item || data.item.imdbID !== itemData.imdbID) {
          throw new ApiError('Kayıt yanıtı doğrulanamadı. Yeniden kaydetmeden önce koleksiyonu yenileyin.');
        }
        let finalCounts = data.counts;
        if (promoting && sourceWishlistType) {
          try {
            const delData = await requestJson(`/api/${sourceWishlistType}/${encodeURIComponent(itemData.imdbID)}`, { method: 'DELETE' });
            if (delData?.counts) finalCounts = delData.counts;
          } catch (_) {
            // Item already added to watched collection; refresh counts below.
            updateLibraryCounts();
          }
        }
        applyCounts(finalCounts);
        trendingLoaded = false;
        fetchUserSummary();
        if (currentMediaType === mediaType) {
          if (libraryReadyType === mediaType) {
            invalidateLibraryRequest();
            if (promoting) {
              currentItems = currentItems.filter(item => item.imdbID !== data.item.imdbID);
              if (selectedGalleryItemId === data.item.imdbID) selectedGalleryItemId = currentItems[0]?.imdbID || null;
              renderSidebar();
              renderActiveView();
              showStatus('library-status', `"${data.item.title}" izlenenler koleksiyonunuza taşındı.`);
            } else {
              upsertCurrentItem(data.item);
              selectedGalleryItemId = data.item.imdbID;
              renderSidebar();
              renderFilterControls();
              renderActiveView();
              showStatus('library-status', isWishlistSave ? 'İstek listesi güncellendi.' : 'Kayıt kaydedildi.');
            }
          } else {
            // The user left and reopened this collection while saving. Its list
            // has no complete snapshot yet; load it instead of showing one item.
            fetchLibraryData(false);
          }
        }
        if (modalIsCurrent(context, mediaType)) closeModal();
      } catch (error) {
        if (modalIsCurrent(context, mediaType)) showError('modal-status', error);
        else showError('library-status', error);
      } finally {
        saveInFlight = false;
        submitBtn.disabled = false;
        setSubmitButtonLabel(promoting ? 'Koleksiyona Taşı' : (isWishlistSave ? 'İstek Listesine Ekle' : 'Koleksiyona Kaydet'));
        refreshIcons();
      }
    }

    async function deleteItem(imdbID) {
      const mediaType = currentMediaType;
      const key = `${mediaType}:${imdbID}`;
      if (!validMediaId(imdbID) || pendingDeletes.has(key)) return;
      const isMovie = isMovieType(mediaType);
      const isWishlist = isWishlistType(mediaType);
      const scopeLabel = isWishlist ? 'istek listenizden' : 'koleksiyonunuzdan';
      const targetItem = currentItems.find(item => item.imdbID === imdbID);
      const confirmed = await openConfirmModal({
        title: isWishlist
          ? (isMovie ? 'Filmi İstek Listesinden Kaldır' : 'Diziyi İstek Listesinden Kaldır')
          : (isMovie ? 'Filmi Koleksiyondan Sil' : 'Diziyi Koleksiyondan Sil'),
        subtitle: 'Bu işlem geri alınamaz.',
        message: `Bu ${isMovie ? 'filmi' : 'diziyi'} ${scopeLabel} silmek istediğinize emin misiniz?`,
        itemTitle: targetItem?.title || '',
        itemYear: targetItem?.year || '',
        itemIcon: isMovie ? 'film' : 'tv',
        confirmLabel: isWishlist ? 'Kaldır' : 'Sil',
        cancelLabel: 'Vazgeç',
        tone: 'danger',
        icon: 'trash-2',
        confirmIcon: 'trash-2',
      });
      if (!confirmed) return;
      pendingDeletes.add(key);
      showStatus('library-status', 'Kayıt siliniyor…');
      try {
        const data = await requestJson(`/api/${mediaType}/${encodeURIComponent(imdbID)}`, { method: 'DELETE' });
        applyCounts(data.counts);
        trendingLoaded = false;
        fetchUserSummary();
        if (currentMediaType === mediaType) {
          if (libraryReadyType === mediaType) {
            invalidateLibraryRequest();
            currentItems = currentItems.filter(item => item.imdbID !== imdbID);
            if (selectedGalleryItemId === imdbID) selectedGalleryItemId = currentItems[0]?.imdbID || null;
            renderSidebar();
            renderActiveView();
            showStatus('library-status', isWishlist ? 'Kayıt istek listesinden kaldırıldı.' : 'Kayıt silindi.');
          } else fetchLibraryData(false);
        }
      } catch (error) { showError('library-status', error); }
      finally { pendingDeletes.delete(key); }
    }

    // ================= KEŞİF ARAÇLARI (NE İZLESEM / BENİ ŞAŞIRT / TRENDLER) =================
    function openDiscoveryModalShell(mode, iconName, heading, subtitle) {
      closeModal();
      closeAllControlPopovers();
      if (window.innerWidth < 768) toggleSidebar(false);
      const modal = document.getElementById('discovery-modal');
      if (modal.classList.contains('hidden')) {
        discoveryReturnFocus = document.activeElement;
        discoveryBodyOverflow = document.body.style.overflow;
      }
      discoveryController?.abort();
      ++discoveryRequestId;
      discoveryModalMode = mode;
      syncDiscoveryNavStyles();
      document.getElementById('discovery-modal-icon').setAttribute('data-lucide', iconName);
      document.getElementById('discovery-modal-heading').textContent = heading;
      document.getElementById('discovery-modal-subtitle').textContent = subtitle;
      showStatus('discovery-modal-status');
      modal.classList.remove('hidden');
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      for (const element of [document.querySelector('main'), document.getElementById('app-sidebar'), document.getElementById('sidebar-backdrop')]) {
        if (element) element.inert = true;
      }
      refreshIcons();
    }

    function closeDiscoveryModal() {
      const modal = document.getElementById('discovery-modal');
      if (!modal) return;
      const wasOpen = !modal.classList.contains('hidden');
      discoveryController?.abort();
      ++discoveryRequestId;
      discoveryModalMode = null;
      surpriseAdding = false;
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
      syncDiscoveryNavStyles();
      for (const element of [document.querySelector('main'), document.getElementById('app-sidebar'), document.getElementById('sidebar-backdrop')]) {
        if (element) element.inert = false;
      }
      if (wasOpen) {
        document.body.style.overflow = discoveryBodyOverflow;
        if (discoveryReturnFocus?.isConnected) discoveryReturnFocus.focus();
      }
    }

    function renderDiscoveryLoading(message) {
      const body = document.getElementById('discovery-modal-body');
      body.innerHTML = `
        <div class="flex flex-col items-center justify-center py-12 gap-3 text-slate-400">
          <i data-lucide="loader-2" class="w-5 h-5 text-blue-400 animate-spin"></i>
          <p class="text-xs sm:text-sm">${escapeHtml(message)}</p>
        </div>`;
      refreshIcons();
    }

    function renderDiscoveryTags(tags) {
      const normalized = normalizeTags(tags || []);
      if (!normalized.length) return '';
      return `<div class="flex flex-wrap gap-1.5 pt-1">${normalized.map(tag =>
        `<span class="inline-block text-[11px] font-medium px-2 py-0.5 rounded-full border bg-slate-800/80 border-slate-700 text-slate-300">${escapeHtml(tag)}</span>`
      ).join('')}</div>`;
    }

    // ---- 1. NE İZLESEM (İstek Listesinden Rastgele Seçim) ----
    async function openWhatToWatchModal() {
      openDiscoveryModalShell('what-to-watch', 'help-circle', 'Ne İzlesem', 'İstek listenden rastgele bir yapım seçimi.');
      const requestId = discoveryRequestId;
      discoveryController = new AbortController();
      whatToWatchCurrent = null;
      document.getElementById('discovery-modal-actions').innerHTML = '';
      renderDiscoveryLoading('İstek listen kontrol ediliyor…');
      try {
        const [movies, series] = await Promise.all([
          requestJson('/api/wishlist_movies', { signal: discoveryController.signal }),
          requestJson('/api/wishlist_series', { signal: discoveryController.signal }),
        ]);
        if (requestId !== discoveryRequestId || discoveryModalMode !== 'what-to-watch') return;
        whatToWatchPool = [
          ...(Array.isArray(movies) ? movies.map(item => ({ ...item, _wishlistSubType: 'movies' })) : []),
          ...(Array.isArray(series) ? series.map(item => ({ ...item, _wishlistSubType: 'series' })) : []),
        ];
        if (!whatToWatchPool.length) {
          document.getElementById('discovery-modal-body').innerHTML = `
            <div class="text-center py-8 px-4 space-y-2 discovery-card-enter">
              <p class="text-sm font-semibold text-slate-200">İstek listen şu an boş.</p>
              <p class="text-xs text-slate-400 leading-relaxed">İzlemek istediğin film veya dizileri İstek Listesi sekmesine ekledikten sonra buradan rastgele seçim yapabilirsin.</p>
            </div>`;
          document.getElementById('discovery-modal-actions').innerHTML = `
            <button type="button" onclick="closeDiscoveryModal()" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-400 hover:text-white hover:bg-slate-800 transition">Kapat</button>
            <button type="button" onclick="switchMediaType('wishlist')" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition">İstek Listesine Git</button>`;
          refreshIcons();
          return;
        }
        pickNextWishlistItem(false);
      } catch (error) {
        if (error.name !== 'AbortError' && requestId === discoveryRequestId && discoveryModalMode === 'what-to-watch') {
          showError('discovery-modal-status', error);
          document.getElementById('discovery-modal-body').innerHTML = '';
          document.getElementById('discovery-modal-actions').innerHTML = `
            <button type="button" onclick="closeDiscoveryModal()" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-400 hover:text-white hover:bg-slate-800 transition">Kapat</button>`;
        }
      }
    }

    function pickNextWishlistItem(animate = true) {
      if (!whatToWatchPool.length) return;
      const body = document.getElementById('discovery-modal-body');
      const reveal = () => {
        if (discoveryModalMode !== 'what-to-watch') return;
        const previousId = whatToWatchCurrent?.imdbID || null;
        const candidates = whatToWatchPool.length > 1
          ? whatToWatchPool.filter(item => item.imdbID !== previousId)
          : whatToWatchPool;
        const picked = candidates[Math.floor(Math.random() * candidates.length)];
        whatToWatchCurrent = picked;

        const isMovie = picked._wishlistSubType === 'movies';
        const posterSrc = posterSource(picked);
        const imdbBadge = picked.imdb_rating && picked.imdb_rating !== 'N/A'
          ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#f5c518] text-black font-black text-xs whitespace-nowrap">IMDb ${escapeHtml(picked.imdb_rating)}</span>`
          : '';
        const typeBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">${isMovie ? 'Film' : 'Dizi'}</span>`;
        const metaParts = [picked.year, picked.runtime && picked.runtime !== 'N/A' ? picked.runtime : '', picked.director].filter(Boolean);
        const plotText = picked.plot && picked.plot !== 'N/A' ? picked.plot : '';

        body.innerHTML = `
          <div class="flex flex-col sm:flex-row gap-4 items-start discovery-card-enter">
            <div class="w-32 sm:w-40 aspect-[2/3] shrink-0 overflow-hidden rounded-xl border border-app-border shadow-lg bg-slate-900">
              <img src="${escapeHtml(posterSrc)}" data-fallback="${escapeHtml(safePosterUrl(picked.poster))}" onerror="handlePosterError(this)" alt="${escapeHtml(picked.title)}" class="w-full h-full object-cover">
            </div>
            <div class="flex-1 min-w-0 space-y-2.5 text-left">
              <div class="flex flex-wrap items-center gap-2">
                ${typeBadge}
                ${imdbBadge}
              </div>
              <div>
                <h4 class="text-lg sm:text-xl font-extrabold text-white tracking-tight leading-tight">${escapeHtml(picked.title)}</h4>
                ${metaParts.length ? `<p class="text-xs text-slate-400 font-medium mt-1">${escapeHtml(metaParts.join(' • '))}</p>` : ''}
              </div>
              ${renderDiscoveryTags(picked.tags)}
              ${plotText ? `<p class="text-xs text-slate-300 leading-relaxed line-clamp-4 pt-1">${escapeHtml(plotText)}</p>` : ''}
              ${picked.notes ? `<p class="text-xs text-slate-400 italic line-clamp-2 pt-1">"${escapeHtml(picked.notes)}"</p>` : ''}
            </div>
          </div>`;

        const canRetry = whatToWatchPool.length > 1;
        document.getElementById('discovery-modal-actions').innerHTML = `
          <button type="button" onclick="pickNextWishlistItem(true)" ${canRetry ? '' : 'disabled'} class="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-app-border transition disabled:opacity-60" title="${canRetry ? 'Farklı bir yapım öner' : 'İstek listende tek yapım bulunuyor'}">
            <i data-lucide="refresh-cw" class="w-4 h-4"></i>
            <span>Tekrar Dene</span>
          </button>
          <button type="button" onclick="confirmWhatToWatchItem()" class="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition">
            <i data-lucide="check" class="w-4 h-4"></i>
            <span>Tamamdır</span>
          </button>`;
        refreshIcons();
      };

      if (animate && body.firstElementChild) {
        body.firstElementChild.classList.add('discovery-shuffling');
        setTimeout(reveal, 150);
      } else {
        reveal();
      }
    }

    function confirmWhatToWatchItem() {
      const picked = whatToWatchCurrent;
      if (!picked) {
        closeDiscoveryModal();
        return;
      }
      const targetSub = picked._wishlistSubType === 'series' ? 'series' : 'movies';
      const targetId = picked.imdbID;
      activateLibrary('wishlist', targetSub, { view: 'gallery', selectedId: targetId });
    }

    // ---- 2. BENİ ŞAŞIRT (Seçkin TMDB Havuzundan Rastgele Keşif) ----
    function openSurpriseModal() {
      openDiscoveryModalShell('surprise', 'dices', 'Beni Şaşırt', 'Yüksek puanlı seçkin film havuzundan rastgele keşif.');
      surpriseCurrent = null;
      surpriseAdding = false;
      fetchSurpriseMovie();
    }

    async function fetchSurpriseMovie() {
      if (discoveryModalMode !== 'surprise') return;
      discoveryController?.abort();
      const requestId = ++discoveryRequestId;
      discoveryController = new AbortController();
      surpriseAdding = false;
      showStatus('discovery-modal-status');

      const body = document.getElementById('discovery-modal-body');
      if (body.firstElementChild) {
        body.firstElementChild.classList.add('discovery-shuffling');
      } else {
        renderDiscoveryLoading('Seçkin havuzdan film seçiliyor…');
      }
      document.getElementById('discovery-modal-actions').innerHTML = `
        <button type="button" disabled class="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 text-slate-400 opacity-70">
          <i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i>
          <span>Seçiliyor…</span>
        </button>`;
      refreshIcons();

      try {
        const excludeParam = [...surpriseSeenIds].slice(-80).join(',');
        const url = excludeParam ? `/api/discover/surprise?exclude=${encodeURIComponent(excludeParam)}` : '/api/discover/surprise';
        const data = await requestJson(url, { signal: discoveryController.signal });
        if (requestId !== discoveryRequestId || discoveryModalMode !== 'surprise') return;
        const movie = data?.item;
        if (!movie || !movie.tmdb_id) {
          throw new ApiError('Film önerisi alınamadı. Tekrar deneyin.');
        }
        surpriseCurrent = movie;
        surpriseSeenIds.add(movie.tmdb_id);
        renderSurpriseCard(movie, false);
      } catch (error) {
        if (error.name !== 'AbortError' && requestId === discoveryRequestId && discoveryModalMode === 'surprise') {
          showError('discovery-modal-status', error);
          body.innerHTML = '';
          document.getElementById('discovery-modal-actions').innerHTML = `
            <button type="button" onclick="closeDiscoveryModal()" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-400 hover:text-white hover:bg-slate-800 transition">Kapat</button>
            <button type="button" onclick="fetchSurpriseMovie()" class="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition">
              <i data-lucide="dices" class="w-4 h-4"></i>
              <span>Tekrar Zar At</span>
            </button>`;
          refreshIcons();
        }
      }
    }

    function surprisePosterCandidates(movie) {
      const seen = new Set();
      const urls = [];
      const add = value => {
        const clean = safePosterUrl(value);
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          urls.push(clean);
        }
      };
      add(movie?.poster_local);
      add(movie?.poster);
      if (Array.isArray(movie?.poster_fallbacks)) {
        movie.poster_fallbacks.forEach(add);
      }
      return urls;
    }

    function renderSurpriseCard(movie, added = false) {
      const body = document.getElementById('discovery-modal-body');
      const posterCandidates = surprisePosterCandidates(movie);
      const posterSrc = posterCandidates[0] || NO_POSTER_SVG;
      const scoreBadge = movie.vote_average
        ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/10 text-amber-300 border border-amber-500/40 whitespace-nowrap"><i data-lucide="star" class="w-3.5 h-3.5 fill-amber-400 text-amber-400"></i><span>${escapeHtml(movie.vote_average)}</span></span>`
        : '';
      const metaParts = [movie.year, movie.runtime].filter(Boolean);

      body.innerHTML = `
        <div class="flex flex-col sm:flex-row gap-4 items-start discovery-card-enter">
          <div class="w-32 sm:w-40 aspect-[2/3] shrink-0 overflow-hidden rounded-xl border border-app-border shadow-lg bg-slate-900">
            <img id="surprise-poster-img" referrerpolicy="no-referrer" alt="${escapeHtml(movie.title)}" class="w-full h-full object-cover">
          </div>
          <div class="flex-1 min-w-0 space-y-2.5 text-left">
            <div class="flex flex-wrap items-center gap-2">
              ${scoreBadge}
              ${metaParts.length ? `<span class="text-xs text-slate-400 font-medium">${escapeHtml(metaParts.join(' • '))}</span>` : ''}
            </div>
            <h4 class="text-lg sm:text-xl font-extrabold text-white tracking-tight leading-tight">${escapeHtml(movie.title)}</h4>
            ${renderDiscoveryTags(movie.tags)}
            <p class="text-xs text-slate-300 leading-relaxed line-clamp-4 pt-1">${escapeHtml(movie.overview || 'Bu yapım için özet bilgisi bulunmuyor.')}</p>
          </div>
        </div>`;

      const posterImg = document.getElementById('surprise-poster-img');
      if (posterImg) {
        let fallbackIndex = 1;
        posterImg.onerror = () => {
          while (fallbackIndex < posterCandidates.length) {
            const nextSrc = posterCandidates[fallbackIndex++];
            if (nextSrc && posterImg.src !== nextSrc) {
              posterImg.src = nextSrc;
              return;
            }
          }
          posterImg.onerror = null;
          posterImg.src = NO_POSTER_SVG;
        };
        posterImg.src = posterSrc;
      }

      const addButtonHtml = added
        ? `<button type="button" disabled class="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
            <i data-lucide="check" class="w-4 h-4"></i>
            <span>İstek Listesinde</span>
          </button>`
        : `<button type="button" id="surprise-add-btn" onclick="addSurpriseToWishlist()" class="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition">
            <i data-lucide="bookmark" class="w-4 h-4"></i>
            <span>İstek Listesine Ekle</span>
          </button>`;

      document.getElementById('discovery-modal-actions').innerHTML = `
        <button type="button" onclick="fetchSurpriseMovie()" class="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-app-border transition">
          <i data-lucide="dices" class="w-4 h-4"></i>
          <span>Tekrar Zar At</span>
        </button>
        ${addButtonHtml}`;
      refreshIcons();
    }

    async function addSurpriseToWishlist() {
      if (!surpriseCurrent || surpriseAdding || discoveryModalMode !== 'surprise') return;
      const movie = surpriseCurrent;
      const btn = document.getElementById('surprise-add-btn');
      surpriseAdding = true;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Ekleniyor…';
      }
      showStatus('discovery-modal-status');
      try {
        const data = await requestJson('/api/discover/add-wishlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tmdb_id: movie.tmdb_id }),
        });
        applyCounts(data.counts);
        markTrendingItemAsWishlist(movie.tmdb_id);
        if (currentMediaType === 'wishlist_movies' && libraryReadyType === 'wishlist_movies' && data.item) {
          upsertCurrentItem(data.item);
          renderSidebar();
          renderFilterControls();
          renderActiveView();
        }
        if (discoveryModalMode === 'surprise' && surpriseCurrent?.tmdb_id === movie.tmdb_id) {
          renderSurpriseCard(movie, true);
          showStatus('discovery-modal-status', `"${movie.title}" istek listene eklendi.`);
        }
      } catch (error) {
        if (discoveryModalMode === 'surprise') {
          showError('discovery-modal-status', error);
          renderSurpriseCard(movie, false);
        }
      } finally {
        surpriseAdding = false;
      }
    }

    // ---- 3. HAFTANIN TRENDLERİ ----
    function markTrendingItemAsWishlist(tmdbId) {
      let changed = false;
      trendingItems.forEach(item => {
        if (item.tmdb_id === tmdbId && item.status === 'none') {
          item.status = 'wishlist';
          changed = true;
        }
      });
      if (changed && currentSection === 'trending') {
        renderTrendingView();
      }
    }

    async function fetchTrendingMovies(force = false) {
      if (!force && trendingLoaded && trendingItems.length) {
        renderTrendingView();
        return;
      }
      trendingController?.abort();
      const requestId = ++trendingRequestId;
      trendingController = new AbortController();
      const grid = document.getElementById('trending-grid');
      const refreshBtn = document.getElementById('trending-refresh-btn');
      if (refreshBtn) refreshBtn.disabled = true;
      grid.innerHTML = `
        <div class="col-span-full flex flex-col items-center justify-center py-20 gap-3 text-slate-400">
          <i data-lucide="loader-2" class="w-5 h-5 text-blue-400 animate-spin"></i>
          <span class="text-xs sm:text-sm">Haftanın trend filmleri yükleniyor…</span>
        </div>`;
      refreshIcons();
      try {
        const data = await requestJson('/api/discover/trending', { signal: trendingController.signal });
        if (requestId !== trendingRequestId) return;
        trendingItems = Array.isArray(data?.items) ? data.items : [];
        trendingLoaded = true;
        if (currentSection === 'trending') renderTrendingView();
      } catch (error) {
        if (error.name !== 'AbortError' && requestId === trendingRequestId && currentSection === 'trending') {
          const message = error instanceof ApiError ? error.message : 'Haftanın trendleri yüklenemedi. Lütfen tekrar dene.';
          document.getElementById('trending-badge-count').textContent = '0 film';
          grid.innerHTML = `
            <div class="col-span-full text-center py-16 px-4 space-y-3 bg-app-sidebar/40 border border-app-border/80 rounded-2xl">
              <p class="text-sm text-amber-300 font-medium">${escapeHtml(message)}</p>
              <button type="button" onclick="fetchTrendingMovies(true)" class="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 transition">
                <i data-lucide="refresh-cw" class="w-4 h-4"></i>
                <span>Tekrar dene</span>
              </button>
            </div>`;
          refreshIcons();
        }
      } finally {
        if (requestId === trendingRequestId && refreshBtn) refreshBtn.disabled = false;
      }
    }

    function renderTrendingView() {
      const grid = document.getElementById('trending-grid');
      const badgeCount = document.getElementById('trending-badge-count');
      if (!grid) return;

      const fold = value => String(value || '').normalize('NFC').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i');
      const query = fold(filterState.search);
      const visible = query
        ? trendingItems.filter(item =>
            [item.title, item.localized_title, item.original_title, item.year, ...(item.tags || [])]
              .some(field => fold(field).includes(query))
          )
        : trendingItems;

      if (badgeCount) badgeCount.textContent = `${visible.length} film`;

      if (!visible.length) {
        grid.innerHTML = `<div class="col-span-full text-center py-16 text-slate-500 text-sm">${query ? 'Aramanızla eşleşen trend film bulunamadı.' : 'Gösterilecek trend film bulunamadı.'}</div>`;
        return;
      }

      grid.replaceChildren();
      visible.forEach(item => {
        const posterSrc = safePosterUrl(item.poster) || NO_POSTER_SVG;
        const card = document.createElement('div');
        card.className = 'bg-app-sidebar/80 border border-app-border/90 rounded-2xl overflow-hidden flex flex-col shadow-lg hover:border-slate-700 transition';

        const scoreOverlay = item.vote_average
          ? `<span class="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#080d19]/85 backdrop-blur-sm border border-app-border text-[11px] font-bold text-amber-300">
               <i data-lucide="star" class="w-3 h-3 fill-amber-400 text-amber-400"></i>${escapeHtml(item.vote_average)}
             </span>`
          : '';

        let footerActionHtml = '';
        if (item.status === 'watched') {
          footerActionHtml = `
            <span class="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
              <i data-lucide="check" class="w-3.5 h-3.5"></i>
              <span>Arşivde</span>
            </span>`;
        } else if (item.status === 'wishlist') {
          footerActionHtml = `
            <span class="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold bg-blue-500/10 text-blue-300 border border-blue-500/30">
              <i data-lucide="bookmark" class="w-3.5 h-3.5"></i>
              <span>İstek Listesinde</span>
            </span>`;
        } else {
          const isAdding = pendingTrendingAdds.has(item.tmdb_id);
          footerActionHtml = `
            <button type="button" onclick="addTrendingToWishlist(${Number(item.tmdb_id)})" ${isAdding ? 'disabled' : ''} class="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white border border-app-border transition disabled:opacity-60">
              <i data-lucide="${isAdding ? 'loader-2' : 'plus-circle'}" class="w-3.5 h-3.5 ${isAdding ? 'animate-spin' : ''}"></i>
              <span>${isAdding ? 'Ekleniyor…' : 'İstek Listesine Ekle'}</span>
            </button>`;
        }

        const genreSummary = normalizeTags(item.tags || []).slice(0, 2).join(' • ');
        card.innerHTML = `
          <div class="relative aspect-[2/3] w-full bg-slate-900 overflow-hidden">
            <img src="${escapeHtml(posterSrc)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src=NO_POSTER_SVG" alt="${escapeHtml(item.title)}" class="w-full h-full object-cover">
            ${scoreOverlay}
          </div>
          <div class="p-3 flex-1 flex flex-col justify-between gap-3">
            <div>
              <h3 class="font-bold text-white text-sm line-clamp-1" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</h3>
              <p class="text-[11px] text-slate-400 mt-0.5 line-clamp-1">${escapeHtml(item.year || '-')}${genreSummary ? ` • ${escapeHtml(genreSummary)}` : ''}</p>
            </div>
            <div>${footerActionHtml}</div>
          </div>`;
        grid.appendChild(card);
      });
      refreshIcons();
    }

    async function addTrendingToWishlist(tmdbId) {
      if (!Number.isInteger(tmdbId) || pendingTrendingAdds.has(tmdbId)) return;
      pendingTrendingAdds.add(tmdbId);
      renderTrendingView();
      try {
        const data = await requestJson('/api/discover/add-wishlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tmdb_id: tmdbId }),
        });
        applyCounts(data.counts);
        markTrendingItemAsWishlist(tmdbId);
        if (data?.item?.title) {
          showStatus('library-status', `"${data.item.title}" istek listenize eklendi.`);
        }
      } catch (error) {
        showError('library-status', error);
      } finally {
        pendingTrendingAdds.delete(tmdbId);
        if (currentSection === 'trending') renderTrendingView();
      }
    }

    // ================= FAZ 2: YILLIK HEDEF, SESSİZ ÖZET, İSTATİSTİKLER, YEDEKLEME, HAKKINDA =================
    const UTILITY_MODAL_IDS = ['goal-modal', 'stats-modal', 'backup-modal', 'about-modal'];

    function formatHoursLabel(hours) {
      if (!hours || hours <= 0) return '0 sa';
      const rounded = hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10;
      return `~${rounded} sa`;
    }

    function applyUserSummary(summary) {
      if (!summary || typeof summary !== 'object') return;
      userSummary = summary;
      if (summary.counts) applyCounts(summary.counts);

      const goal = summary.goal;
      if (goal) {
        const label = document.getElementById('sidebar-goal-label');
        const progress = document.getElementById('sidebar-goal-progress');
        const bar = document.getElementById('sidebar-goal-bar');
        if (label) label.textContent = `${goal.year} Hedefi`;
        if (progress) progress.textContent = `${goal.current_count} / ${goal.target}`;
        if (bar) bar.style.width = `${Math.max(0, Math.min(100, goal.percent || 0))}%`;
      }

      const ov = summary.overview;
      const summaryEl = document.getElementById('sidebar-summary-text');
      if (ov && summaryEl) {
        if (!ov.total_watched) {
          summaryEl.textContent = 'Henüz izlenen yapım yok';
        } else {
          const parts = [`${ov.total_watched} yapım`];
          if (ov.average_rating !== null && ov.average_rating !== undefined) {
            parts.push(`★ ${ov.average_rating}`);
          }
          if (ov.total_hours > 0) {
            parts.push(formatHoursLabel(ov.total_hours));
          }
          summaryEl.textContent = parts.join(' · ');
        }
      }
    }

    async function fetchUserSummary() {
      const requestId = ++summaryRequestId;
      try {
        const data = await requestJson('/api/summary');
        if (requestId === summaryRequestId) {
          applyUserSummary(data);
        }
        return data;
      } catch (_) {
        return userSummary;
      }
    }

    function openUtilityModal(modalId) {
      closeModal();
      closeDiscoveryModal();
      closeAllControlPopovers();
      if (window.innerWidth < 768) toggleSidebar(false);
      UTILITY_MODAL_IDS.forEach(id => {
        if (id !== modalId) {
          const other = document.getElementById(id);
          if (other && !other.classList.contains('hidden')) {
            other.classList.add('hidden');
            other.setAttribute('aria-hidden', 'true');
          }
        }
      });
      const modal = document.getElementById(modalId);
      if (!modal) return;
      if (!activeUtilityModalId) {
        utilityReturnFocus = document.activeElement;
        utilityBodyOverflow = document.body.style.overflow;
      }
      activeUtilityModalId = modalId;
      modal.classList.remove('hidden');
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      for (const element of [document.querySelector('main'), document.getElementById('app-sidebar'), document.getElementById('sidebar-backdrop')]) {
        if (element) element.inert = true;
      }
      refreshIcons();
    }

    function closeUtilityModal(modalId = activeUtilityModalId) {
      if (!modalId) return;
      const modal = document.getElementById(modalId);
      const wasOpen = modal && !modal.classList.contains('hidden');
      if (modal) {
        modal.classList.add('hidden');
        modal.setAttribute('aria-hidden', 'true');
      }
      if (activeUtilityModalId === modalId) {
        activeUtilityModalId = null;
      }
      if (!activeUtilityModalId) {
        for (const element of [document.querySelector('main'), document.getElementById('app-sidebar'), document.getElementById('sidebar-backdrop')]) {
          if (element) element.inert = false;
        }
        if (wasOpen) {
          document.body.style.overflow = utilityBodyOverflow;
          if (utilityReturnFocus?.isConnected) utilityReturnFocus.focus();
        }
      }
    }

    // ---- 1. YILLIK HEDEF MODALI ----
    function stepGoalInput(inputId, delta) {
      const input = document.getElementById(inputId);
      if (!input || input.disabled) return;
      const min = input.min !== '' ? parseInt(input.min, 10) : 0;
      const max = input.max !== '' ? parseInt(input.max, 10) : Number.MAX_SAFE_INTEGER;
      const parsed = parseInt(input.value, 10);
      const current = Number.isNaN(parsed) ? min : parsed;
      const next = Math.min(max, Math.max(min, current + delta));
      input.value = String(next);
      updateGoalModalPreview();
    }

    function updateGoalModalPreview() {
      const targetVal = parseInt(document.getElementById('goal-target-input')?.value, 10) || 1;
      const baseVal = Math.max(0, parseInt(document.getElementById('goal-base-input')?.value, 10) || 0);
      const recorded = userSummary?.goal?.recorded_count || 0;
      const current = baseVal + recorded;
      const pct = targetVal > 0 ? Math.min(100, Math.round((current / targetVal) * 100)) : 0;
      const sumEl = document.getElementById('goal-modal-summary');
      const barEl = document.getElementById('goal-modal-bar');
      if (sumEl) sumEl.textContent = `${current} / ${targetVal} (%${pct})`;
      if (barEl) barEl.style.width = `${pct}%`;
    }

    async function openGoalModal() {
      openUtilityModal('goal-modal');
      showStatus('goal-modal-status');
      const summary = await fetchUserSummary();
      const goal = summary?.goal || { year: new Date().getFullYear(), target: 50, base_count: 0, recorded_count: 0, current_count: 0, percent: 0 };
      document.getElementById('goal-modal-heading').textContent = `${goal.year} İzleme Hedefi`;
      const targetInput = document.getElementById('goal-target-input');
      const baseInput = document.getElementById('goal-base-input');
      targetInput.value = goal.target;
      baseInput.value = goal.base_count;
      targetInput.oninput = updateGoalModalPreview;
      baseInput.oninput = updateGoalModalPreview;
      document.getElementById('goal-modal-recorded-hint').textContent = `${goal.year} yılında otomatik kaydedilen: ${goal.recorded_count} yapım`;
      updateGoalModalPreview();
    }

    async function handleGoalSubmit(event) {
      event.preventDefault();
      if (goalSaveInFlight) return;
      const target = parseInt(document.getElementById('goal-target-input').value, 10);
      const baseCount = parseInt(document.getElementById('goal-base-input').value, 10);
      const year = userSummary?.goal?.year || new Date().getFullYear();
      const btn = document.getElementById('goal-submit-btn');
      goalSaveInFlight = true;
      btn.disabled = true;
      showStatus('goal-modal-status', 'Kaydediliyor…');
      try {
        const data = await requestJson('/api/goal', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target, base_count: baseCount, year }),
        });
        if (data?.summary) applyUserSummary(data.summary);
        closeUtilityModal('goal-modal');
        showStatus('library-status', `${year} izleme hedefi güncellendi.`);
      } catch (error) {
        showError('goal-modal-status', error);
      } finally {
        goalSaveInFlight = false;
        btn.disabled = false;
      }
    }

    // ---- 2. İSTATİSTİKLER MODALI (SAF CSS BARLAR) ----
    function renderStatBarList(items, labelKey, barClass = '') {
      if (!items || !items.length) {
        return '<p class="text-xs text-slate-500 py-2">Yeterli veri bulunmuyor.</p>';
      }
      const maxVal = Math.max(...items.map(it => it.count), 1);
      return `<div class="space-y-2.5">${items.map(item => {
        const widthPct = item.count > 0 ? Math.max(4, Math.round((item.count / maxVal) * 100)) : 0;
        return `
          <div class="space-y-1">
            <div class="flex items-center justify-between text-xs gap-2">
              <span class="text-slate-300 truncate">${escapeHtml(item[labelKey])}</span>
              <span class="text-slate-400 font-semibold tabular-nums shrink-0">${escapeHtml(item.count)}</span>
            </div>
            <div class="stat-bar-track">
              <div class="stat-bar-fill ${barClass}" style="width: ${widthPct}%"></div>
            </div>
          </div>`;
      }).join('')}</div>`;
    }

    async function openStatsModal() {
      openUtilityModal('stats-modal');
      const body = document.getElementById('stats-modal-body');
      body.innerHTML = `
        <div class="flex items-center justify-center py-12 gap-2.5 text-slate-400 text-xs sm:text-sm">
          <i data-lucide="loader-2" class="w-4 h-4 text-blue-400 animate-spin"></i>
          <span>İstatistikler hesaplanıyor…</span>
        </div>`;
      refreshIcons();

      const summary = await fetchUserSummary();
      if (activeUtilityModalId !== 'stats-modal') return;
      if (!summary || !summary.overview?.total_watched) {
        body.innerHTML = `
          <div class="text-center py-10 space-y-2">
            <p class="text-sm font-semibold text-slate-200">Henüz istatistik oluşturacak kayıt yok.</p>
            <p class="text-xs text-slate-400">İzlediğin film ve dizileri ekledikçe kişisel analizlerin burada otomatik görünecek.</p>
          </div>`;
        return;
      }

      const ov = summary.overview;
      const st = summary.stats;
      const split = st.media_split;
      const ratingRows = (st.rating_distribution || []).map(r => ({ label: `★ ${r.rating}`, count: r.count }));

      body.innerHTML = `
        <!-- Özet Kartlar -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div class="bg-app-bg/60 border border-app-border/80 rounded-xl p-3.5">
            <div class="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Toplam İzlenen</div>
            <div class="text-2xl font-extrabold text-white tabular-nums mt-1">${escapeHtml(ov.total_watched)}</div>
            <div class="text-[11px] text-slate-500 mt-0.5 tabular-nums">${escapeHtml(ov.movies_count)} film · ${escapeHtml(ov.series_count)} dizi</div>
          </div>
          <div class="bg-app-bg/60 border border-app-border/80 rounded-xl p-3.5">
            <div class="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Ortalama Puanım</div>
            <div class="text-2xl font-extrabold text-amber-300 tabular-nums mt-1">${ov.average_rating !== null ? `${escapeHtml(ov.average_rating)} / 10` : '—'}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">Kişisel puan ortalaması</div>
          </div>
          <div class="bg-app-bg/60 border border-app-border/80 rounded-xl p-3.5">
            <div class="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Tahmini İzleme</div>
            <div class="text-2xl font-extrabold text-blue-300 tabular-nums mt-1">${escapeHtml(formatHoursLabel(ov.total_hours))}</div>
            <div class="text-[11px] text-slate-500 mt-0.5 tabular-nums">${escapeHtml(ov.runtime_items)} yapımdan hesaplandı</div>
          </div>
        </div>

        <!-- Detaylı Dağılımlar -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="bg-app-bg/60 border border-app-border/80 rounded-xl p-4 space-y-3">
            <h4 class="text-xs font-bold text-slate-300 uppercase tracking-wider">Puan Dağılımı</h4>
            ${renderStatBarList(ratingRows, 'label', 'stat-bar-fill-amber')}
          </div>
          <div class="bg-app-bg/60 border border-app-border/80 rounded-xl p-4 space-y-3">
            <h4 class="text-xs font-bold text-slate-300 uppercase tracking-wider">En Çok İzlenen Türler</h4>
            ${renderStatBarList(st.top_genres, 'name', '')}
          </div>
          <div class="bg-app-bg/60 border border-app-border/80 rounded-xl p-4 space-y-3">
            <h4 class="text-xs font-bold text-slate-300 uppercase tracking-wider">En Çok İzlenen Yönetmenler</h4>
            ${renderStatBarList(st.top_directors, 'name', 'stat-bar-fill-emerald')}
          </div>
          <div class="bg-app-bg/60 border border-app-border/80 rounded-xl p-4 space-y-3">
            <h4 class="text-xs font-bold text-slate-300 uppercase tracking-wider">On Yıllara Göre Dağılım</h4>
            ${renderStatBarList(st.decades, 'decade', '')}
          </div>
        </div>`;
      refreshIcons();
    }

    // ---- 3. YEDEKLE VE GERİ YÜKLE MODALI ----
    function openBackupModal() {
      openUtilityModal('backup-modal');
      showStatus('backup-modal-status');
      parsedBackupPayload = null;
      const input = document.getElementById('backup-file-input');
      if (input) input.value = '';
      const preview = document.getElementById('backup-file-preview');
      if (preview) {
        preview.classList.add('hidden');
        preview.replaceChildren();
      }
      const btn = document.getElementById('backup-restore-btn');
      if (btn) btn.disabled = true;
    }

    function downloadBackup(format) {
      const fmt = format === 'csv' ? 'csv' : 'json';
      window.location.href = `/api/backup/export?format=${fmt}`;
      showStatus('backup-modal-status', fmt === 'csv' ? 'CSV yedeği indiriliyor…' : 'JSON tam yedeği indiriliyor…');
    }

    async function handleBackupFileSelect(event) {
      parsedBackupPayload = null;
      const preview = document.getElementById('backup-file-preview');
      const restoreBtn = document.getElementById('backup-restore-btn');
      restoreBtn.disabled = true;
      preview.classList.add('hidden');
      showStatus('backup-modal-status');

      const file = event.target?.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        showStatus('backup-modal-status', 'Seçilen dosya çok büyük (en fazla 2 MB desteklenir).', { error: true });
        return;
      }
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || typeof data !== 'object' || !data.data || typeof data.data !== 'object') {
          throw new Error('Geçersiz FilmTrack yedek biçimi.');
        }
        const mCount = Array.isArray(data.data.movies) ? data.data.movies.length : 0;
        const sCount = Array.isArray(data.data.series) ? data.data.series.length : 0;
        const wmCount = Array.isArray(data.data.wishlist_movies) ? data.data.wishlist_movies.length : 0;
        const wsCount = Array.isArray(data.data.wishlist_series) ? data.data.wishlist_series.length : 0;
        const goalsCount = data.meta?.goals && typeof data.meta.goals === 'object' ? Object.keys(data.meta.goals).length : 0;

        parsedBackupPayload = data;
        preview.innerHTML = `
          <div class="font-semibold text-white">Yedek özeti doğrulandı</div>
          <div class="text-slate-400 tabular-nums">Filmler: ${mCount} · Diziler: ${sCount} · İstek Listesi: ${wmCount + wsCount}${goalsCount ? ` · Hedefler: ${goalsCount}` : ''}</div>
          ${data.exported_at ? `<div class="text-[11px] text-slate-500">Tarih: ${escapeHtml(data.exported_at)}</div>` : ''}`;
        preview.classList.remove('hidden');
        restoreBtn.disabled = false;
      } catch (_) {
        showStatus('backup-modal-status', 'Dosya okunamadı. Lütfen geçerli bir FilmTrack .json yedeği seçin.', { error: true });
      }
    }

    async function executeBackupRestore() {
      if (!parsedBackupPayload || backupRestoreInFlight) return;
      const modeInput = document.querySelector('input[name="restore-mode"]:checked');
      const mode = modeInput?.value === 'overwrite' ? 'overwrite' : 'merge';
      const isOverwrite = mode === 'overwrite';
      const confirmed = await openConfirmModal({
        title: isOverwrite ? 'Mevcut Verilerin Üzerine Yaz' : 'Yedeği Koleksiyonla Birleştir',
        subtitle: isOverwrite ? 'Bu işlem mevcut verileri değiştirir.' : 'Mevcut kayıtların korunur.',
        message: isOverwrite
          ? 'DİKKAT: Mevcut tüm film, dizi, istek listesi ve hedef verilerin seçilen yedekle değiştirilecek. Devam etmek istediğine emin misin?'
          : 'Seçilen yedekteki eksik kayıtlar mevcut koleksiyonunla birleştirilecek. Onaylıyor musun?',
        confirmLabel: isOverwrite ? 'Üzerine Yaz' : 'Birleştir',
        cancelLabel: 'Vazgeç',
        tone: isOverwrite ? 'danger' : 'primary',
        icon: isOverwrite ? 'alert-triangle' : 'upload',
        confirmIcon: isOverwrite ? 'alert-triangle' : 'check',
      });
      if (!confirmed) return;

      const btn = document.getElementById('backup-restore-btn');
      backupRestoreInFlight = true;
      btn.disabled = true;
      showStatus('backup-modal-status', 'Yedek doğrulanıyor ve geri yükleniyor…');
      try {
        const result = await requestJson('/api/backup/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode, backup: parsedBackupPayload }),
        });
        if (result?.summary) applyUserSummary(result.summary);
        trendingLoaded = false;
        if (currentSection !== 'trending') {
          fetchLibraryData(false);
        }
        closeUtilityModal('backup-modal');
        showStatus('library-status', mode === 'overwrite'
          ? 'Yedek başarıyla geri yüklendi (mevcut verilerin üzerine yazıldı).'
          : 'Yedek mevcut koleksiyonunla başarıyla birleştirildi.');
      } catch (error) {
        showError('backup-modal-status', error);
      } finally {
        backupRestoreInFlight = false;
        btn.disabled = !parsedBackupPayload;
      }
    }

    // ---- 4. HAKKINDA MODALI ----
    function openAboutModal() {
      openUtilityModal('about-modal');
    }

    // ---- 5. ÖZEL ONAY MODALI ----
    let confirmModalResolve = null;
    let confirmReturnFocus = null;
    let confirmBodyOverflow = '';

    function renderConfirmIcon(name, sizeClass) {
      if (name === 'alert-triangle') {
        return `<svg class="${sizeClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`;
      }
      return `<i data-lucide="${escapeHtml(name)}" class="${sizeClass}"></i>`;
    }

    function openConfirmModal({
      title = 'Onay',
      subtitle = '',
      message = '',
      itemTitle = '',
      itemYear = '',
      itemIcon = 'film',
      confirmLabel = 'Onayla',
      cancelLabel = 'Vazgeç',
      tone = 'danger',
      icon = 'alert-triangle',
      confirmIcon = 'check',
    } = {}) {
      const modal = document.getElementById('confirm-modal');
      if (!modal) return Promise.resolve(false);
      if (confirmModalResolve) {
        const prevResolve = confirmModalResolve;
        confirmModalResolve = null;
        prevResolve(false);
      }

      const headingEl = document.getElementById('confirm-modal-heading');
      const subtitleEl = document.getElementById('confirm-modal-subtitle');
      const messageEl = document.getElementById('confirm-modal-message');
      const iconWrap = document.getElementById('confirm-modal-icon-wrap');
      const itemWrap = document.getElementById('confirm-modal-item');
      const itemIconWrap = document.getElementById('confirm-modal-item-icon-wrap');
      const itemTitleEl = document.getElementById('confirm-modal-item-title');
      const itemYearEl = document.getElementById('confirm-modal-item-year');
      const cancelBtn = document.getElementById('confirm-modal-cancel');
      const acceptBtn = document.getElementById('confirm-modal-accept');
      const acceptIconWrap = document.getElementById('confirm-modal-accept-icon-wrap');
      const acceptLabelEl = document.getElementById('confirm-modal-accept-label');

      if (headingEl) headingEl.textContent = title;
      if (subtitleEl) {
        subtitleEl.textContent = subtitle;
        subtitleEl.classList.toggle('hidden', !subtitle);
      }
      if (messageEl) messageEl.textContent = message;

      if (iconWrap) {
        iconWrap.className = `confirm-icon-badge ${tone === 'primary' ? 'confirm-icon-primary' : (tone === 'warning' ? 'confirm-icon-warning' : 'confirm-icon-danger')}`;
        iconWrap.innerHTML = renderConfirmIcon(icon, 'w-5 h-5');
      }

      if (itemWrap && itemTitleEl && itemYearEl) {
        if (itemTitle) {
          itemTitleEl.textContent = itemTitle;
          if (itemIconWrap) {
            itemIconWrap.innerHTML = renderConfirmIcon(itemIcon, 'w-4 h-4');
          }
          const cleanYear = itemYear && String(itemYear).trim() && String(itemYear).trim() !== 'N/A' ? String(itemYear).trim() : '';
          itemYearEl.textContent = cleanYear;
          itemYearEl.classList.toggle('hidden', !cleanYear);
          itemWrap.classList.remove('hidden');
        } else {
          itemWrap.classList.add('hidden');
        }
      }

      if (cancelBtn) cancelBtn.textContent = cancelLabel;
      if (acceptLabelEl) acceptLabelEl.textContent = confirmLabel;
      if (acceptIconWrap) {
        acceptIconWrap.innerHTML = renderConfirmIcon(confirmIcon, 'w-4 h-4');
      }
      if (acceptBtn) {
        acceptBtn.className = `inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition ${tone === 'primary' ? 'confirm-btn-primary' : 'confirm-btn-danger'}`;
      }

      confirmReturnFocus = document.activeElement;
      confirmBodyOverflow = document.body.style.overflow;
      modal.classList.remove('hidden');
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      refreshIcons();
      requestAnimationFrame(() => {
        (cancelBtn || modal).focus();
      });

      return new Promise(resolve => {
        confirmModalResolve = resolve;
      });
    }

    function closeConfirmModal(confirmed = false) {
      const modal = document.getElementById('confirm-modal');
      const wasOpen = modal && !modal.classList.contains('hidden');
      if (modal) {
        modal.classList.add('hidden');
        modal.setAttribute('aria-hidden', 'true');
      }
      if (wasOpen) {
        document.body.style.overflow = confirmBodyOverflow;
        if (confirmReturnFocus?.isConnected) confirmReturnFocus.focus();
      }
      if (confirmModalResolve) {
        const resolve = confirmModalResolve;
        confirmModalResolve = null;
        resolve(Boolean(confirmed));
      }
    }

    document.addEventListener('keydown', event => {
      const confirmModal = document.getElementById('confirm-modal');
      if (confirmModal && !confirmModal.classList.contains('hidden')) {
        if (event.key === 'Escape') { event.preventDefault(); closeConfirmModal(false); }
        else if (event.key === 'Tab') {
          const focusable = [...confirmModal.querySelectorAll('button:not([disabled]), [tabindex="0"]')]
            .filter(element => element.getClientRects().length);
          if (!focusable.length) { event.preventDefault(); confirmModal.focus(); return; }
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && (document.activeElement === first || !confirmModal.contains(document.activeElement))) {
            event.preventDefault(); last.focus();
          } else if (!event.shiftKey && (document.activeElement === last || !confirmModal.contains(document.activeElement))) {
            event.preventDefault(); first.focus();
          }
        }
        return;
      }
      if (activeUtilityModalId) {
        if (event.key === 'Escape') { event.preventDefault(); closeUtilityModal(activeUtilityModalId); }
        return;
      }
      const discoveryModal = document.getElementById('discovery-modal');
      if (discoveryModal && !discoveryModal.classList.contains('hidden')) {
        if (event.key === 'Escape') { event.preventDefault(); closeDiscoveryModal(); }
        return;
      }
      const modal = document.getElementById('item-modal');
      if (modal.classList.contains('hidden')) return;
      if (event.key === 'Escape') { event.preventDefault(); closeModal(); }
      else if (event.key === 'Tab') {
        const focusable = [...modal.querySelectorAll('button:not([disabled]), input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]')]
          .filter(element => element.getClientRects().length);
        if (!focusable.length) { event.preventDefault(); modal.focus(); return; }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    });
