import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { parseM3U, extractPlaylistEpgUrl } from "./utils/m3uParser";
import { WatchStateProvider } from "./context/WatchStateContext";
import { useWatchState } from "./hooks/useWatchState";
import VideoPlayer from "./components/VideoPlayer";
import ChannelList from "./components/ChannelList";
import LoadingSpinner from "./components/LoadingSpinner";
import ErrorBoundary from "./components/ErrorBoundary";
import ContinueWatching from "./components/ContinueWatching";
import { getErrorDetails } from "./utils/errorHandler";
import {
  buildApiUrl,
  buildPublicProxyUrl,
  isHttpsPage,
  isStaticDeployment,
} from "./utils/deployment";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import {
  PanelLeft,
  PanelLeftClose,
  Sun,
  Moon,
  FolderOpen,
  Keyboard,
  X,
  Upload,
  Link,
  FileText,
  Trash2,
  Copy,
  Check,
} from "lucide-react";
import "./App.css";

const CURATED_PLAYLISTS = [
  {
    id: "all",
    name: "Global Directory",
    desc: "Full public live TV index",
    url: "https://iptv-org.github.io/iptv/index.m3u",
  },
  {
    id: "news",
    name: "News & Live Info",
    desc: "International news networks",
    url: "https://iptv-org.github.io/iptv/categories/news.m3u",
  },
  {
    id: "sports",
    name: "Sports",
    desc: "Live sports & broadcasts",
    url: "https://iptv-org.github.io/iptv/categories/sports.m3u",
  },
  {
    id: "movies",
    name: "Movies & Cinema",
    desc: "Film & classic cinema streams",
    url: "https://iptv-org.github.io/iptv/categories/movies.m3u",
  },
  {
    id: "music",
    name: "Music Television",
    desc: "24/7 music video & radio feeds",
    url: "https://iptv-org.github.io/iptv/categories/music.m3u",
  },
  {
    id: "documentary",
    name: "Documentary",
    desc: "Science, history & nature",
    url: "https://iptv-org.github.io/iptv/categories/documentary.m3u",
  },
  {
    id: "kids",
    name: "Kids & Animation",
    desc: "Family & animated channels",
    url: "https://iptv-org.github.io/iptv/categories/kids.m3u",
  },
  {
    id: "us",
    name: "United States",
    desc: "US regional & national feeds",
    url: "https://iptv-org.github.io/iptv/countries/us.m3u",
  },
];

const ACTIVE_PLAYLIST_KEY = "iptv-active-playlist";

