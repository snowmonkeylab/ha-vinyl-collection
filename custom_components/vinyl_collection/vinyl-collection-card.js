/**
 * Vinyl Collection Card
 * v2 - Discogs lookup, cover art, spinners
 */

const GENRES = [
  "Blues", "Brass & Military", "Children's", "Classical",
  "Electronic", "Folk, World, & Country", "Funk / Soul",
  "Hip Hop", "Jazz", "Latin", "Non-Music", "Pop",
  "Reggae", "Rock", "Stage & Screen"
];

class VinylCollectionCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._records = [];
    this._searchTimeout = null;
    this._discogsSearchTimeout = null;
    this._duplicateCheckTimeout = null;
    this._duplicateCheckToken = 0;
    this._modalRecord = null;
    this._modalRating = 0;
    this._sortCol = "artist";
    this._sortDir = 1;
    this._deleteId = null;
    this._activeTab = "collection";
    this._selectedPersons = new Set();
    this._page = 1;
    this._pageSize = 25;
    this._loading = false;
    this._saving = false;
    this._discogsResults = [];
    this._discogsSearching = false;
    this._trackView = null;
    this._trackLoading = false;
    this._tracks = [];
    this._hasDiscogsToken = null;
    this._discogsEnabled = null;
    this._selectedCoverUrl = null;
    this._spotifyResults = [];
    this._spotifySearching = false;
    this._spotifyError = null;
    this._spotifySearchTimeout = null;
    this._spotifyEnabled = null;
    this._playPickerRecord = null;
    this._tracklistToken = 0;
  }

  setConfig(config) { this._config = config || {}; }

  set hass(hass) {
    this._hass = hass;
    if (!this._rendered) {
      this._render();
      this._rendered = true;
      this._init();
    }
  }

  getCardSize() { return 8; }

  async _init() {
    await this._checkDiscogsToken();
    await this._search("");
    this._renderUserFilter();
  }

  _getPersons() {
    if (!this._hass) return [];
    return Object.entries(this._hass.states)
      .filter(([id]) => id.startsWith("person."))
      .map(([id, state]) => ({
        id,
        name: state.attributes.friendly_name || id.replace("person.", ""),
        picture: state.attributes.entity_picture || null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  _personChipHTML(person, selected, size) {
    size = size || 36;
    const initials = person.name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);
    const inner = person.picture
      ? "<img src=\"" + this._esc(person.picture) + "\" style=\"width:100%;height:100%;object-fit:cover;\"/>"
      : this._esc(initials);
    return "<div class=\"person-chip" + (selected ? " selected" : "") + "\" data-person-id=\"" + this._esc(person.id) + "\" title=\"" + this._esc(person.name) + "\" style=\"width:" + size + "px;height:" + size + "px;\">" + inner + "</div>";
  }

  async _checkDiscogsToken() {
    try {
      const r = await this._call("get_config", {});
      this._hasDiscogsToken = r.response.has_discogs_token === true;
      this._discogsEnabled = r.response.discogs_enabled === true;
      this._spotifyEnabled = r.response.spotify_enabled === true;
    } catch (e) {
      this._hasDiscogsToken = false;
      this._discogsEnabled = false;
      this._spotifyEnabled = true;
    }
  }

  _hasSpotifyIntegration() {
    return !!(this._hass && this._hass.config && (this._hass.config.components || []).includes("spotify"));
  }

  _getSpotifyPlayers() {
    if (!this._hass) return [];
    return Object.entries(this._hass.states)
      .filter(([id]) => id.startsWith("media_player.") && id.toLowerCase().includes("spotify"))
      .map(([id, state]) => ({ entity_id: id, name: state.attributes.friendly_name || id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async _call(service, data) {
    return this._hass.callService("vinyl_collection", service, data, undefined, true, true);
  }

  async _search(query) {
    this._setLoading(true);
    try {
      const r = await this._call("search", { query });
      this._records = r.response.results || [];
    } catch (e) {
      this._records = [];
    }
    this._setLoading(false);
    this._renderTable();
  }

  _setLoading(on) {
    this._loading = on;
    const el = this.shadowRoot.querySelector("#table-spinner");
    if (el) el.style.display = on ? "flex" : "none";
  }

  _setSaving(on) {
    this._saving = on;
    const btn = this.shadowRoot.querySelector("#dialog-save");
    const spinner = this.shadowRoot.querySelector("#save-spinner");
    if (btn) { btn.disabled = on; btn.style.opacity = on ? "0.6" : "1"; }
    const moveBtn = this.shadowRoot.querySelector("#dialog-to-collection");
    if (moveBtn) { moveBtn.disabled = on; moveBtn.style.opacity = on ? "0.6" : "1"; }
    if (spinner) spinner.style.display = on ? "inline-block" : "none";
  }

  _onSearchInput(v) {
    clearTimeout(this._searchTimeout);
    this._page = 1;
    this._searchTimeout = setTimeout(() => this._search(v), 220);
  }

  _resetPage() {
    this._page = 1;
  }

  async _saveRecord(data) {
    this._setSaving(true);
    try {
      if (data.record_id) {
        await this._call("update_record", data);
      } else {
        await this._call("add_record", data);
      }
      this._closeDialog();
      const q = this.shadowRoot.querySelector("#search-input").value;
      await this._search(q);
    } catch (e) {
      const el = this.shadowRoot.querySelector("#dialog-error");
      if (el) { el.textContent = "Save failed: " + e.message; el.style.display = "block"; }
    }
    this._setSaving(false);
  }

  async _quickUpdate(data) {
    try {
      await this._call("update_record", data);
      const q = this.shadowRoot.querySelector("#search-input").value;
      await this._search(q);
    } catch (e) {
      console.error("Update failed", e);
      alert("Update failed: " + e.message);
    }
  }

  _wishlistAction(rec, action) {
    if (action === "next-buy") this._quickUpdate({ record_id: rec.record_id, is_next_buy: !rec.is_next_buy });
    else if (action === "to-collection") this._quickUpdate({ record_id: rec.record_id, is_wishlist: false, is_next_buy: false });
  }

  async _deleteRecord(id) {
    const btn = this.shadowRoot.querySelector("#delete-confirm");
    if (btn) { btn.disabled = true; btn.style.opacity = "0.6"; }
    try {
      await this._call("remove_record", { record_id: id });
      this._closeDeleteDialog();
      this._closeDialog();
      const q = this.shadowRoot.querySelector("#search-input").value;
      await this._search(q);
    } catch (e) {
      this._closeDeleteDialog();
    }
    if (btn) { btn.disabled = false; btn.style.opacity = "1"; }
  }

  _openDeleteDialog(id) {
    this._deleteId = id;
    const rec = this._records.find(r => r.record_id === id);
    const label = rec ? rec.artist + " - " + rec.album : "this record";
    this.shadowRoot.querySelector("#delete-msg").textContent = "Remove \"" + label + "\" from your collection?";
    this.shadowRoot.querySelector("#delete-overlay").classList.add("open");
  }

  _closeDeleteDialog() {
    this._deleteId = null;
    this.shadowRoot.querySelector("#delete-overlay").classList.remove("open");
  }

  _openDialog(record) {
    this._modalRecord = record || {};
    this._modalRating = record ? (record.rating || 0) : 0;
    this._discogsResults = [];
    this._discogsSearching = false;
    this._selectedCoverUrl = record ? (record.cover_url || null) : null;
    this._renderDialog();
    this.shadowRoot.querySelector("#dialog-overlay").classList.add("open");
    this.shadowRoot.querySelector(".dialog-body").scrollTop = 0;
  }

  _closeDialog() {
    this.shadowRoot.querySelector("#dialog-overlay").classList.remove("open");
    this.shadowRoot.querySelector("#artist-suggestions").style.display = "none";
    clearTimeout(this._discogsSearchTimeout);
    this._trackView = null;
    this._tracks = [];
  }

  _setSort(col) {
    if (this._sortCol === col) { this._sortDir *= -1; }
    else { this._sortCol = col; this._sortDir = 1; }
    this._renderTable();
  }

  _sortedRecords() {
    const col = this._sortCol;
    return [...this._records].sort((a, b) => {
      let av = a[col] != null ? a[col] : "";
      let bv = b[col] != null ? b[col] : "";
      if (typeof av === "number" || typeof bv === "number") {
        av = Number(av) || 0; bv = Number(bv) || 0;
      } else {
        av = String(av).toLowerCase(); bv = String(bv).toLowerCase();
      }
      return av < bv ? -this._sortDir : av > bv ? this._sortDir : 0;
    });
  }

  _starsHTML(n) {
    let html = "<span class=\"stars\">";
    for (let i = 1; i <= 5; i++) {
      html += "<span class=\"star" + (i <= n ? " on" : "") + "\">&#9733;</span>";
    }
    return html + "</span>";
  }

  _coverHTML(url, size) {
    size = size || 40;
    if (url) {
      return "<span class=\"cover-wrap\" style=\"width:" + size + "px;height:" + size + "px;\">" +
        "<span class=\"cover-skeleton\"></span>" +
        "<img src=\"" + this._esc(url) + "\" width=\"" + size + "\" height=\"" + size + "\" style=\"border-radius:4px;object-fit:cover;display:block;position:relative;opacity:0;transition:opacity .15s ease;\" " +
        "onload=\"this.style.opacity='1';this.previousElementSibling.style.display='none';\" " +
        "onerror=\"this.style.display='none';this.previousElementSibling.style.display='none';this.nextElementSibling.style.display='block';\"/>" +
        "<ha-icon icon=\"mdi:album\" style=\"display:none;width:" + size + "px;height:" + size + "px;color:var(--secondary-text-color);\"></ha-icon>" +
        "</span>";
    }
    return "<ha-icon icon=\"mdi:album\" style=\"width:" + size + "px;height:" + size + "px;color:var(--secondary-text-color);\"></ha-icon>";
  }

  _genreOptions(selected) {
    return GENRES.map(g =>
      "<option value=\"" + g + "\"" + (g === selected ? " selected" : "") + ">" + g + "</option>"
    ).join("") + "<option value=\"__custom__\">Other (custom)...</option>";
  }

  _uniqueArtists() {
    const seen = new Set();
    this._records.forEach(r => { if (r.artist) seen.add(r.artist); });
    return Array.from(seen).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  }

  _updateArtistSuggestions(value) {
    const root = this.shadowRoot;
    const suggestions = root.querySelector("#artist-suggestions");
    if (!value.trim()) { suggestions.style.display = "none"; return; }
    const matches = this._uniqueArtists().filter(a =>
      a.toLowerCase().includes(value.toLowerCase()) && a.toLowerCase() !== value.toLowerCase()
    );
    if (matches.length === 0) { suggestions.style.display = "none"; return; }
    suggestions.innerHTML = matches.slice(0, 6).map(a =>
      "<div class=\"suggestion\" data-value=\"" + this._esc(a) + "\">" + this._esc(a) + "</div>"
    ).join("");
    suggestions.style.display = "block";
    suggestions.querySelectorAll(".suggestion").forEach(el => {
      el.addEventListener("mousedown", e => {
        e.preventDefault();
        root.querySelector("#f-artist").value = el.dataset.value;
        suggestions.style.display = "none";
      });
    });
  }

  async _doDiscogsSearch() {
    const root = this.shadowRoot;
    const query = root.querySelector("#discogs-search-input").value.trim();
    if (!query) return;

    this._discogsSearching = true;
    this._renderDiscogsResults();

    try {
      const r = await this._call("lookup_discogs", { query });
      this._discogsResults = r.response.results || [];
    } catch (e) {
      this._discogsResults = [];
    }

    this._discogsSearching = false;
    this._renderDiscogsResults();
  }

  _renderDiscogsResults() {
    const root = this.shadowRoot;
    const container = root.querySelector("#discogs-results");
    if (!container) return;

    if (this._discogsSearching) {
      container.innerHTML =
        "<div style=\"display:flex;align-items:center;gap:8px;padding:12px;color:var(--secondary-text-color);font-size:13px;\">" +
        "<div class=\"spinner\" style=\"width:16px;height:16px;border-width:2px;\"></div>Searching Discogs..." +
        "</div>";
      container.style.display = "block";
      return;
    }

    if (this._discogsResults.length === 0) {
      container.style.display = "none";
      return;
    }

    // Track view — swap results for tracklist
    if (this._trackView !== null) {
      const r = this._trackView;
      container.style.display = "block";
      if (this._trackLoading) {
        container.innerHTML = "<div style=\"display:flex;align-items:center;gap:8px;padding:12px;color:var(--secondary-text-color);font-size:13px;\"><div class=\"spinner\" style=\"width:16px;height:16px;border-width:2px;\"></div>Loading tracks...</div>";
        return;
      }
      container.innerHTML =
        "<div class=\"track-view\">" +
        "<div class=\"track-view-header\">" +
        "<button class=\"track-back-btn\" id=\"track-back\"><ha-icon icon=\"mdi:arrow-left\"></ha-icon>Back to results</button>" +
        "<div class=\"track-header-info\">" +
        this._coverHTML(r.cover_url, 44) +
        "<div class=\"track-header-text\">" +
        "<div class=\"track-header-artist\">" + this._esc(r.artist) + "</div>" +
        "<div class=\"track-header-album\">" + this._esc(r.album) + "</div>" +
        "</div></div>" +
        "</div>" +
        "<div class=\"track-list\">" +
        (this._tracks.length === 0
          ? "<div style=\"padding:12px;color:var(--secondary-text-color);font-size:13px;\">No tracks found.</div>"
          : this._tracks.map(t =>
              "<div class=\"track-row\">" +
              "<span class=\"track-position\">" + this._esc(t.position) + "</span>" +
              "<span class=\"track-title\">" + this._esc(t.title) + "</span>" +
              (t.duration ? "<span class=\"track-duration\">" + this._esc(t.duration) + "</span>" : "") +
              "</div>"
            ).join("")
        ) +
        "</div></div>";
      container.querySelector("#track-back").addEventListener("click", () => {
        this._trackView = null;
        this._tracks = [];
        this._renderDiscogsResults();
      });
      return;
    }

    container.innerHTML = this._discogsResults.map((r, i) =>
      "<div class=\"discogs-result\" data-index=\"" + i + "\">" +
      "<div class=\"discogs-thumb\">" + this._coverHTML(r.cover_url, 48) + "</div>" +
      "<div class=\"discogs-info\">" +
      "<div class=\"discogs-title\">" + this._esc(r.artist) + " - " + this._esc(r.album) + "</div>" +
      "<div class=\"discogs-meta\">" +
      (r.year ? r.year + " " : "") +
      (r.format ? "&bull; " + this._esc(r.format) + " " : "") +
      (r.label ? "&bull; " + this._esc(r.label) + " " : "") +
      (r.country ? "&bull; " + this._esc(r.country) : "") +
      "</div>" +
      "</div>" +
      "<button class=\"tracks-btn\" data-index=\"" + i + "\">Tracks</button>" +
      "</div>"
    ).join("");

    container.style.display = "block";

    container.querySelectorAll(".discogs-result").forEach(el => {
      el.addEventListener("click", e => {
        if (e.target.closest(".tracks-btn")) return;
        const result = this._discogsResults[parseInt(el.dataset.index)];
        this._applyDiscogsResult(result);
      });
    });

    container.querySelectorAll(".tracks-btn").forEach(btn => {
      btn.addEventListener("click", async e => {
        e.stopPropagation();
        const result = this._discogsResults[parseInt(btn.dataset.index)];
        this._trackView = result;
        this._trackLoading = true;
        this._tracks = [];
        this._renderDiscogsResults();
        try {
          const resp = await this._call("get_discogs_tracks", {
            discogs_id: result.discogs_id,
            resource_type: result.resource_type || "release",
          });
          this._tracks = resp.response.tracks || [];
        } catch (_) {
          this._tracks = [];
        }
        this._trackLoading = false;
        this._renderDiscogsResults();
      });
    });
  }

  _applyDiscogsResult(result) {
    const root = this.shadowRoot;

    root.querySelector("#f-artist").value = result.artist || "";
    root.querySelector("#f-album").value = result.album || "";
    root.querySelector("#f-year").value = result.year || "";

    const genreSelect = root.querySelector("#f-genre-select");
    const genreCustom = root.querySelector("#f-genre-custom");
    const genre = result.genre || "";
    const isCustomGenre = genre !== "" && !GENRES.includes(genre);
    genreSelect.innerHTML = "<option value=\"\">--</option>" + this._genreOptions(isCustomGenre ? "" : genre);
    if (isCustomGenre) {
      genreSelect.value = "__custom__";
      genreCustom.value = genre;
      genreCustom.style.display = "block";
    } else {
      genreSelect.value = genre;
      genreCustom.style.display = "none";
    }

    root.querySelector("#f-label").value = result.label || "";
    root.querySelector("#f-catalog-number").value = result.catalog_number || "";
    root.querySelector("#f-discogs-id").value = result.discogs_id || "";
    root.querySelector("#f-discogs-resource-type").value = result.resource_type || "";
    root.querySelector("#f-cover-url").value = result.cover_url || "";
    root.querySelector("#f-spotify-uri").value = result.spotify_uri || "";
    this._showSpotifyLinked(root);

    this._selectedCoverUrl = result.cover_url || null;
    this._renderCoverPreview();

    root.querySelector("#discogs-results").style.display = "none";
    root.querySelector("#discogs-search-input").value = "";
    this._discogsResults = [];

    this._checkDuplicateNotice();
  }

  async _checkDuplicateNotice() {
    const root = this.shadowRoot;
    const notice = root.querySelector("#duplicate-notice");
    if (!notice) return;

    // Add-flow only - editing an existing record shouldn't flag itself.
    if (this._modalRecord && this._modalRecord.record_id) {
      notice.style.display = "none";
      return;
    }

    const artist = root.querySelector("#f-artist").value.trim();
    const album = root.querySelector("#f-album").value.trim();
    if (!artist || !album) {
      notice.style.display = "none";
      return;
    }

    const token = ++this._duplicateCheckToken;
    try {
      const r = await this._call("search", { query: artist + " - " + album });
      if (token !== this._duplicateCheckToken) return; // superseded by a newer check
      const match = r.response.exact_match;
      const moveBtn = root.querySelector("#duplicate-move-btn");
      if (match) {
        root.querySelector("#duplicate-notice-text").textContent = match.is_wishlist
          ? "This is in your Wish List."
          : "You already have this in your Collection.";
        moveBtn.style.display = match.is_wishlist ? "inline" : "none";
        moveBtn.dataset.recordId = match.record_id;
        notice.style.display = "flex";
      } else {
        moveBtn.style.display = "none";
        notice.style.display = "none";
      }
    } catch (_) {
      if (token === this._duplicateCheckToken) notice.style.display = "none";
    }
  }

  _renderCoverPreview() {
    const root = this.shadowRoot;
    const preview = root.querySelector("#cover-preview");
    if (!preview) return;
    preview.innerHTML = this._coverHTML(this._selectedCoverUrl, 80);
    preview.style.display = this._selectedCoverUrl ? "block" : "none";
  }

  _render() {
    const root = this.shadowRoot;
    root.innerHTML =
      "<style>" +
      "* { box-sizing: border-box; margin: 0; padding: 0; }" +
      ":host { display: block; font-family: var(--paper-font-body1_-_font-family, sans-serif); }" +
      "ha-card { padding: 16px 20px; }" +
      ".tab-bar { display: flex; gap: 0; margin-bottom: 12px; border-bottom: 2px solid var(--divider-color, #ccc); }" +
      ".tab { padding: 8px 16px; font-size: 13px; font-weight: 500; cursor: pointer; color: var(--secondary-text-color); border-bottom: 2px solid transparent; margin-bottom: -2px; background: none; border-top: none; border-left: none; border-right: none; font-family: inherit; }" +
      ".tab.active { color: var(--primary-color); border-bottom-color: var(--primary-color); }" +
      ".tab:hover { color: var(--primary-text-color); }" +
      ".switch-group { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; flex: 0 0 auto; min-height: 32px; }" +
      ".switch-toggle { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0; border: none; background: none; color: var(--primary-text-color); font-size: 13px; font-family: inherit; cursor: pointer; white-space: nowrap; }" +
      ".switch-toggle ha-icon { --mdc-icon-size: 18px; width: 18px; height: 18px; color: var(--secondary-text-color); }" +
      ".switch-toggle.active ha-icon { color: var(--primary-color); }" +
      ".switch-track { position: relative; flex-shrink: 0; width: 34px; height: 14px; margin-left: 4px; border-radius: 7px; background: var(--switch-unchecked-track-color, var(--disabled-text-color, #9e9e9e)); opacity: 0.6; transition: background 0.15s, opacity 0.15s; }" +
      ".switch-thumb { position: absolute; top: -3px; left: -2px; width: 20px; height: 20px; border-radius: 50%; background: var(--switch-unchecked-button-color, var(--secondary-text-color, #9e9e9e)); box-shadow: 0 1px 3px rgba(0,0,0,0.4); transition: left 0.15s, background 0.15s; }" +
      ".switch-toggle.active .switch-track { background: var(--switch-checked-track-color, var(--primary-color)); opacity: 0.5; }" +
      ".switch-toggle.active .switch-thumb { left: 16px; background: var(--switch-checked-button-color, var(--primary-color)); }" +
      ".switch-toggle:disabled { cursor: not-allowed; opacity: 0.45; }" +
      ".switch-toggle:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; border-radius: 4px; }" +
      ".status-pill { display: none; align-items: center; gap: 4px; flex-shrink: 0; height: 22px; padding: 0 8px 0 6px; border-radius: 11px; color: var(--primary-color); background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.15); font-size: 12px; font-weight: 500; line-height: 1; white-space: nowrap; cursor: default; user-select: none; }" +
      ".status-pill ha-icon { --mdc-icon-size: 14px; width: 14px; height: 14px; display: inline-flex; }" +
      ".section-divider { border: none; border-top: 1px solid var(--divider-color, #ccc); margin: 4px 0; }" +
      ".user-filter { display: none; gap: 6px; align-items: center; flex-shrink: 0; }" +
      ".person-chip { border-radius: 50%; border: 2px solid transparent; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 600; background: var(--secondary-background-color); color: var(--secondary-text-color); user-select: none; overflow: hidden; flex-shrink: 0; transition: filter 0.2s, border-color 0.2s; filter: grayscale(1) opacity(0.45); }" +
      ".person-chip.selected { border-color: var(--primary-color); filter: none; }" +
      ".owner-chips { display: flex; flex-wrap: wrap; gap: 6px; }" +
      ".toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; }" +
      ".search-input { flex: 1; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--divider-color, #ccc); background: var(--input-fill-color, var(--secondary-background-color, #f5f5f5)); color: var(--primary-text-color); font-size: 14px; font-family: inherit; outline: none; }" +
      ".search-input:focus { border-color: var(--primary-color); }" +
      ".add-btn { padding: 0 16px; height: 36px; border-radius: 18px; border: none; background: var(--primary-color); color: var(--text-primary-color, #fff); font-size: 14px; font-weight: 500; cursor: pointer; white-space: nowrap; font-family: inherit; }" +
      ".add-btn:hover { opacity: 0.85; }" +
      ".count { font-size: 12px; color: var(--secondary-text-color); margin-bottom: 8px; }" +
      ".table-wrap { overflow-x: auto; position: relative; min-height: 60px; }" +
      ".mobile-list { display: none; flex-direction: column; }" +
      ".mobile-card { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--divider-color); cursor: pointer; position: relative; }" +
      ".mobile-card:last-child { border-bottom: none; }" +
      ".mobile-card:active { background: var(--secondary-background-color); }" +
      ".mobile-card-info { flex: 1; min-width: 0; }" +
      ".mobile-card-title { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
      ".mobile-card-subtitle { font-size: 12px; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
      ".mobile-card-meta { font-size: 11px; color: var(--secondary-text-color); margin-top: 2px; }" +
      ".overflow-wrap { flex-shrink: 0; display: flex; align-items: center; }" +
      ".overflow-btn { background: none; border: none; cursor: pointer; padding: 4px 6px; border-radius: 6px; color: var(--primary-text-color); opacity: 0.7; display: flex; align-items: center; }" +
      ".overflow-btn:hover { opacity: 1; background: var(--secondary-background-color); }" +
      ".overflow-menu-fixed { position: fixed; background: var(--card-background-color, #fff); color: var(--primary-text-color); border: 1px solid var(--divider-color, #ccc); border-radius: 8px; box-shadow: 0 4px 20px rgba(0,0,0,0.25); z-index: 99999; min-width: 200px; overflow: hidden; display: none; }" +
      ".overflow-menu-fixed.open { display: block; }" +
      ".overflow-item { padding: 10px 16px; font-size: 14px; cursor: pointer; display: flex; align-items: center; gap: 10px; color: var(--primary-text-color); }" +
      ".overflow-item:hover { background: var(--secondary-background-color); }" +
      ".overflow-item.danger { color: var(--error-color, #db4437); }" +
      "table { width: 100%; border-collapse: collapse; font-size: 13px; }" +
      "thead th { text-align: left; padding: 6px 8px; font-size: 12px; color: var(--secondary-text-color); border-bottom: 1px solid var(--divider-color); cursor: pointer; user-select: none; white-space: nowrap; }" +
      "thead th:hover { color: var(--primary-text-color); }" +
      "thead th .arrow { margin-left: 3px; opacity: 0.5; font-size: 10px; }" +
      "thead th.active { color: var(--primary-color); }" +
      "thead th.active .arrow { opacity: 1; }" +
      "tbody tr { border-bottom: 1px solid var(--divider-color); cursor: pointer; }" +
      "tbody tr:hover { background: var(--secondary-background-color); }" +
      "td { padding: 6px 8px; vertical-align: middle; }" +
      "td.cover-cell { width: 48px; padding: 4px 8px; }" +
      ".cover-wrap { position: relative; display: inline-block; vertical-align: middle; border-radius: 4px; overflow: hidden; }" +
      ".cover-skeleton { position: absolute; inset: 0; background-color: var(--divider-color, #e0e0e0); background-image: linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent); background-size: 200% 100%; animation: cover-shimmer 1.4s ease-in-out infinite; }" +
      "@keyframes cover-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }" +
      "td.actions { white-space: nowrap; text-align: right; }" +
      ".icon-btn { background: none; border: none; cursor: pointer; padding: 4px; border-radius: 4px; opacity: 0.6; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; color: var(--secondary-text-color); }" +
      ".icon-btn:hover { opacity: 1; background: var(--secondary-background-color); color: var(--primary-text-color); }" +
      ".stars { font-size: 14px; letter-spacing: 1px; color: var(--disabled-text-color, #ccc); }" +
      ".stars .star.on { color: var(--primary-text-color); }" +
      ".empty { text-align: center; padding: 32px; color: var(--secondary-text-color); font-size: 13px; }" +
      "@keyframes spin { to { transform: rotate(360deg); } }" +
      ".spinner { width: 24px; height: 24px; border: 3px solid var(--divider-color, #ccc); border-top-color: var(--primary-color); border-radius: 50%; animation: spin 0.7s linear infinite; }" +
      ".spinner-wrap { display: none; position: absolute; inset: 0; align-items: center; justify-content: center; background: var(--card-background-color, rgba(255,255,255,0.7)); z-index: 2; min-height: 60px; }" +
      ".spinner-inline { width: 14px; height: 14px; border: 2px solid rgba(255,255,255,0.4); border-top-color: #fff; border-radius: 50%; animation: spin 0.7s linear infinite; display: none; margin-left: 8px; vertical-align: middle; }" +
      ".overlay { display: none; position: fixed; inset: 0; padding: 8px; background: rgba(0,0,0,0.5); z-index: 9999; align-items: center; justify-content: center; }" +
      ".overlay.open { display: flex; }" +
      ".dialog { background: var(--card-background-color, #fff); color: var(--primary-text-color); border-radius: 12px; width: 100%; max-width: 520px; max-height: calc(100vh - 16px); max-height: calc(100dvh - 16px); overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 8px 32px rgba(0,0,0,0.3); }" +
      ".dialog h3 { font-size: 18px; font-weight: 500; }" +
      ".dialog > .dialog-header { flex-shrink: 0; padding: 12px 12px 6px 16px; }" +
      ".dialog-title { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }" +
      ".dialog-title h3 { white-space: nowrap; }" +
      ".dialog-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 16px 8px; display: flex; flex-direction: column; gap: 12px; }" +
      ".dialog > .dialog-actions { flex-shrink: 0; margin-top: 0; padding: 8px 16px 12px; border-top: 1px solid var(--divider-color, #ccc); }" +
      ".dialog > .dialog-actions .btn { padding: 0 14px; }" +
      ".dialog > .dialog-actions #dialog-delete { margin-right: auto; }" +
      ".dialog-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }" +
      ".dialog-header h3 { margin: 0; }" +
      ".dialog-header .icon-btn { margin: -4px; }" +
      ".discogs-search-row { margin-bottom: 0; }" +
      ".discogs-search-row input { width: 100%; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--divider-color, #ccc); background: var(--input-fill-color, var(--secondary-background-color, #f5f5f5)); color: var(--primary-text-color); font-size: 14px; font-family: inherit; outline: none; }" +
      ".discogs-search-row input:focus { border-color: var(--primary-color); }" +
      ".discogs-search-row input:disabled { opacity: 0.45; cursor: not-allowed; }" +
      ".discogs-hint { margin-top: 6px; font-size: 12px; color: var(--secondary-text-color); line-height: 1.4; display: none; }" +
      ".discogs-disabled-notice { display: none; font-size: 13px; color: var(--secondary-text-color); background: var(--secondary-background-color, #f5f5f5); border-radius: 8px; padding: 10px 14px; line-height: 1.5; }" +
      ".duplicate-notice { display: none; align-items: center; gap: 8px; font-size: 13px; color: var(--secondary-text-color); background: var(--secondary-background-color, #f5f5f5); border-radius: 8px; padding: 10px 14px; line-height: 1.5; }" +
      ".duplicate-notice ha-icon { flex-shrink: 0; --mdc-icon-size: 18px; color: var(--warning-color, #ff9800); }" +
      ".duplicate-notice-action { display: none; background: none; border: none; padding: 0; margin-left: auto; color: var(--primary-color); font-size: 13px; font-weight: 500; font-family: inherit; cursor: pointer; text-decoration: underline; flex-shrink: 0; }" +
      ".discogs-results { display: none; border: 1px solid var(--divider-color, #ccc); border-radius: 8px; overflow: hidden; max-height: 240px; overflow-y: auto; }" +
      ".discogs-result { display: flex; gap: 12px; padding: 10px 12px; cursor: pointer; border-bottom: 1px solid var(--divider-color, #eee); align-items: center; }" +
      ".discogs-result:last-child { border-bottom: none; }" +
      ".discogs-result:hover { background: var(--secondary-background-color); }" +
      ".discogs-thumb { flex-shrink: 0; }" +
      ".discogs-info { flex: 1; min-width: 0; }" +
      ".discogs-title { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
      ".discogs-meta { font-size: 11px; color: var(--secondary-text-color); margin-top: 2px; }" +
      ".discogs-divider { border: none; border-top: 1px solid var(--divider-color, #ccc); margin: 4px 0 0 0; }" +
      ".track-view { display: flex; flex-direction: column; gap: 8px; }" +
      ".track-view-header { display: flex; flex-direction: column; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--divider-color, #ccc); }" +
      ".track-back-btn { display: inline-flex; align-items: center; gap: 6px; background: none; border: none; cursor: pointer; color: var(--primary-color); font-size: 13px; font-family: inherit; padding: 4px 0; width: fit-content; }" +
      ".track-back-btn ha-icon { --mdc-icon-size: 18px; width: 18px; height: 18px; }" +
      ".track-back-btn:hover { opacity: 0.7; }" +
      ".track-header-info { display: flex; align-items: center; gap: 10px; }" +
      ".track-header-text { flex: 1; min-width: 0; }" +
      ".track-header-artist { font-size: 11px; color: var(--secondary-text-color); }" +
      ".track-header-album { font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
      ".track-list { max-height: 200px; overflow-y: auto; }" +
      ".track-row { display: flex; align-items: center; gap: 10px; padding: 7px 4px; border-bottom: 1px solid var(--divider-color, #eee); font-size: 13px; }" +
      ".track-row:last-child { border-bottom: none; }" +
      ".track-row:hover { background: var(--secondary-background-color); }" +
      ".track-position { color: var(--secondary-text-color); font-size: 11px; min-width: 32px; text-align: right; }" +
      ".track-title { flex: 1; }" +
      ".track-duration { color: var(--secondary-text-color); font-size: 12px; }" +
      ".tracks-btn { font-size: 11px; padding: 2px 8px; border-radius: 10px; border: 1px solid var(--divider-color, #ccc); background: none; color: var(--secondary-text-color); cursor: pointer; font-family: inherit; white-space: nowrap; flex-shrink: 0; }" +
      ".link-note { padding: 12px 0 8px; color: var(--secondary-text-color); font-size: 13px; line-height: 1.5; }" +
      ".link-search-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }" +
      ".link-search-row input { flex: 1; min-width: 0; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--divider-color, #ccc); background: var(--input-fill-color, var(--secondary-background-color, #f5f5f5)); color: var(--primary-text-color); font-size: 14px; font-family: inherit; outline: none; }" +
      ".link-search-row input:focus { border-color: var(--primary-color); }" +
      ".link-search-btn { font-size: 12px; padding: 4px 12px; border-radius: 14px; border: 1px solid var(--primary-color); background: none; color: var(--primary-color); cursor: pointer; font-family: inherit; white-space: nowrap; flex-shrink: 0; }" +
      ".link-search-btn:hover { opacity: 0.8; }" +
      ".link-results { border: 1px solid var(--divider-color, #ccc); border-radius: 8px; overflow-y: auto; max-height: 300px; }" +
      ".link-status { display: flex; align-items: center; gap: 8px; padding: 12px; color: var(--secondary-text-color); font-size: 13px; }" +
      ".tracks-btn:hover { color: var(--primary-text-color); border-color: var(--primary-text-color); }" +
      ".cover-preview { display: none; flex-shrink: 0; --cover-size: 56px; }" +
      ".cover-preview .cover-wrap, .cover-preview img, .cover-preview ha-icon { width: var(--cover-size) !important; height: var(--cover-size) !important; }" +
      ".cover-and-fields { display: flex; gap: 12px; align-items: flex-start; }" +
      ".cover-and-fields .fields { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }" +
      ".cover-and-fields .fields > div { min-width: 0; }" +
      ".field-row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px 12px; }" +
      ".field-row > div { min-width: 0; }" +
      ".field-year { flex: 1 1 80px; }" +
      ".field-genre { flex: 2 1 120px; }" +
      ".inline-field { display: flex; align-items: center; gap: 10px; min-width: 0; }" +
      ".inline-field > label { flex: 0 0 auto; min-width: 48px; margin-bottom: 0; }" +
      ".owner-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }" +
      ".field-owner { flex: 0 1 auto; }" +
      ".owner-divider { flex: 0 0 1px; align-self: stretch; min-height: 24px; background: var(--divider-color, #ccc); }" +
      // Narrow phones: Owner on one line and the switches on the next, always,
      // whatever the switches are set to.
      "@media (max-width: 479px) { .owner-row .owner-divider { display: none !important; } .owner-row .field-owner { flex-basis: 100%; } }" +
      ".label-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }" +
      "label { display: block; font-size: 12px; color: var(--secondary-text-color); margin-bottom: 2px; }" +
      ".dialog-body input[type=text], .dialog-body input[type=number], .dialog-body select { height: 34px; padding: 4px 8px; }" +
      "input[type=text], input[type=number], select { width: 100%; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--divider-color, #ccc); background: var(--input-fill-color, var(--secondary-background-color, #f5f5f5)); color: var(--primary-text-color); font-size: 14px; font-family: inherit; outline: none; }" +
      "input[type=text]:focus, input[type=number]:focus, select:focus { border-color: var(--primary-color); }" +
      ".row2 { display: flex; gap: 12px; }" +
      ".row2 > div { flex: 1; }" +
      ".artist-wrap { position: relative; }" +
      ".suggestions { position: absolute; top: 100%; left: 0; right: 0; background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #ccc); border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); z-index: 10; display: none; max-height: 200px; overflow-y: auto; }" +
      ".suggestion { padding: 8px 12px; cursor: pointer; font-size: 14px; color: var(--primary-text-color); }" +
      ".suggestion:hover { background: var(--secondary-background-color); }" +
      ".star-pick { display: flex; gap: 4px; height: 32px; align-items: center; }" +
      ".star-pick .star { font-size: 24px; cursor: pointer; color: var(--disabled-text-color, #ccc); line-height: 1; }" +
      ".star-pick .star.on { color: var(--primary-text-color); }" +
      ".dialog-error { display: none; font-size: 13px; color: var(--error-color, #db4437); }" +
      ".view-tracklist-btn { display: none; align-items: center; gap: 4px; margin-bottom: 2px; padding: 0; background: none; border: none; cursor: pointer; font-family: inherit; font-size: 12px; line-height: 16px; color: var(--primary-color); white-space: nowrap; }" +
      ".view-tracklist-btn ha-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; --mdc-icon-size: 16px; }" +
      ".view-tracklist-btn:hover { opacity: 0.8; }" +
      ".dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 8px; margin-top: 4px; }" +
      ".btn { padding: 0 16px; height: 36px; border-radius: 18px; font-size: 14px; font-weight: 500; cursor: pointer; font-family: inherit; border: none; display: inline-flex; align-items: center; }" +
      ".btn-cancel { background: none; color: var(--primary-color); border: 1px solid var(--divider-color, #ccc); }" +
      ".btn-save { background: var(--primary-color); color: var(--text-primary-color, #fff); }" +
      ".btn-to-collection { display: none; gap: 6px; background: none; color: var(--primary-color); border: 1px solid var(--primary-color); }" +
      ".btn-to-collection ha-icon { --mdc-icon-size: 18px; width: 18px; height: 18px; }" +
      ".btn-delete-outline { color: var(--error-color, #db4437); border-color: var(--error-color, #db4437); }" +
      ".btn-delete-outline:hover { background: var(--error-color, #db4437); color: #fff; opacity: 1; }" +
      ".btn-delete { background: var(--error-color, #db4437); color: #fff; }" +
      ".btn:hover { opacity: 0.85; }" +
      ".btn:disabled { cursor: not-allowed; }" +
      ".delete-dialog { background: var(--card-background-color, #fff); color: var(--primary-text-color); border-radius: 12px; width: 90%; max-width: 360px; padding: 24px; display: flex; flex-direction: column; gap: 16px; box-shadow: 0 8px 32px rgba(0,0,0,0.3); }" +
      ".delete-dialog h3 { font-size: 16px; font-weight: 500; }" +
      ".delete-dialog p { font-size: 14px; color: var(--secondary-text-color); line-height: 1.5; }" +
      ".spotify-section { display: flex; flex-direction: column; gap: 6px; }" +
      ".spotify-row { display: flex; align-items: center; gap: 8px; min-height: 32px; }" +
      ".spotify-row > ha-icon { flex-shrink: 0; display: inline-flex; --mdc-icon-size: 20px; width: 20px; height: 20px; color: #1DB954; }" +
      ".spotify-status { flex: 1; min-width: 0; font-size: 13px; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
      ".spotify-status.linked { color: var(--primary-text-color); }" +
      ".btn-small { height: 30px; padding: 0 12px; font-size: 13px; flex-shrink: 0; }" +
      ".spotify-not-installed { display: none; align-items: center; gap: 8px; font-size: 12px; color: var(--secondary-text-color); }" +
      ".spotify-not-installed span { flex: 1; min-width: 0; }" +
      ".mass-not-installed span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
      ".mass-not-installed { display: none; align-items: center; gap: 8px; font-size: 12px; color: var(--secondary-text-color); }" +
      ".btn-add { background: var(--primary-color); color: var(--text-primary-color, #fff); text-decoration: none; }" +
      ".spotify-disabled-notice { font-size: 12px; color: var(--secondary-text-color); background: var(--secondary-background-color, #f5f5f5); border-radius: 8px; padding: 6px 10px; line-height: 1.4; display: none; }" +
      ".spotify-search-row input { width: 100%; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--divider-color, #ccc); background: var(--input-fill-color, var(--secondary-background-color, #f5f5f5)); color: var(--primary-text-color); font-size: 14px; font-family: inherit; outline: none; }" +
      ".spotify-search-row input:focus { border-color: #1DB954; }" +
      ".spotify-results { display: none; border: 1px solid var(--divider-color, #ccc); border-radius: 8px; overflow: hidden; max-height: 200px; overflow-y: auto; }" +
      ".spotify-result { display: flex; gap: 12px; padding: 10px 12px; cursor: pointer; border-bottom: 1px solid var(--divider-color, #eee); align-items: center; }" +
      ".spotify-result:last-child { border-bottom: none; }" +
      ".spotify-result:hover { background: var(--secondary-background-color); }" +
      ".spotify-info { flex: 1; min-width: 0; }" +
      ".spotify-title { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
      ".spotify-meta { font-size: 11px; color: var(--secondary-text-color); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
      ".play-btn { color: #1DB954; }" +
      ".btn-spotify { background: #1DB954; color: #fff; }" +
      ".btn-spotify:disabled { background: var(--disabled-color, #bdbdbd); cursor: not-allowed; opacity: 0.6; }" +
      ".play-picker-dialog { background: var(--card-background-color, #fff); color: var(--primary-text-color); border-radius: 12px; width: 90%; max-width: 360px; padding: 24px; display: flex; flex-direction: column; gap: 16px; box-shadow: 0 8px 32px rgba(0,0,0,0.3); max-height: 80vh; overflow-y: auto; }" +
      ".play-picker-dialog h3 { font-size: 16px; font-weight: 500; }" +
      ".entity-list { display: flex; flex-direction: column; gap: 2px; }" +
      ".entity-item { display: flex; align-items: center; gap: 12px; padding: 10px 12px; cursor: pointer; border-radius: 8px; transition: background 0.1s; }" +
      ".entity-item:hover { background: var(--secondary-background-color); }" +
      ".entity-item.last-used .entity-name { font-weight: 600; }" +
      ".entity-icon-wrap { width: 36px; height: 36px; border-radius: 50%; background: var(--secondary-background-color); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }" +
      ".entity-name { font-size: 14px; line-height: 1.3; }" +
      ".entity-area { font-size: 11px; color: var(--secondary-text-color); margin-top: 1px; }" +
      // Record modal on wider screens: a wider dialog with the same compact rows.
      "@media (min-width: 600px) { .dialog { max-width: 680px; } .dialog > .dialog-header { padding: 16px 16px 8px 24px; } .dialog-body { padding: 4px 24px 12px; gap: 14px; } .dialog > .dialog-actions { padding: 10px 24px 16px; } }" +
      "@media (min-width: 600px) and (min-height: 600px) { .cover-preview { --cover-size: 88px; } .cover-and-fields { gap: 16px; } }" +
      // Short screens (phones in landscape): Artist and Album side by side.
      "@media (min-width: 560px) and (max-height: 599px) { .cover-preview { --cover-size: 48px; } .cover-and-fields { align-items: flex-end; } .cover-and-fields .fields { flex-direction: row; gap: 12px; } .cover-and-fields .fields > div { flex: 1; } .dialog > .dialog-header { padding-top: 8px; padding-bottom: 4px; } .dialog-body { gap: 8px; } .dialog-body input[type=text], .dialog-body input[type=number], .dialog-body select { height: 30px; } .field-year, .field-genre { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 8px; align-items: center; } .field-year > label, .field-genre > label { margin-bottom: 0; } .field-genre > input { grid-column: 2; } .star-pick { height: 28px; } .owner-chips .person-chip { width: 28px !important; height: 28px !important; } .switch-group, .switch-toggle { min-height: 28px; } .dialog-body .section-divider, .dialog-body .discogs-divider { display: none; } .dialog > .dialog-actions { padding-top: 6px; padding-bottom: 8px; } }" +
      "</style>" +
      "<ha-card>" +
      "<div class=\"tab-bar\">" +
      "<button class=\"tab active\" id=\"tab-collection\" data-tab=\"collection\">Collection</button>" +
      "<button class=\"tab\" id=\"tab-wishlist\" data-tab=\"wishlist\">Wish List</button>" +
      "</div>" +
      "<div class=\"toolbar\">" +
      "<input type=\"text\" class=\"search-input\" id=\"search-input\" placeholder=\"Search artist, album, genre...\" autocomplete=\"off\"/>" +
      "<div class=\"user-filter\" id=\"user-filter\"></div>" +
      "<button class=\"add-btn\" id=\"add-btn\">+ Add Record</button>" +
      "</div>" +
      "<div class=\"count\" id=\"count\"></div>" +
      "<div class=\"table-wrap\">" +
      "<div class=\"spinner-wrap\" id=\"table-spinner\"><div class=\"spinner\"></div></div>" +
      "<table>" +
      "<thead id=\"thead\"><tr>" +
      "<th></th>" +
      "<th data-col=\"artist\">Artist<span class=\"arrow\">-</span></th>" +
      "<th data-col=\"album\">Album<span class=\"arrow\">-</span></th>" +
      "<th data-col=\"year\">Year<span class=\"arrow\">-</span></th>" +
      "<th data-col=\"rating\">Rating<span class=\"arrow\">-</span></th>" +
      "<th data-col=\"genre\">Genre<span class=\"arrow\">-</span></th>" +
      "<th></th>" +
      "</tr></thead>" +
      "<tbody id=\"tbody\"></tbody>" +
      "</table>" +
      "<div class=\"mobile-list\" id=\"mobile-list\"></div>" +
      "<div id=\"scroll-sentinel\" style=\"height:4px;\"></div>" +
      "</div>" +
      "<div class=\"overflow-menu-fixed\" id=\"overflow-menu-fixed\"></div>" +
      "</ha-card>" +
      "<div class=\"overlay\" id=\"dialog-overlay\">" +
      "<div class=\"dialog\">" +
      "<div class=\"dialog-header\"><div class=\"dialog-title\"><h3 id=\"dialog-title\">Add Record</h3>" +
      "<span class=\"status-pill\" id=\"wishlist-pill\"><ha-icon icon=\"mdi:heart\"></ha-icon><span>Wish List</span></span></div>" +
      "<button type=\"button\" class=\"icon-btn\" id=\"dialog-close-x\" title=\"Close\"><ha-icon icon=\"mdi:close\"></ha-icon></button></div>" +
      "<div class=\"dialog-body\">" +
      "<div class=\"discogs-disabled-notice\" id=\"discogs-disabled-notice\">You can enable record search using the Discogs API. To do this, navigate to Settings → Devices &amp; Services → Vinyl Collection → Configure.</div>" +
      "<div id=\"discogs-section\">" +
      "<div class=\"discogs-search-row\">" +
      "<input type=\"text\" id=\"discogs-search-input\" autocomplete=\"off\"/>" +
      "<p class=\"discogs-hint\" id=\"discogs-hint\">To enable Discogs search, add a Discogs token in the integration settings (Settings → Devices &amp; Services → Vinyl Collection → Configure).</p>" +
      "</div>" +
      "<div class=\"discogs-results\" id=\"discogs-results\"></div>" +
      "<hr class=\"discogs-divider\"/>" +
      "</div>" +
      "<div class=\"cover-and-fields\">" +
      "<div class=\"cover-preview\" id=\"cover-preview\"></div>" +
      "<div class=\"fields\">" +
      "<div><label>Artist *</label>" +
      "<div class=\"artist-wrap\">" +
      "<input type=\"text\" id=\"f-artist\" autocomplete=\"off\"/>" +
      "<div class=\"suggestions\" id=\"artist-suggestions\"></div>" +
      "</div></div>" +
      "<div><div class=\"label-row\"><label>Album *</label>" +
      "<button type=\"button\" class=\"view-tracklist-btn\" id=\"view-tracklist-btn\"><ha-icon icon=\"mdi:format-list-numbered\" style=\"width:16px;height:16px;\"></ha-icon>View tracklist</button></div>" +
      "<input type=\"text\" id=\"f-album\" autocomplete=\"off\"/></div>" +
      "</div>" +
      "</div>" +
      "<div class=\"duplicate-notice\" id=\"duplicate-notice\"><ha-icon icon=\"mdi:information-outline\"></ha-icon><span id=\"duplicate-notice-text\"></span><button type=\"button\" class=\"duplicate-notice-action\" id=\"duplicate-move-btn\">Add to Collection</button></div>" +
      "<div class=\"field-row\">" +
      "<div class=\"field-year\"><label>Year</label><input type=\"number\" id=\"f-year\" min=\"1900\" max=\"2100\"/></div>" +
      "<div class=\"field-genre\"><label>Genre</label><select id=\"f-genre-select\"><option value=\"\">--</option>" + this._genreOptions("") + "</select>" +
      "<input type=\"text\" id=\"f-genre-custom\" placeholder=\"Enter genre...\" autocomplete=\"off\" style=\"margin-top:6px;display:none;\"/></div>" +
      "</div>" +
      "<div class=\"inline-field field-rating\"><label>Rating</label>" +
      "<div class=\"star-pick\" id=\"star-pick\">" +
      "<span class=\"star\" data-v=\"1\">&#9733;</span>" +
      "<span class=\"star\" data-v=\"2\">&#9733;</span>" +
      "<span class=\"star\" data-v=\"3\">&#9733;</span>" +
      "<span class=\"star\" data-v=\"4\">&#9733;</span>" +
      "<span class=\"star\" data-v=\"5\">&#9733;</span>" +
      "</div></div>" +
      // Owner, Wish List and Next Buy share one row. Every control keeps its
      // place for as long as the window is open: Next Buy is disabled rather
      // than hidden while Wish List is off, so toggling never shifts anything.
      "<div class=\"owner-row\" id=\"owner-row\">" +
      "<div class=\"inline-field field-owner\" id=\"owner-section\" style=\"display:none;\"><label>Owner</label><div class=\"owner-chips\" id=\"owner-chips\"></div></div>" +
      "<span class=\"owner-divider\" id=\"owner-divider\" style=\"display:none;\"></span>" +
      "<div class=\"switch-group\" id=\"toggle-row\">" +
      "<button type=\"button\" class=\"switch-toggle\" id=\"toggle-wishlist\" role=\"switch\" aria-checked=\"false\" data-icon-on=\"mdi:heart\" data-icon-off=\"mdi:heart-outline\">" +
      "<ha-icon icon=\"mdi:heart-outline\"></ha-icon><span>Wish List</span><span class=\"switch-track\"><span class=\"switch-thumb\"></span></span></button>" +
      "<button type=\"button\" class=\"switch-toggle\" id=\"toggle-next-buy\" role=\"switch\" aria-checked=\"false\" data-icon-on=\"mdi:cart\" data-icon-off=\"mdi:cart-outline\" disabled>" +
      "<ha-icon icon=\"mdi:cart-outline\"></ha-icon><span>Next Buy</span><span class=\"switch-track\"><span class=\"switch-thumb\"></span></span></button>" +
      "</div>" +
      "</div>" +
      "<input type=\"hidden\" id=\"f-label\"/>" +
      "<input type=\"hidden\" id=\"f-catalog-number\"/>" +
      "<input type=\"hidden\" id=\"f-discogs-id\"/>" +
      "<input type=\"hidden\" id=\"f-discogs-resource-type\"/>" +
      "<input type=\"hidden\" id=\"f-cover-url\"/>" +
      "<input type=\"hidden\" id=\"f-spotify-uri\"/>" +
      "<hr class=\"section-divider\"/>" +
      "<div class=\"spotify-not-installed\" id=\"spotify-not-installed\">" +
      "<span>Spotify isn't set up in Home Assistant yet. Add it to link records.</span>" +
      "<a class=\"btn btn-add btn-small\" href=\"/config/integrations/dashboard/add?domain=spotify\" target=\"_top\">Add Spotify</a>" +
      "</div>" +
      "<div class=\"spotify-disabled-notice\" id=\"spotify-disabled-notice\">Spotify is off. Turn it on in Settings → Devices &amp; Services → Vinyl Collection → Configure.</div>" +
      "<div class=\"spotify-section\" id=\"spotify-section\">" +
      "<div class=\"spotify-row\" title=\"Link this record to Spotify to play the album on a media player of your choice.\">" +
      "<ha-icon icon=\"mdi:spotify\"></ha-icon>" +
      "<span class=\"spotify-status\" id=\"spotify-status\">Spotify · Not linked</span>" +
      "<button type=\"button\" class=\"btn btn-spotify btn-small\" id=\"spotify-play-btn\" style=\"display:none;\">Play</button>" +
      "<button type=\"button\" class=\"btn btn-spotify btn-small\" id=\"spotify-search-btn\">Search Spotify</button>" +
      "</div>" +
      "<div class=\"mass-not-installed\" id=\"mass-not-installed\">" +
      "<span title=\"Music Assistant isn't set up yet. Playback on speakers needs it.\">Speaker playback needs Music Assistant</span>" +
      "<a class=\"btn btn-add btn-small\" href=\"/config/integrations/dashboard/add?domain=music_assistant\" target=\"_top\">Add</a>" +
      "</div>" +
      "<div class=\"spotify-results\" id=\"spotify-results\"></div>" +
      "</div>" +
      "<div class=\"dialog-error\" id=\"dialog-error\"></div>" +
      "</div>" +
      "<div class=\"dialog-actions\">" +
      "<button class=\"btn btn-cancel btn-delete-outline\" id=\"dialog-delete\">Delete</button>" +
      "<button type=\"button\" class=\"btn btn-to-collection\" id=\"dialog-to-collection\" aria-label=\"Add this record to your collection\"><ha-icon icon=\"mdi:check-circle-outline\"></ha-icon><span>Add to Collection</span></button>" +
      "<button class=\"btn btn-save\" id=\"dialog-save\">Save<span class=\"spinner-inline\" id=\"save-spinner\"></span></button>" +
      "</div>" +
      "</div>" +
      "</div>" +
      "<div class=\"overlay\" id=\"delete-overlay\">" +
      "<div class=\"delete-dialog\">" +
      "<div class=\"dialog-header\"><h3>Remove Record</h3><button type=\"button\" class=\"icon-btn\" id=\"delete-close-x\" title=\"Close\"><ha-icon icon=\"mdi:close\"></ha-icon></button></div>" +
      "<p id=\"delete-msg\"></p>" +
      "<div class=\"dialog-actions\">" +
      "<button class=\"btn btn-cancel\" id=\"delete-cancel\">Cancel</button>" +
      "<button class=\"btn btn-delete\" id=\"delete-confirm\">Remove</button>" +
      "</div>" +
      "</div>" +
      "</div>" +
      "<div class=\"overlay\" id=\"play-picker-overlay\">" +
      "<div class=\"play-picker-dialog\">" +
      "<div class=\"dialog-header\"><h3>Play on...</h3><button type=\"button\" class=\"icon-btn\" id=\"play-picker-close-x\" title=\"Close\"><ha-icon icon=\"mdi:close\"></ha-icon></button></div>" +
      "<div class=\"entity-list\" id=\"entity-list\"></div>" +
      "<div class=\"dialog-actions\">" +
      "<button class=\"btn btn-cancel\" id=\"play-picker-cancel\">Cancel</button>" +
      "</div>" +
      "</div>" +
      "</div>" +
      "<div class=\"overlay\" id=\"tracklist-overlay\">" +
      "<div class=\"play-picker-dialog\">" +
      "<div class=\"dialog-header\"><h3>Tracklist</h3><button type=\"button\" class=\"icon-btn\" id=\"tracklist-close-x\" title=\"Close\"><ha-icon icon=\"mdi:close\"></ha-icon></button></div>" +
      "<div id=\"tracklist-body\"></div>" +
      "</div>" +
      "</div>";

    root.querySelectorAll(".tab").forEach(tab => {
      tab.addEventListener("click", () => {
        this._activeTab = tab.dataset.tab;
        this._resetPage();
        root.querySelectorAll(".tab").forEach(t => { t.classList.toggle("active", t.dataset.tab === this._activeTab); });
        this._renderTable();
      });
    });

    const sentinel = root.querySelector("#scroll-sentinel");
    const tableWrap = root.querySelector(".table-wrap");
    new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && this._page * this._pageSize < this._filteredCount) {
        this._page++;
        this._renderTable();
      }
    }, { root: tableWrap, threshold: 0.1 }).observe(sentinel);

    new ResizeObserver(entries => {
      const width = entries[0].contentRect.width;
      const table = this.shadowRoot.querySelector("table");
      const mobileList = this.shadowRoot.querySelector("#mobile-list");
      const tableWrap = this.shadowRoot.querySelector(".table-wrap");
      const isCompact = width > 0 && width < 600;
      if (table) table.style.display = isCompact ? "none" : "";
      if (mobileList) mobileList.style.display = isCompact ? "flex" : "none";
      if (tableWrap) {
        if (isCompact) {
          const cardTop = tableWrap.getBoundingClientRect().top;
          const availableHeight = window.innerHeight - cardTop - 24;
          tableWrap.style.height = availableHeight > 200 ? availableHeight + "px" : "400px";
          tableWrap.style.overflowY = "auto";
        } else {
          tableWrap.style.height = "";
          tableWrap.style.overflowY = "";
        }
      }
    }).observe(this);

    root.querySelector("#search-input").addEventListener("input", e => this._onSearchInput(e.target.value));
    root.querySelector("#add-btn").addEventListener("click", () => this._openDialog(null));

    root.querySelector("#thead").querySelectorAll("th[data-col]").forEach(th => {
      th.addEventListener("click", () => this._setSort(th.dataset.col));
    });

    root.querySelectorAll("#star-pick .star").forEach(s => {
      s.addEventListener("click", () => {
        const v = parseInt(s.dataset.v);
        this._modalRating = this._modalRating === v ? 0 : v;
        this._updateStars();
      });
    });

    root.querySelector("#f-artist").addEventListener("input", e => {
      this._updateArtistSuggestions(e.target.value);
      clearTimeout(this._duplicateCheckTimeout);
      this._duplicateCheckTimeout = setTimeout(() => this._checkDuplicateNotice(), 500);
    });
    root.querySelector("#f-artist").addEventListener("blur", () => {
      setTimeout(() => {
        const s = root.querySelector("#artist-suggestions");
        if (s) s.style.display = "none";
      }, 150);
    });
    root.querySelector("#f-album").addEventListener("input", () => {
      clearTimeout(this._duplicateCheckTimeout);
      this._duplicateCheckTimeout = setTimeout(() => this._checkDuplicateNotice(), 500);
    });
    root.querySelector("#duplicate-move-btn").addEventListener("click", () => {
      const id = root.querySelector("#duplicate-move-btn").dataset.recordId;
      if (id) this._saveRecord({ record_id: id, is_wishlist: false, is_next_buy: false });
    });

    root.querySelector("#toggle-wishlist").addEventListener("click", () => {
      const btn = root.querySelector("#toggle-wishlist");
      this._setChipActive(btn, !btn.classList.contains("active"));
      this._updateNextBuyEnabled();
    });
    root.querySelector("#toggle-next-buy").addEventListener("click", () => {
      const btn = root.querySelector("#toggle-next-buy");
      this._setChipActive(btn, !btn.classList.contains("active"));
    });

    root.querySelector("#f-genre-select").addEventListener("change", e => {
      const custom = root.querySelector("#f-genre-custom");
      if (e.target.value === "__custom__") {
        custom.style.display = "block";
        custom.focus();
      } else {
        custom.style.display = "none";
      }
    });

    root.querySelector("#discogs-search-input").addEventListener("input", e => {
      const val = e.target.value.trim();
      clearTimeout(this._discogsSearchTimeout);
      if (val.length < 3) {
        this.shadowRoot.querySelector("#discogs-results").style.display = "none";
        return;
      }
      this._discogsSearchTimeout = setTimeout(() => this._doDiscogsSearch(), 500);
    });

    root.querySelector("#dialog-save").addEventListener("click", () => this._onSave());
    root.querySelector("#dialog-to-collection").addEventListener("click", () => this._onSave(true));
    root.querySelector("#view-tracklist-btn").addEventListener("click", () => {
      if (this._modalRecord && this._modalRecord.record_id) this._openTracklistView(this._modalRecord);
    });
    root.querySelector("#dialog-delete").addEventListener("click", () => {
      if (this._modalRecord && this._modalRecord.record_id) this._openDeleteDialog(this._modalRecord.record_id);
    });
    root.querySelector("#dialog-close-x").addEventListener("click", () => this._closeDialog());
    root.querySelector("#dialog-overlay").addEventListener("click", e => {
      if (e.target === root.querySelector("#dialog-overlay")) this._closeDialog();
    });

    root.querySelector("#delete-confirm").addEventListener("click", () => {
      if (this._deleteId) this._deleteRecord(this._deleteId);
    });
    root.querySelector("#delete-cancel").addEventListener("click", () => this._closeDeleteDialog());
    root.querySelector("#delete-close-x").addEventListener("click", () => this._closeDeleteDialog());
    root.querySelector("#delete-overlay").addEventListener("click", e => {
      if (e.target === root.querySelector("#delete-overlay")) this._closeDeleteDialog();
    });

    root.querySelector("#spotify-search-btn").addEventListener("click", () => this._doSpotifySearch());
    root.querySelector("#spotify-play-btn").addEventListener("click", () => {
      if (this._modalRecord && this._modalRecord.record_id) this._openPlayPicker(this._modalRecord);
    });

    root.querySelector("#play-picker-cancel").addEventListener("click", () => this._closePlayPicker());
    root.querySelector("#play-picker-close-x").addEventListener("click", () => this._closePlayPicker());
    root.querySelector("#play-picker-overlay").addEventListener("click", e => {
      if (e.target === root.querySelector("#play-picker-overlay")) this._closePlayPicker();
    });

    root.querySelector("#tracklist-close-x").addEventListener("click", () => this._closeTracklistView());
    root.querySelector("#tracklist-overlay").addEventListener("click", e => {
      if (e.target === root.querySelector("#tracklist-overlay")) this._closeTracklistView();
    });
  }

  _renderDialog() {
    const r = this._modalRecord || {};
    const isEdit = !!r.record_id;
    const root = this.shadowRoot;
    const genre = r.genre || "";
    const isCustomGenre = genre !== "" && !GENRES.includes(genre);

    root.querySelector("#dialog-title").textContent = isEdit ? "Edit Record" : "Add Record";
    root.querySelector("#dialog-save").childNodes[0].textContent = isEdit ? "Save Changes" : "Add to Collection";
    root.querySelector("#dialog-error").style.display = "none";
    root.querySelector("#dialog-delete").style.display = isEdit ? "inline-flex" : "none";
    root.querySelector("#view-tracklist-btn").style.display = isEdit ? "inline-flex" : "none";
    root.querySelector("#artist-suggestions").style.display = "none";
    clearTimeout(this._duplicateCheckTimeout);
    this._duplicateCheckToken++;
    root.querySelector("#duplicate-notice").style.display = "none";
    root.querySelector("#duplicate-move-btn").style.display = "none";

    const discogsSection = root.querySelector("#discogs-section");
    const discogsDisabledNotice = root.querySelector("#discogs-disabled-notice");
    const discogsActive = !isEdit && this._discogsEnabled;
    discogsSection.style.display = discogsActive ? "block" : "none";
    if (discogsDisabledNotice) discogsDisabledNotice.style.display = (!isEdit && !this._discogsEnabled) ? "block" : "none";

    if (!isEdit) {
      const hasToken = this._hasDiscogsToken === true;
      const searchInput = root.querySelector("#discogs-search-input");
      const hint = root.querySelector("#discogs-hint");
      searchInput.disabled = !hasToken;
      searchInput.placeholder = "Search for your record (powered by Discogs)";
      searchInput.value = "";
      if (hint) hint.style.display = hasToken ? "none" : "block";
      root.querySelector("#discogs-results").style.display = "none";
    }

    // Owner chips
    const ownerSection = root.querySelector("#owner-section");
    const ownerChips = root.querySelector("#owner-chips");
    if (ownerSection && ownerChips) {
      const persons = this._getPersons();
      if (this._isMultiUser()) {
        ownerSection.style.display = "flex";
        const ownedBy = r.owned_by || [];
        ownerChips.innerHTML = persons.map(p => this._personChipHTML(p, ownedBy.includes(p.id), 32)).join("");
        ownerChips.querySelectorAll(".person-chip").forEach(chip => {
          chip.addEventListener("click", () => chip.classList.toggle("selected"));
        });
      } else {
        ownerSection.style.display = "none";
      }
    }

    this._setChipActive(root.querySelector("#toggle-wishlist"), !!r.is_wishlist);
    this._setChipActive(root.querySelector("#toggle-next-buy"), !!r.is_next_buy);
    // New records choose Wish List (and Next Buy) with the switches. Existing
    // wish list records show a status-only Wish List pill beside the title, the
    // Next Buy switch in the body and an "Add to Collection" button. Owned
    // records get none of these: they can't go back on the wish list.
    const editingWishlist = isEdit && !!r.is_wishlist;
    root.querySelector("#wishlist-pill").style.display = editingWishlist ? "inline-flex" : "none";
    root.querySelector("#toggle-wishlist").style.display = isEdit ? "none" : "inline-flex";
    const showSwitches = !isEdit || editingWishlist;
    const showOwner = ownerSection && ownerSection.style.display !== "none";
    root.querySelector("#toggle-row").style.display = showSwitches ? "flex" : "none";
    root.querySelector("#owner-divider").style.display = (showOwner && showSwitches) ? "block" : "none";
    root.querySelector("#owner-row").style.display = (showOwner || showSwitches) ? "flex" : "none";
    root.querySelector("#dialog-to-collection").style.display = editingWishlist ? "inline-flex" : "none";
    this._updateNextBuyEnabled();
    root.querySelector("#f-artist").value = r.artist || "";
    root.querySelector("#f-album").value = r.album || "";
    root.querySelector("#f-year").value = r.year || "";
    root.querySelector("#f-label").value = r.label || "";
    root.querySelector("#f-catalog-number").value = r.catalog_number || "";
    root.querySelector("#f-discogs-id").value = r.discogs_id || "";
    root.querySelector("#f-discogs-resource-type").value = r.discogs_resource_type || "";
    root.querySelector("#f-cover-url").value = r.cover_url || "";
    root.querySelector("#f-spotify-uri").value = r.spotify_uri || "";

    const genreSelect = root.querySelector("#f-genre-select");
    const genreCustom = root.querySelector("#f-genre-custom");
    genreSelect.innerHTML = "<option value=\"\">--</option>" + this._genreOptions(isCustomGenre ? "" : genre);

    if (isCustomGenre) {
      genreSelect.value = "__custom__";
      genreCustom.value = genre;
      genreCustom.style.display = "block";
    } else {
      genreSelect.value = genre;
      genreCustom.value = "";
      genreCustom.style.display = "none";
    }

    // Spotify section — only relevant if Spotify integration is installed
    const spotifySection = root.querySelector("#spotify-section");
    const spotifyDisabledNotice = root.querySelector("#spotify-disabled-notice");
    const spotifyNotInstalled = root.querySelector("#spotify-not-installed");
    const spotifyInstalled = this._hasSpotifyIntegration();
    if (spotifyNotInstalled) spotifyNotInstalled.style.display = !spotifyInstalled ? "flex" : "none";
    if (spotifyDisabledNotice) spotifyDisabledNotice.style.display = (spotifyInstalled && !this._spotifyEnabled) ? "block" : "none";
    if (spotifySection) spotifySection.style.display = (spotifyInstalled && this._spotifyEnabled) ? "flex" : "none";

    this._spotifyResults = [];
    this._spotifyError = null;
    this._renderSpotifyResults();

    this._showSpotifyLinked(root);

    this._renderCoverPreview();
    this._setSaving(false);
    this._updateStars();
  }

  _setChipActive(btn, active) {
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", active ? "true" : "false");
    const icon = btn.querySelector("ha-icon");
    if (icon) icon.setAttribute("icon", active ? btn.dataset.iconOn : btn.dataset.iconOff);
  }

  // Next Buy only applies to wish list records. It stays in place and is
  // greyed out (not hidden) while Wish List is off so the layout never moves.
  _updateNextBuyEnabled() {
    const root = this.shadowRoot;
    const nextBuyBtn = root.querySelector("#toggle-next-buy");
    const isWishlist = root.querySelector("#toggle-wishlist").classList.contains("active");
    nextBuyBtn.disabled = !isWishlist;
    if (!isWishlist) this._setChipActive(nextBuyBtn, false);
  }

  _updateStars() {
    this.shadowRoot.querySelectorAll("#star-pick .star").forEach(s => {
      s.classList.toggle("on", parseInt(s.dataset.v) <= this._modalRating);
    });
  }

  // moveToCollection: save the modal's edits and take the record off the wish
  // list (the modal's "Add to Collection" button).
  _onSave(moveToCollection = false) {
    const root = this.shadowRoot;
    const artist = root.querySelector("#f-artist").value.trim();
    const album = root.querySelector("#f-album").value.trim();

    if (!artist || !album) {
      const err = root.querySelector("#dialog-error");
      err.textContent = "Artist and Album are required.";
      err.style.display = "block";
      return;
    }

    const data = { artist, album };
    const r = this._modalRecord || {};
    if (r.record_id) data.record_id = r.record_id;
    data.is_wishlist = !moveToCollection && root.querySelector("#toggle-wishlist").classList.contains("active");
    data.is_next_buy = data.is_wishlist && root.querySelector("#toggle-next-buy").classList.contains("active");
    if (this._isMultiUser()) {
      data.owned_by = Array.from(root.querySelectorAll("#owner-chips .person-chip.selected"))
        .map(chip => chip.dataset.personId);
    }

    const year = root.querySelector("#f-year").value;
    if (year) data.year = parseInt(year);

    const genreSelect = root.querySelector("#f-genre-select").value;
    const genreCustom = root.querySelector("#f-genre-custom").value.trim();
    const genre = genreSelect === "__custom__" ? genreCustom : genreSelect;
    if (genre) data.genre = genre;

    if (this._modalRating) data.rating = this._modalRating;

    const label = root.querySelector("#f-label").value.trim();
    if (label) data.label = label;

    const catalogNumber = root.querySelector("#f-catalog-number").value.trim();
    if (catalogNumber) data.catalog_number = catalogNumber;

    const discogsId = root.querySelector("#f-discogs-id").value.trim();
    if (discogsId) data.discogs_id = discogsId;

    const discogsResourceType = root.querySelector("#f-discogs-resource-type").value.trim();
    if (discogsResourceType) data.discogs_resource_type = discogsResourceType;

    const coverUrl = root.querySelector("#f-cover-url").value.trim();
    if (coverUrl) data.cover_url = coverUrl;

    const spotifyUri = root.querySelector("#f-spotify-uri").value.trim();
    if (spotifyUri) data.spotify_uri = spotifyUri;

    this._saveRecord(data);
  }

  _renderTable() {
    const root = this.shadowRoot;
    const tbody = root.querySelector("#tbody");
    const count = root.querySelector("#count");

    // Update tab counts
    const collectionCount = this._records.filter(r => !r.is_wishlist).length;
    const wishlistCount = this._records.filter(r => r.is_wishlist).length;
    const tabCollection = root.querySelector("#tab-collection");
    const tabWishlist = root.querySelector("#tab-wishlist");
    if (tabCollection) tabCollection.textContent = "Collection (" + collectionCount + ")";
    if (tabWishlist) tabWishlist.textContent = "Wish List (" + wishlistCount + ")";

    const records = this._sortedRecords().filter(r => {
      if (this._activeTab === "wishlist" ? !r.is_wishlist : !!r.is_wishlist) return false;
      if (this._isMultiUser() && this._selectedPersons.size > 0) {
        const owners = r.owned_by || [];
        if (!Array.from(this._selectedPersons).some(id => owners.includes(id))) return false;
      }
      return true;
    });

    this._filteredCount = records.length;
    const pagedRecords = records.slice(0, this._page * this._pageSize);
    count.textContent = records.length + " record" + (records.length !== 1 ? "s" : "");

    root.querySelectorAll("#thead th[data-col]").forEach(th => {
      const isActive = th.dataset.col === this._sortCol;
      th.classList.toggle("active", isActive);
      th.querySelector(".arrow").textContent = isActive ? (this._sortDir === 1 ? " v" : " ^") : " -";
    });

    const mobileList = root.querySelector("#mobile-list");

    if (records.length === 0) {
      tbody.innerHTML = "<tr><td colspan=\"7\" class=\"empty\">No records found</td></tr>";
      if (mobileList) mobileList.innerHTML = "<div class=\"empty\">No records found</div>";
      return;
    }

    // Desktop table — show all records
    tbody.innerHTML = records.map(r =>
      "<tr data-id=\"" + r.record_id + "\">" +
      "<td class=\"cover-cell\">" + this._coverHTML(r.cover_url, 40) + "</td>" +
      "<td>" + this._esc(r.artist) + "</td>" +
      "<td>" + this._esc(r.album) + "</td>" +
      "<td>" + this._esc(r.year || "") + "</td>" +
      "<td>" + this._starsHTML(r.rating || 0) + "</td>" +
      "<td>" + this._esc(r.genre || "") + "</td>" +
      "<td class=\"actions\">" +
      (r.is_next_buy ? "<span class=\"icon-btn cart-indicator\" title=\"Next Buy\" style=\"cursor:default;\"><ha-icon icon=\"mdi:cart\"></ha-icon></span>" : "") +
      "<button class=\"icon-btn overflow-btn\" data-id=\"" + r.record_id + "\" title=\"Actions\"><ha-icon icon=\"mdi:dots-vertical\"></ha-icon></button>" +
      "</td></tr>"
    ).join("");

    tbody.querySelectorAll("tr").forEach(tr => {
      tr.addEventListener("click", e => {
        if (e.target.closest(".icon-btn")) return;
        const rec = this._records.find(r => r.record_id === tr.dataset.id);
        if (rec) this._openDialog(rec);
      });
    });

    tbody.querySelectorAll(".overflow-btn").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        const rec = this._records.find(r => r.record_id === btn.dataset.id);
        if (rec) this._showRecordMenu(btn, rec);
      });
    });

    // Mobile card list
    if (mobileList) {
      mobileList.innerHTML = pagedRecords.map(r => {
        const meta = [r.year, r.genre, r.rating ? "★".repeat(r.rating) : ""].filter(Boolean).join(" · ");
        return "<div class=\"mobile-card\" data-id=\"" + r.record_id + "\">" +
          "<div class=\"mobile-card-body\" style=\"display:flex;align-items:center;gap:10px;flex:1;min-width:0;\">" +
          this._coverHTML(r.cover_url, 44) +
          "<div class=\"mobile-card-info\">" +
          "<div class=\"mobile-card-title\">" + this._esc(r.artist) + "</div>" +
          "<div class=\"mobile-card-subtitle\">" + this._esc(r.album) + "</div>" +
          (meta ? "<div class=\"mobile-card-meta\">" + this._esc(meta) + "</div>" : "") +
          "</div></div>" +
          "<div class=\"overflow-wrap\">" +
          (r.is_next_buy ? "<ha-icon icon=\"mdi:cart\" title=\"Next Buy\" style=\"width:20px;height:20px;margin-right:6px;color:var(--secondary-text-color);opacity:0.6;flex-shrink:0;\"></ha-icon>" : "") +
          "<button class=\"overflow-btn\" data-id=\"" + r.record_id + "\"><ha-icon icon=\"mdi:dots-vertical\" style=\"width:20px;height:20px;\"></ha-icon></button>" +
          "</div></div>";
      }).join("");

      // Mobile card body tap = edit
      mobileList.querySelectorAll(".mobile-card-body").forEach(body => {
        body.addEventListener("click", () => {
          const id = body.closest(".mobile-card").dataset.id;
          const rec = this._records.find(r => r.record_id === id);
          if (rec) this._openDialog(rec);
        });
      });

      mobileList.querySelectorAll(".overflow-btn").forEach(btn => {
        btn.addEventListener("click", e => {
          e.stopPropagation();
          const rec = this._records.find(r => r.record_id === btn.dataset.id);
          if (rec) this._showRecordMenu(btn, rec);
        });
      });
    }
  }

  // Single source of truth for per-record actions, shared by the desktop
  // table and the mobile card list.
  _recordMenuItems(rec) {
    const items = [];
    if (rec.is_wishlist) {
      items.push({ action: "next-buy", icon: rec.is_next_buy ? "mdi:cart-off" : "mdi:cart", label: rec.is_next_buy ? "Remove Next Buy" : "Next Buy" });
      items.push({ action: "to-collection", icon: "mdi:check-circle-outline", label: "Add to Collection" });
    }
    // Every record gets Tracklist: unlinked ones can be linked from there.
    items.push({ action: "tracklist", icon: "mdi:format-list-numbered", label: "Tracklist" });
    if (rec.spotify_uri) items.push({ action: "play", icon: "mdi:spotify", label: "Play", color: "#1DB954" });
    items.push({ action: "delete", icon: "mdi:delete", label: "Delete", danger: true });
    return items;
  }

  _runRecordAction(rec, action) {
    if (action === "play") this._openPlayPicker(rec);
    else if (action === "tracklist") this._openTracklistView(rec);
    else if (action === "next-buy" || action === "to-collection") this._wishlistAction(rec, action);
    else if (action === "delete") this._openDeleteDialog(rec.record_id);
  }

  _showRecordMenu(btn, rec) {
    const root = this.shadowRoot;
    const menu = root.querySelector("#overflow-menu-fixed");
    if (!this._menuCloseBound) {
      this._menuCloseBound = true;
      const close = () => menu.classList.remove("open");
      document.addEventListener("click", close);
      root.querySelector(".table-wrap").addEventListener("scroll", close);
      window.addEventListener("scroll", close, true);
    }
    const items = this._recordMenuItems(rec);
    menu.innerHTML = items.map(it =>
      "<div class=\"overflow-item" + (it.danger ? " danger" : "") + "\" data-action=\"" + it.action + "\">" +
      "<ha-icon icon=\"" + it.icon + "\" style=\"width:18px;height:18px;" + (it.color ? "color:" + it.color + ";" : "") + "\"></ha-icon>" +
      this._esc(it.label) + "</div>"
    ).join("");

    const wasOpenFor = menu.classList.contains("open") && menu.dataset.recordId === rec.record_id;
    menu.dataset.recordId = rec.record_id;
    const rect = btn.getBoundingClientRect();
    const menuHeight = items.length * 40 + 8;
    const spaceBelow = window.innerHeight - rect.bottom;
    menu.style.top = (spaceBelow < menuHeight + 8 ? rect.top - menuHeight - 4 : rect.bottom + 4) + "px";
    menu.style.left = Math.max(8, Math.min(rect.right - 200, window.innerWidth - 210)) + "px";
    menu.classList.toggle("open", !wasOpenFor);

    menu.querySelectorAll(".overflow-item").forEach(item => {
      item.addEventListener("click", e => {
        e.stopPropagation();
        menu.classList.remove("open");
        this._runRecordAction(rec, item.dataset.action);
      });
    });
  }

  _isMultiUser() {
    return this._getPersons().length > 1;
  }

  _renderUserFilter() {
    const container = this.shadowRoot.querySelector("#user-filter");
    if (!container) return;
    const persons = this._getPersons();
    if (persons.length <= 1) { container.style.display = "none"; return; }

    container.style.display = "flex";
    container.innerHTML = persons.map(p => this._personChipHTML(p, this._selectedPersons.has(p.id), 30)).join("");

    container.querySelectorAll(".person-chip").forEach(chip => {
      chip.addEventListener("click", () => {
        const id = chip.dataset.personId;
        if (this._selectedPersons.has(id)) this._selectedPersons.delete(id);
        else this._selectedPersons.add(id);
        this._resetPage();
        this._renderUserFilter();
        this._renderTable();
      });
    });
  }

  _hasMusicAssistant() {
    return !!(this._hass && this._hass.config && (this._hass.config.components || []).includes("music_assistant"));
  }

  _isMassEntity(entityId) {
    const state = this._hass && this._hass.states[entityId];
    return !!(state && (state.attributes.app_id === "music_assistant" || state.attributes.mass_player_type !== undefined));
  }

  _getEntityArea(entityId) {
    try {
      const entities = this._hass.entities;
      const areas = this._hass.areas;
      if (!entities || !areas) return null;

      const entity = entities[entityId];
      if (!entity) return null;

      // Check entity-level area first, then device-level area
      let areaId = entity.area_id;
      if (!areaId && entity.device_id && this._hass.devices) {
        const device = this._hass.devices[entity.device_id];
        if (device) areaId = device.area_id;
      }

      if (areaId && areas[areaId]) return areas[areaId].name;
    } catch (_) {}
    return null;
  }

  _getMassPlayers() {
    return this._getMediaPlayers().filter(p => this._isMassEntity(p.entity_id));
  }

  _getMediaPlayers() {
    if (!this._hass) return [];
    return Object.entries(this._hass.states)
      .filter(([id]) => id.startsWith("media_player."))
      .map(([id, state]) => ({ entity_id: id, name: state.attributes.friendly_name || id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async _doSpotifySearch() {
    const root = this.shadowRoot;
    const artist = root.querySelector("#f-artist").value.trim();
    const album = root.querySelector("#f-album").value.trim();
    const query = [artist, album].filter(Boolean).join(" ");
    if (!artist || !album) {
      this._spotifyError = "Add an artist and album before searching Spotify.";
      this._spotifyResults = [];
      this._renderSpotifyResults();
      return;
    }

    this._spotifySearching = true;
    this._renderSpotifyResults();

    try {
      // Try the previously working entity first, then fall through all players
      const savedEntity = (() => { try { return localStorage.getItem("vinyl_spotify_search_entity") || ""; } catch(_) { return ""; } })();
      const allPlayers = this._getMediaPlayers()
        .map(p => p.entity_id)
        .filter(id => !id.toLowerCase().includes("cast") && !id.toLowerCase().includes("chromecast"));
      const ordered = savedEntity
        ? [savedEntity, ...allPlayers.filter(id => id !== savedEntity)]
        : allPlayers;

      let result = null;
      let usedEntity = null;
      for (const id of ordered) {
        try {
          result = await this._hass.callWS({ type: "media_player/search_media", entity_id: id, search_query: query });
          usedEntity = id;
          break;
        } catch (_) { /* try next */ }
      }

      if (!result) throw new Error("No media player found that supports Spotify search.");

      const items = result.result || result.children || [];
      const albums = items.filter(i => i.media_class === "album");
      this._spotifyResults = (albums.length ? albums : items).slice(0, 8);
      this._spotifyError = this._spotifyResults.length === 0 ? "No results found." : null;
      if (usedEntity) try { localStorage.setItem("vinyl_spotify_search_entity", usedEntity); } catch(_) {}
    } catch (err) {
      this._spotifyResults = [];
      this._spotifyError = err.message || "Search failed.";
    }

    this._spotifySearching = false;
    this._renderSpotifyResults();
  }

  _renderSpotifyResults() {
    const container = this.shadowRoot.querySelector("#spotify-results");
    if (!container) return;

    if (this._spotifySearching) {
      container.innerHTML =
        "<div style=\"display:flex;align-items:center;gap:8px;padding:12px;color:var(--secondary-text-color);font-size:13px;\">" +
        "<div class=\"spinner\" style=\"width:16px;height:16px;border-width:2px;\"></div>Searching Spotify...</div>";
      container.style.display = "block";
      return;
    }

    if (!this._spotifyResults.length) {
      if (this._spotifyError) {
        container.innerHTML = "<div style=\"padding:12px;font-size:13px;color:var(--secondary-text-color);\">" + this._esc(this._spotifyError) + "</div>";
        container.style.display = "block";
      } else {
        container.style.display = "none";
      }
      return;
    }

    container.innerHTML = this._spotifyResults.map((r, i) =>
      "<div class=\"spotify-result\" data-index=\"" + i + "\">" +
      "<div style=\"flex-shrink:0;\">" + (r.thumbnail
        ? "<img src=\"" + this._esc(r.thumbnail) + "\" width=\"48\" height=\"48\" style=\"border-radius:4px;object-fit:cover;display:block;\"/>"
        : "<ha-icon icon=\"mdi:music\" style=\"width:48px;height:48px;color:var(--secondary-text-color);\"></ha-icon>") + "</div>" +
      "<div class=\"spotify-info\">" +
      "<div class=\"spotify-title\">" + this._esc(r.title || "") + "</div>" +
      "<div class=\"spotify-meta\">" + this._esc(r.media_content_id || "") + "</div>" +
      "</div></div>"
    ).join("");
    container.style.display = "block";

    container.querySelectorAll(".spotify-result").forEach(el => {
      el.addEventListener("click", () => this._applySpotifyResult(this._spotifyResults[parseInt(el.dataset.index)]));
    });
  }

  _applySpotifyResult(result) {
    const root = this.shadowRoot;
    let uri = result.media_content_id || "";
    // Convert HA internal library:// URIs to standard Spotify URIs for universal playback
    const libraryMap = { "library://album/": "spotify:album:", "library://track/": "spotify:track:", "library://artist/": "spotify:artist:", "library://playlist/": "spotify:playlist:" };
    for (const [prefix, replacement] of Object.entries(libraryMap)) {
      if (uri.startsWith(prefix)) { uri = replacement + uri.slice(prefix.length); break; }
    }
    root.querySelector("#f-spotify-uri").value = uri;
    this._spotifyResults = [];
    this._spotifyError = null;
    this._renderSpotifyResults();
    this._showSpotifyLinked(root);
  }

  // One-line Spotify status in the record modal: linked or not, a Play button
  // for a saved link, and the search button.
  _showSpotifyLinked(root) {
    root = root || this.shadowRoot;
    const status = root.querySelector("#spotify-status");
    if (!status) return;
    const linked = !!root.querySelector("#f-spotify-uri").value;
    const rec = this._modalRecord;
    status.textContent = linked ? "Spotify · Linked" : "Spotify · Not linked";
    status.classList.toggle("linked", linked);
    root.querySelector("#spotify-play-btn").style.display =
      (linked && rec && rec.record_id && rec.spotify_uri) ? "inline-flex" : "none";
    root.querySelector("#spotify-search-btn").textContent = linked ? "Change" : "Search Spotify";
    // Only a linked record can be played, so only then say Music Assistant is missing.
    root.querySelector("#mass-not-installed").style.display = (linked && !this._hasMusicAssistant()) ? "flex" : "none";
  }

  _openPlayPicker(record) {
    this._playPickerRecord = record;
    const list = this.shadowRoot.querySelector("#entity-list");
    const lastUsed = (() => { try { return localStorage.getItem("vinyl_spotify_entity") || ""; } catch(_) { return ""; } })();

    const players = this._getMassPlayers();

    if (!players.length) {
      list.innerHTML = "<div style=\"padding:12px;color:var(--secondary-text-color);font-size:13px;\">No Music Assistant players found. Install the Music Assistant integration to enable speaker playback.</div>";
    } else {
      list.innerHTML = players.map(p => {
        const area = this._getEntityArea(p.entity_id);
        return "<div class=\"entity-item" + (p.entity_id === lastUsed ? " last-used" : "") + "\" data-entity=\"" + this._esc(p.entity_id) + "\">" +
          "<div class=\"entity-icon-wrap\"><ha-icon icon=\"mdi:speaker-wireless\" style=\"width:20px;height:20px;\"></ha-icon></div>" +
          "<div style=\"flex:1;min-width:0;\">" +
          "<div class=\"entity-name\">" + this._esc(p.name) + "</div>" +
          (area ? "<div class=\"entity-area\">" + this._esc(area) + "</div>" : "") +
          "</div></div>";
      }).join("");
      list.querySelectorAll(".entity-item").forEach(el => {
        el.addEventListener("click", () => {
          this._playRecord(el.dataset.entity, this._playPickerRecord);
          this._closePlayPicker();
        });
      });
    }
    this.shadowRoot.querySelector("#play-picker-overlay").classList.add("open");
  }

  _closePlayPicker() {
    this.shadowRoot.querySelector("#play-picker-overlay").classList.remove("open");
    this._playPickerRecord = null;
  }

  _tracklistHeaderHTML(record) {
    return "<div class=\"track-header-info\">" +
      this._coverHTML(record.cover_url, 44) +
      "<div class=\"track-header-text\">" +
      "<div class=\"track-header-artist\">" + this._esc(record.artist) + "</div>" +
      "<div class=\"track-header-album\">" + this._esc(record.album) + "</div>" +
      "</div></div>";
  }

  _tracklistRowsHTML(tracks) {
    return "<div class=\"track-list\">" +
      (tracks.length === 0
        ? "<div style=\"padding:12px;color:var(--secondary-text-color);font-size:13px;\">No tracks found.</div>"
        : tracks.map(t =>
            "<div class=\"track-row\">" +
            "<span class=\"track-position\">" + this._esc(t.position || "") + "</span>" +
            "<span class=\"track-title\">" + this._esc(t.title || "") + "</span>" +
            (t.duration ? "<span class=\"track-duration\">" + this._esc(t.duration) + "</span>" : "") +
            "</div>"
          ).join("")
      ) +
      "</div>";
  }

  _openTracklistView(record) {
    const overlay = this.shadowRoot.querySelector("#tracklist-overlay");
    overlay.classList.add("open");
    // The overlay is shared between records: a slow Discogs call for one
    // record mustn't write into the view after another one was opened.
    const token = ++this._tracklistToken;
    return this._loadTracks(record, this.shadowRoot.querySelector("#tracklist-body"),
      () => overlay.classList.contains("open") && token === this._tracklistToken, true);
  }

  async _loadTracks(record, body, isActive, withHeader) {
    const head = withHeader ? this._tracklistHeaderHTML(record) : "";

    if (record.tracks && record.tracks.length) {
      body.innerHTML = head + this._tracklistRowsHTML(record.tracks);
      return;
    }

    if (!record.discogs_id) {
      return this._renderLinkSearch(record, body, isActive, head);
    }

    if (!record.discogs_resource_type) {
      // Discogs uses separate, independently-numbered ID sequences for
      // releases vs. masters that can collide (the same numeric ID can be a
      // real, unrelated release AND a real master), so the card never guesses
      // the type. Records added before tracklist support only have a bare
      // discogs_id: the recover_discogs_tracks service checks both against
      // the record's artist and album and saves the one that matches.
      return this._recoverTracks(record, body, isActive, head);
    }

    body.innerHTML = head +
      "<div style=\"display:flex;align-items:center;gap:8px;padding:12px;color:var(--secondary-text-color);font-size:13px;\"><div class=\"spinner\" style=\"width:16px;height:16px;border-width:2px;\"></div>Loading tracks...</div>";

    let tracks = [];
    try {
      const resp = await this._call("get_discogs_tracks", {
        discogs_id: record.discogs_id,
        resource_type: record.discogs_resource_type,
      });
      tracks = resp.response.tracks || [];
    } catch (_) {
      tracks = [];
    }

    if (isActive()) {
      body.innerHTML = head + this._tracklistRowsHTML(tracks);
    }

    if (tracks.length) {
      try {
        await this._call("update_record", { record_id: record.record_id, tracks });
        record.tracks = tracks;
      } catch (_) {
        // Non-fatal - tracks are still shown for this session, just not
        // persisted, so the next open will fetch again.
      }
    }
  }

  async _recoverTracks(record, body, isActive, head) {
    const note = text =>
      "<div style=\"padding:12px;color:var(--secondary-text-color);font-size:13px;\">" + text + "</div>";
    const disabledMsg = "Discogs needs to be enabled in the Vinyl Collection integration options to load this tracklist.";

    if (this._discogsEnabled === false) {
      body.innerHTML = head + note(disabledMsg);
      return;
    }

    body.innerHTML = head +
      "<div style=\"display:flex;align-items:center;gap:8px;padding:12px;color:var(--secondary-text-color);font-size:13px;\"><div class=\"spinner\" style=\"width:16px;height:16px;border-width:2px;\"></div>Loading tracks...</div>";

    let html;
    try {
      const resp = await this._call("recover_discogs_tracks", { record_id: record.record_id });
      const r = resp.response;
      if (r.found) {
        // The integration has already saved these to the record.
        record.discogs_resource_type = r.resource_type;
        record.tracks = r.tracks || [];
        html = this._tracklistRowsHTML(record.tracks);
      } else {
        // No unambiguous match for the stored ID: let the user pick it.
        if (isActive()) this._renderLinkSearch(record, body, isActive, head);
        return;
      }
    } catch (e) {
      html = (e && /disabled/i.test(e.message || ""))
        ? note(disabledMsg)
        : note("The tracklist for this record couldn't be found automatically. Discogs may be unreachable - try again later.");
    }

    if (isActive()) body.innerHTML = head + html;
  }

  // Shown in the tracklist view for a record with no Discogs ID, or whose
  // legacy ID couldn't be recovered: search Discogs and let the user pick
  // the release. Nothing is saved until a result is picked.
  _renderLinkSearch(record, body, isActive, head) {
    const intro = "<div class=\"link-note\">This record isn't linked to Discogs yet.";
    if (!this._discogsEnabled || !this._hasDiscogsToken) {
      body.innerHTML = head + intro +
        " To search for it, Discogs needs to be set up in the integration settings (Settings → Devices &amp; Services → Vinyl Collection → Configure).</div>";
      return;
    }

    const query = [record.artist, record.album].filter(Boolean).join(" ");
    body.innerHTML = head + intro + " Search Discogs and pick the right release to get its tracklist.</div>" +
      "<div class=\"link-search-row\">" +
      "<input type=\"text\" class=\"link-search-input\" autocomplete=\"off\" placeholder=\"Search Discogs\" value=\"" + this._esc(query) + "\"/>" +
      "<button type=\"button\" class=\"link-search-btn\">Search</button>" +
      "</div>" +
      "<div class=\"link-results\"></div>";

    const input = body.querySelector(".link-search-input");
    const results = body.querySelector(".link-results");
    const run = () => this._linkSearch(record, body, results, input.value.trim(), isActive, head);
    body.querySelector(".link-search-btn").addEventListener("click", run);
    input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); run(); } });
    run();
  }

  async _linkSearch(record, body, container, query, isActive, head) {
    const status = (html, spinner) =>
      "<div class=\"link-status\">" +
      (spinner ? "<div class=\"spinner\" style=\"width:16px;height:16px;border-width:2px;\"></div>" : "") +
      html + "</div>";
    if (!query) {
      container.innerHTML = status("Enter an artist and album to search for.");
      return;
    }
    const searchToken = (this._linkSearchToken || 0) + 1;
    this._linkSearchToken = searchToken;
    const current = () => isActive() && searchToken === this._linkSearchToken;
    container.innerHTML = status("Searching Discogs...", true);

    let results;
    try {
      const r = await this._call("lookup_discogs", { query });
      results = r.response.results || [];
    } catch (e) {
      if (current()) {
        container.innerHTML = status("Discogs search failed" + (e && e.message ? ": " + this._esc(e.message) : "") + ". Try again or change the search.");
      }
      return;
    }
    if (!current()) return;

    if (results.length === 0) {
      container.innerHTML = status("No vinyl releases found on Discogs. Try a different search.");
      return;
    }

    container.innerHTML = results.map((r, i) =>
      "<div class=\"discogs-result\" data-index=\"" + i + "\">" +
      "<div class=\"discogs-thumb\">" + this._coverHTML(r.cover_url, 48) + "</div>" +
      "<div class=\"discogs-info\">" +
      "<div class=\"discogs-title\">" + this._esc(r.artist) + " - " + this._esc(r.album) + "</div>" +
      "<div class=\"discogs-meta\">" +
      (r.year ? r.year + " " : "") +
      (r.format ? "&bull; " + this._esc(r.format) + " " : "") +
      (r.label ? "&bull; " + this._esc(r.label) + " " : "") +
      (r.country ? "&bull; " + this._esc(r.country) : "") +
      "</div>" +
      "</div>" +
      "</div>"
    ).join("");
    container.querySelectorAll(".discogs-result").forEach(el => {
      el.addEventListener("click", () =>
        this._linkRecord(record, results[parseInt(el.dataset.index)], body, container, isActive, head));
    });
  }

  async _linkRecord(record, result, body, container, isActive, head) {
    this._linkSearchToken = (this._linkSearchToken || 0) + 1;  // drop any in-flight search
    container.innerHTML = "<div class=\"link-status\"><div class=\"spinner\" style=\"width:16px;height:16px;border-width:2px;\"></div>Linking to Discogs...</div>";
    let resp;
    try {
      resp = await this._call("link_discogs_release", {
        record_id: record.record_id,
        discogs_id: result.discogs_id,
        resource_type: result.resource_type || "release",
      });
    } catch (e) {
      if (isActive()) {
        container.innerHTML = "<div class=\"link-status\">Couldn't link this release" +
          (e && e.message ? ": " + this._esc(e.message) : "") + ". Pick another result or search again.</div>";
      }
      return;
    }

    const updated = resp.response.record || {};
    Object.assign(record, updated);
    this._syncModalAfterLink(record);
    if (isActive()) body.innerHTML = this._tracklistHeaderHTML(record) + this._tracklistRowsHTML(record.tracks || []);
    const q = this.shadowRoot.querySelector("#search-input").value;
    this._search(q);
  }

  // If the edit modal for this record is open underneath, bring the fields
  // linking may have filled into it, so saving the modal doesn't send the
  // old (or no) Discogs ID back.
  _syncModalAfterLink(record) {
    const m = this._modalRecord;
    if (!m || m.record_id !== record.record_id) return;
    if (m !== record) Object.assign(m, record);
    const root = this.shadowRoot;
    const fill = (sel, value) => {
      const el = root.querySelector(sel);
      if (el && !el.value && value != null) el.value = value;
    };
    root.querySelector("#f-discogs-id").value = record.discogs_id || "";
    root.querySelector("#f-discogs-resource-type").value = record.discogs_resource_type || "";
    fill("#f-year", record.year);
    fill("#f-label", record.label);
    fill("#f-catalog-number", record.catalog_number);
    fill("#f-cover-url", record.cover_url);
    if (!this._selectedCoverUrl && record.cover_url) {
      this._selectedCoverUrl = record.cover_url;
      this._renderCoverPreview();
    }
  }

  _closeTracklistView() {
    this.shadowRoot.querySelector("#tracklist-overlay").classList.remove("open");
  }

  _playRecord(entityId, record) {
    try { localStorage.setItem("vinyl_spotify_entity", entityId); } catch(_) {}
    const uri = record.spotify_uri || "";
    const contentType = uri.startsWith("spotify:album:") ? "album"
      : uri.startsWith("spotify:track:") ? "track"
      : uri.startsWith("spotify:playlist:") ? "playlist"
      : "music";
    this._hass.callService("media_player", "play_media", {
      entity_id: entityId,
      media_content_id: uri,
      media_content_type: contentType,
    });
  }

  _esc(str) {
    const d = document.createElement("div");
    d.textContent = String(str != null ? str : "");
    // textContent round-tripping via innerHTML escapes &, < and > but
    // leaves " untouched, which breaks out of double-quoted HTML
    // attributes (e.g. src="...") this helper is also used to build.
    return d.innerHTML.replace(/"/g, "&quot;");
  }
}

customElements.define("vinyl-collection-card", VinylCollectionCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "vinyl-collection-card",
  name: "Vinyl Collection",
  description: "Search and manage your vinyl record collection.",
});