function safeParseUrl(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function getSavedActivePlaylist() {
  try {
    const raw = localStorage.getItem(ACTIVE_PLAYLIST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.url === "string" && parsed.url.trim()) {
      return parsed;
    }
  } catch {
    // ignore invalid JSON
  }
  return null;
}

function AppContent() {
  const { deadChannelIds, hiddenChannelIds, proxyEnabled, httpsOnly } =
    useWatchState();

  const [channels, setChannels] = useState([]);
  const [epgUrl, setEpgUrl] = useState("");
  const [selectedChannel, setSelectedChannel] = useState(null);
  const [activePlaylistName, setActivePlaylistName] =
    useState("Global Directory");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isChannelListVisible, setIsChannelListVisible] = useState(true);
  const [showInspector, setShowInspector] = useState(false);
  const [copiedInspectorUrl, setCopiedInspectorUrl] = useState(false);

  const [darkMode, setDarkMode] = useState(() => {
    const stored = localStorage.getItem("iptv-dark-mode");
    if (stored !== null) return stored === "true";
    return true;
  });

  const [showPlaylistModal, setShowPlaylistModal] = useState(false);
  const [playlistTab, setPlaylistTab] = useState("presets"); // 'presets' | 'url' | 'file'
  const [customUrl, setCustomUrl] = useState("");
  const [pastedM3U, setPastedM3U] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [playlistHistory, setPlaylistHistory] = useState(() => {
    try {
      const stored = localStorage.getItem("iptv-playlist-history");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [showShortcutModal, setShowShortcutModal] = useState(false);

  useEffect(() => {
    localStorage.setItem("iptv-dark-mode", String(darkMode));
    document.documentElement.classList.toggle("dark-mode", darkMode);
  }, [darkMode]);

  useEffect(() => {
    const stored = localStorage.getItem("iptv-custom-url");
    if (stored) setCustomUrl(stored);
  }, []);

  useEffect(() => {
    localStorage.setItem(
      "iptv-playlist-history",
      JSON.stringify(playlistHistory)
    );
  }, [playlistHistory]);

  const fetchPlaylistTextWithFallback = useCallback(async (url) => {
    try {
      const response = await axios.get(url, {
        timeout: 15000,
        responseType: "text",
      });
      if (typeof response.data === "string" && response.data.trim()) {
        return response.data;
      }
    } catch {
      // Fall through to the server-side proxy when one is available.
    }

    if (proxyEnabled) {
      const proxyResponse = await axios.get(
        buildApiUrl(`/api/playlist?url=${encodeURIComponent(url)}`),
        { timeout: 15000, responseType: "text" }
      );
      return proxyResponse.data;
    }

    if (!isStaticDeployment) {
      throw new Error(
        "This playlist could not be fetched directly. GitHub Pages requires playlist URLs that allow cross-origin requests (CORS)."
      );
    }

    try {
      const publicProxyResponse = await axios.get(
        buildPublicProxyUrl(url),
        { timeout: 15000, responseType: "text" }
      );
      if (
        typeof publicProxyResponse.data === "string" &&
        publicProxyResponse.data.trim()
      ) {
        return publicProxyResponse.data;
      }
    } catch {
      // Preserve the existing user-facing CORS error below.
    }

    throw new Error(
      "This playlist could not be fetched directly or through the public fallback proxy."
    );
  }, [proxyEnabled]);

  const applyLoadedPlaylist = useCallback(
    (rawText, label, sourceUrl) => {
      const parsedChannels = parseM3U(rawText);
      if (!parsedChannels.length) {
        throw new Error("No valid channels were found in this playlist.");
      }

      const detectedEpg = extractPlaylistEpgUrl(rawText);
      setEpgUrl(detectedEpg);
      setChannels(parsedChannels);
      setSelectedChannel(parsedChannels[0]);
      setActivePlaylistName(label);

      if (sourceUrl) {
        const isPreset = CURATED_PLAYLISTS.some((p) => p.url === sourceUrl);
        localStorage.setItem(
          ACTIVE_PLAYLIST_KEY,
          JSON.stringify({
            type: isPreset ? "preset" : "url",
            url: sourceUrl,
            name: label,
          })
        );
      }

      setShowPlaylistModal(false);
    },
    []
  );

  const loadPlaylistUrl = useCallback(
    async (url, label) => {
      try {
        setIsLoading(true);
        setError(null);
        setUploadError("");

        const rawText = await fetchPlaylistTextWithFallback(url);
        const parsed = safeParseUrl(url);
        const resolvedName = label || (parsed ? parsed.hostname : "Custom Playlist");
        applyLoadedPlaylist(rawText, resolvedName, url);
      } catch (err) {
        const errorInfo = getErrorDetails(err);
        setError(errorInfo.message);
        setUploadError(err.message || errorInfo.message);
      } finally {
        setIsLoading(false);
      }
    },
    [fetchPlaylistTextWithFallback, applyLoadedPlaylist]
  );

  useEffect(() => {
    const saved = getSavedActivePlaylist();
    if (saved) {
      loadPlaylistUrl(saved.url, saved.name);
    } else {
      loadPlaylistUrl(CURATED_PLAYLISTS[0].url, CURATED_PLAYLISTS[0].name);
    }
  }, [loadPlaylistUrl]);

  const handleChannelSelect = useCallback((channel) => {
    setSelectedChannel(channel);
  }, []);

  const handleVideoError = useCallback((err) => {
    console.warn("Video playback warning:", err);
  }, []);

  const toggleChannelList = useCallback(() => {
    setIsChannelListVisible((prev) => !prev);
  }, []);

  const showChannelList = useCallback(() => setIsChannelListVisible(true), []);

  const handleNextChannel = useCallback(() => {
    if (!channels.length || !selectedChannel) return;
    const currentIndex = channels.findIndex(
      (ch) => ch.id === selectedChannel.id
    );
    const start = currentIndex >= 0 ? currentIndex : 0;
    const skipInsecure = httpsOnly && !proxyEnabled && isHttpsPage();

    for (let offset = 1; offset <= channels.length; offset++) {
      const candidate = channels[(start + offset) % channels.length];
      if (candidate.id === selectedChannel.id) continue;
      if (skipInsecure && /^http:\/\//i.test((candidate.url || "").trim())) {
        continue;
      }
      if (
        !hiddenChannelIds.has(candidate.id) &&
        !deadChannelIds.has(candidate.id)
      ) {
        setSelectedChannel(candidate);
        return;
      }
    }
    for (let offset = 1; offset <= channels.length; offset++) {
      const candidate = channels[(start + offset) % channels.length];
      if (candidate.id === selectedChannel.id) continue;
      if (skipInsecure && /^http:\/\//i.test((candidate.url || "").trim())) {
        continue;
      }
      if (!hiddenChannelIds.has(candidate.id)) {
        setSelectedChannel(candidate);
        return;
      }
    }
  }, [
    channels,
    selectedChannel,
    hiddenChannelIds,
    deadChannelIds,
    httpsOnly,
    proxyEnabled,
  ]);

  const handlePreviousChannel = useCallback(() => {
    if (!channels.length || !selectedChannel) return;
    const currentIndex = channels.findIndex(
      (ch) => ch.id === selectedChannel.id
    );
    const start = currentIndex >= 0 ? currentIndex : 0;
    const skipInsecure = httpsOnly && !proxyEnabled && isHttpsPage();

    for (let offset = 1; offset <= channels.length; offset++) {
      const candidate =
        channels[(start - offset + channels.length) % channels.length];
      if (candidate.id === selectedChannel.id) continue;
      if (skipInsecure && /^http:\/\//i.test((candidate.url || "").trim())) {
        continue;
      }
      if (
        !hiddenChannelIds.has(candidate.id) &&
        !deadChannelIds.has(candidate.id)
      ) {
        setSelectedChannel(candidate);
        return;
      }
    }
    for (let offset = 1; offset <= channels.length; offset++) {
      const candidate =
        channels[(start - offset + channels.length) % channels.length];
      if (candidate.id === selectedChannel.id) continue;
      if (skipInsecure && /^http:\/\//i.test((candidate.url || "").trim())) {
        continue;
      }
      if (!hiddenChannelIds.has(candidate.id)) {
        setSelectedChannel(candidate);
        return;
      }
    }
  }, [
    channels,
    selectedChannel,
    hiddenChannelIds,
    deadChannelIds,
    httpsOnly,
    proxyEnabled,
  ]);

  const handleRemoveChannel = useCallback(
    (channelToRemove) => {
      setChannels((prev) => prev.filter((ch) => ch.id !== channelToRemove.id));
      if (selectedChannel?.id === channelToRemove.id) {
        const remaining = channels.filter((ch) => ch.id !== channelToRemove.id);
        setSelectedChannel(remaining.length > 0 ? remaining[0] : null);
      }
    },
    [channels, selectedChannel]
  );

  const handleCustomUrlLoad = async (e, urlOverride) => {
    if (e) e.preventDefault();
    const urlToLoad = (urlOverride || customUrl).trim();
    if (!urlToLoad) return;

    setUploadError("");
    try {
      setIsLoading(true);
      const rawText = await fetchPlaylistTextWithFallback(urlToLoad);
      const parsed = safeParseUrl(urlToLoad);
      const resolvedName = parsed ? parsed.hostname : "Custom URL";

      applyLoadedPlaylist(rawText, resolvedName, urlToLoad);

      localStorage.setItem("iptv-custom-url", urlToLoad);
      setPlaylistHistory((prev) => {
        const filtered = prev.filter((u) => u !== urlToLoad);
        return [urlToLoad, ...filtered].slice(0, 10);
      });
    } catch (err) {
      setUploadError(
        "Failed to load playlist: " + (err.message || "Unknown error")
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = async (e) => {
    setUploadError("");
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsLoading(true);
      const text = await file.text();
      applyLoadedPlaylist(
        text,
        file.name.replace(/\.(m3u8?|txt)$/i, ""),
        null
      );
    } catch (err) {
      setUploadError("Failed to parse file: " + (err.message || err));
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasteM3U = (e) => {
    e.preventDefault();
    setUploadError("");
    try {
      applyLoadedPlaylist(pastedM3U, "Pasted Playlist", null);
      setPastedM3U("");
    } catch (err) {
      setUploadError(
        err.message || "No valid #EXTINF channel entries found in pasted text."
      );
    }
  };

  useKeyboardShortcuts({
    onNextChannel: handleNextChannel,
    onPreviousChannel: handlePreviousChannel,
    onToggleChannelList: toggleChannelList,
    onToggleDarkMode: () => setDarkMode((d) => !d),
  });

  useEffect(() => {
    function handleKeyDown(e) {
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "TEXTAREA" ||
        e.target.tagName === "SELECT"
      ) {
        return;
      }
      if (e.key === "?" || (e.shiftKey && e.key === "/")) {
        setShowShortcutModal((prev) => !prev);
      } else if (e.key === "Escape") {
        setShowShortcutModal(false);
        setShowPlaylistModal(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  if (isLoading && channels.length === 0) {
    return (
      <ErrorBoundary>
        <div className="app">
          <LoadingSpinner message="Loading channel directory..." size="large" />
        </div>
      </ErrorBoundary>
    );
  }

  if (error && channels.length === 0) {
    return (
      <ErrorBoundary>
        <div className="app">
          <div className="error-container">
            <h1>Unable to load playlist</h1>
            <p>{error}</p>
            <button
              className="btn-primary"
              onClick={() =>
                loadPlaylistUrl(
                  CURATED_PLAYLISTS[0].url,
                  CURATED_PLAYLISTS[0].name
                )
              }
            >
              Try Again
            </button>
          </div>
        </div>
      </ErrorBoundary>
    );
  }

  const parsedSelectedUrl = selectedChannel
    ? safeParseUrl(selectedChannel.url)
    : null;

  return (
    <ErrorBoundary>
      <div className={`app ${darkMode ? "dark-mode" : ""}`}>
        {/* 3-Zone Top Bar */}
        <header className="app-header">
          <div className="header-brand-zone">
            <button
              className="icon-btn"
              onClick={toggleChannelList}
              title={
                isChannelListVisible
                  ? "Hide channel sidebar (C)"
                  : "Show channel sidebar (C)"
              }
              aria-label="Toggle channel sidebar"
              aria-expanded={isChannelListVisible}
            >
              {isChannelListVisible ? (
                <PanelLeftClose size={18} />
              ) : (
                <PanelLeft size={18} />
              )}
            </button>
            <span className="brand-wordmark">SignalTV</span>
          </div>

          <div className="header-context-zone">
            <span className="playlist-summary">
              {activePlaylistName}
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">
                {channels.length.toLocaleString()} channels
              </span>
            </span>
          </div>

          <div className="header-actions-zone">
            <button
              className="icon-btn"
              onClick={() => setShowShortcutModal(true)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard size={17} />
            </button>
            <button
              className="icon-btn"
              onClick={() => setDarkMode((d) => !d)}
              title={darkMode ? "Switch to Light Mode (D)" : "Switch to Dark Mode (D)"}
              aria-label="Toggle color theme"
            >
              {darkMode ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              className="btn-primary btn-sm"
              onClick={() => setShowPlaylistModal(true)}
            >
              <FolderOpen size={15} />
              <span>Playlists</span>
            </button>
          </div>
        </header>

        <main
          className={`app-main ${
            isChannelListVisible ? "with-sidebar" : "full-width"
          }`}
        >
          {isChannelListVisible && (
            <aside className="sidebar" aria-label="Channel directory">
              <ChannelList
                channels={channels}
                epgUrl={epgUrl}
                selectedChannel={selectedChannel}
                onChannelSelect={handleChannelSelect}
                onClose={() => setIsChannelListVisible(false)}
              />
            </aside>
          )}

          <section className="content">
            <VideoPlayer
              channel={selectedChannel}
              epgUrl={epgUrl}
              onError={handleVideoError}
              onRemoveChannel={handleRemoveChannel}
              onTimeout={handleNextChannel}
              onNextChannel={handleNextChannel}
              onPreviousChannel={handlePreviousChannel}
              channels={channels}
              onChannelSelect={handleChannelSelect}
              onShowChannelList={showChannelList}
              showInspector={showInspector}
              onToggleInspector={() => setShowInspector((v) => !v)}
            />

            {showInspector && selectedChannel && (
              <div className="stream-inspector">
                <div className="inspector-grid">
                  <div>
                    <span className="inspector-label">Channel</span>
                    <span className="inspector-value">
                      {selectedChannel.title}
                    </span>
                  </div>
                  <div>
                    <span className="inspector-label">Category</span>
                    <span className="inspector-value">
                      {selectedChannel.group || "Uncategorized"}
                    </span>
                  </div>
                  <div>
                    <span className="inspector-label">Protocol</span>
                    <span className="inspector-value mono">
                      {parsedSelectedUrl?.protocol?.replace(":", "") || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="inspector-label">Host</span>
                    <span className="inspector-value mono">
                      {parsedSelectedUrl?.hostname || "—"}
                    </span>
                  </div>
                </div>
                <div className="inspector-url-row">
                  <code className="inspector-url">{selectedChannel.url}</code>
                  <button
                    className="btn-secondary btn-sm"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          selectedChannel.url
                        );
                        setCopiedInspectorUrl(true);
                        setTimeout(() => setCopiedInspectorUrl(false), 1800);
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    {copiedInspectorUrl ? (
                      <Check size={13} />
                    ) : (
                      <Copy size={13} />
                    )}
                    <span>{copiedInspectorUrl ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              </div>
            )}

            <ContinueWatching
              onChannelSelect={handleChannelSelect}
              selectedChannel={selectedChannel}
              channels={channels}
            />
          </section>
        </main>

        {/* Playlist Manager Modal */}
        {showPlaylistModal && (
          <div
            className="modal-overlay"
            onClick={() => setShowPlaylistModal(false)}
          >
            <div
              className="modal playlist-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="playlist-modal-title"
            >
              <div className="modal-header">
                <h2 id="playlist-modal-title">Playlists</h2>
                <button
                  className="icon-btn"
                  onClick={() => setShowPlaylistModal(false)}
                  aria-label="Close playlists modal"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="modal-tabs" role="tablist">
                <button
                  role="tab"
                  aria-selected={playlistTab === "presets"}
                  className={`modal-tab ${
                    playlistTab === "presets" ? "active" : ""
                  }`}
                  onClick={() => setPlaylistTab("presets")}
                >
                  Curated Presets
                </button>
                <button
                  role="tab"
                  aria-selected={playlistTab === "url"}
                  className={`modal-tab ${
                    playlistTab === "url" ? "active" : ""
                  }`}
                  onClick={() => setPlaylistTab("url")}
                >
                  <Link size={14} />
                  <span>From URL</span>
                </button>
                <button
                  role="tab"
                  aria-selected={playlistTab === "file"}
                  className={`modal-tab ${
                    playlistTab === "file" ? "active" : ""
                  }`}
                  onClick={() => setPlaylistTab("file")}
                >
                  <FileText size={14} />
                  <span>File / Paste</span>
                </button>
              </div>

              <div className="modal-body">
                {playlistTab === "presets" && (
                  <div className="presets-grid">
                    {CURATED_PLAYLISTS.map((preset) => (
                      <button
                        key={preset.id}
                        className={`preset-card ${
                          activePlaylistName === preset.name ? "active" : ""
                        }`}
                        onClick={() => loadPlaylistUrl(preset.url, preset.name)}
                        disabled={isLoading}
                      >
                        <div className="preset-name">{preset.name}</div>
                        <div className="preset-desc">{preset.desc}</div>
                      </button>
                    ))}
                  </div>
                )}

                {playlistTab === "url" && (
                  <div className="playlist-url-panel">
                    <form onSubmit={handleCustomUrlLoad} className="url-form">
                      <input
                        type="url"
                        placeholder="https://example.com/playlist.m3u"
                        value={customUrl}
                        onChange={(e) => setCustomUrl(e.target.value)}
                        required
                      />
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={isLoading}
                      >
                        {isLoading ? "Loading..." : "Load Playlist"}
                      </button>
                    </form>

                    {playlistHistory.length > 0 && (
                      <div className="saved-urls">
                        <h3>Recent URLs</h3>
                        <ul>
                          {playlistHistory.map((url) => (
                            <li key={url}>
                              <span title={url}>{url}</span>
                              <div className="saved-url-actions">
                                <button
                                  className="btn-secondary btn-sm"
                                  onClick={() => handleCustomUrlLoad(null, url)}
                                >
                                  Load
                                </button>
                                <button
                                  className="icon-btn"
                                  title="Remove from history"
                                  aria-label="Remove URL"
                                  onClick={() =>
                                    setPlaylistHistory((prev) =>
                                      prev.filter((u) => u !== url)
                                    )
                                  }
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {playlistTab === "file" && (
                  <div className="playlist-file-panel">
                    <label className="file-dropzone">
                      <Upload size={20} />
                      <span>Choose an .m3u, .m3u8, or .txt playlist file</span>
                      <input
                        type="file"
                        accept=".m3u,.m3u8,.txt"
                        onChange={handleFileUpload}
                        hidden
                      />
                    </label>

                    <div className="divider-label">or paste M3U contents</div>

                    <form onSubmit={handlePasteM3U} className="paste-form">
                      <textarea
                        rows={5}
                        placeholder={"#EXTM3U\n#EXTINF:-1 group-title=\"News\",Channel Name\nhttps://example.com/stream.m3u8"}
                        value={pastedM3U}
                        onChange={(e) => setPastedM3U(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={!pastedM3U.trim()}
                      >
                        Parse & Load Channels
                      </button>
                    </form>
                  </div>
                )}

                {uploadError && (
                  <div className="modal-error" role="alert">
                    {uploadError}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Keyboard Shortcuts Modal */}
        {showShortcutModal && (
          <div
            className="modal-overlay"
            onClick={() => setShowShortcutModal(false)}
          >
            <div
              className="modal shortcuts-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="shortcuts-modal-title"
            >
              <div className="modal-header">
                <h2 id="shortcuts-modal-title">Keyboard Shortcuts</h2>
                <button
                  className="icon-btn"
                  onClick={() => setShowShortcutModal(false)}
                  aria-label="Close shortcuts modal"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="modal-body">
                <div className="shortcuts-list">
                  <div className="shortcut-row">
                    <span>Play / Pause</span>
                    <kbd>Space</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Previous / Next Channel</span>
                    <span>
                      <kbd>←</kbd> <kbd>→</kbd>
                    </span>
                  </div>
                  <div className="shortcut-row">
                    <span>Volume Up / Down</span>
                    <span>
                      <kbd>↑</kbd> <kbd>↓</kbd>
                    </span>
                  </div>
                  <div className="shortcut-row">
                    <span>Mute / Unmute</span>
                    <kbd>M</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Fullscreen</span>
                    <kbd>F</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Focus Channel Search</span>
                    <kbd>/</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Toggle Channel Sidebar</span>
                    <kbd>C</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Toggle Light / Dark Mode</span>
                    <kbd>D</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Fullscreen Quick Search</span>
                    <span>
                      <kbd>S</kbd> + <kbd>Enter</kbd>
                    </span>
                  </div>
                  <div className="shortcut-row">
                    <span>Fullscreen Channel Guide</span>
                    <span>
                      <kbd>L</kbd> + <kbd>Enter</kbd>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}

function App() {
  return (
    <WatchStateProvider>
      <AppContent />
    </WatchStateProvider>
  );
}

export default App;
