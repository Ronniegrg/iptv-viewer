import { useState, useEffect, useCallback, useMemo } from "react";
import axios from "axios";
import {
  parseM3U,
  extractPlaylistEpgUrl,
  createChannelSearcher,
  getVisibleChannels,
  filterAndSortChannels,
} from "./utils/m3uParser";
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
  Download,
  Bookmark,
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
const LAST_CHANNEL_KEY = "iptv-last-channel";
const SAVED_PLAYLISTS_KEY = "iptv-saved-playlists";
const MAX_LOCAL_PLAYLIST_CHARS = 1500000;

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
    if (
      parsed &&
      ((typeof parsed.url === "string" && parsed.url.trim()) ||
        (parsed.type === "local" &&
          typeof parsed.rawText === "string" &&
          parsed.rawText.trim()))
    ) {
      return parsed;
    }
  } catch {
    // ignore invalid JSON
  }
  return null;
}

function getSavedLastChannel() {
  try {
    const raw = localStorage.getItem(LAST_CHANNEL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.channelId || parsed.channelUrl)) {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function loadSavedPlaylists() {
  try {
    const raw = localStorage.getItem(SAVED_PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedPlaylists(list) {
  try {
    localStorage.setItem(SAVED_PLAYLISTS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function AppContent() {
  const {
    deadChannelIds,
    hiddenChannelIds,
    proxyEnabled,
    httpsOnly,
    favorites,
    favoriteSet,
    continueWatching,
    replaceFavorites,
    replaceHiddenChannels,
    apiBaseUrl,
    updateApiBaseUrl,
    channelFilters,
    resetChannelFilters,
  } = useWatchState();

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
  const [playlistTab, setPlaylistTab] = useState("presets"); // 'presets' | 'url' | 'file' | 'saved'
  const [customUrl, setCustomUrl] = useState("");
  const [pastedM3U, setPastedM3U] = useState("");
  const [customPlaylistName, setCustomPlaylistName] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [backupNotice, setBackupNotice] = useState("");
  const [savedPlaylists, setSavedPlaylists] = useState(() =>
    loadSavedPlaylists()
  );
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
    if (selectedChannel) {
      try {
        localStorage.setItem(
          LAST_CHANNEL_KEY,
          JSON.stringify({
            channelId: selectedChannel.id,
            channelUrl: selectedChannel.url,
            playlistName: activePlaylistName,
          })
        );
      } catch {
        // Ignore storage errors
      }
    }
  }, [selectedChannel, activePlaylistName]);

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

  const savePlaylistEntry = useCallback((entry) => {
    setSavedPlaylists((prev) => {
      const filtered = prev.filter(
        (item) =>
          !(
            (entry.url && item.url === entry.url) ||
            (item.type === "local" && item.name === entry.name)
          )
      );
      const next = [entry, ...filtered].slice(0, 12);
      persistSavedPlaylists(next);
      return next;
    });
  }, []);

  const applyLoadedPlaylist = useCallback(
    (rawText, label, sourceUrl, options = {}) => {
      const parsedChannels = parseM3U(rawText);
      if (!parsedChannels.length) {
        throw new Error("No valid channels were found in this playlist.");
      }

      const detectedEpg = extractPlaylistEpgUrl(rawText);
      setEpgUrl(detectedEpg);
      setChannels(parsedChannels);
      resetChannelFilters();

      let initialChannel = parsedChannels[0];
      if (options.restoreLastChannel) {
        const last = getSavedLastChannel();
        if (last) {
          const found = parsedChannels.find(
            (ch) =>
              ch.id === last.channelId ||
              (last.channelUrl && ch.url === last.channelUrl)
          );
          if (found) {
            initialChannel = found;
          }
        }
      }
      setSelectedChannel(initialChannel);
      setActivePlaylistName(label);

      if (sourceUrl) {
        const isPreset = CURATED_PLAYLISTS.some((p) => p.url === sourceUrl);
        try {
          localStorage.setItem(
            ACTIVE_PLAYLIST_KEY,
            JSON.stringify({
              type: isPreset ? "preset" : "url",
              url: sourceUrl,
              name: label,
            })
          );
        } catch {
          // Ignore storage error
        }
        if (!isPreset && options.saveToLibrary !== false) {
          savePlaylistEntry({
            id: `url-${Date.now()}`,
            type: "url",
            name: label,
            url: sourceUrl,
            channelCount: parsedChannels.length,
            savedAt: Date.now(),
          });
        }
      } else if (rawText.length <= MAX_LOCAL_PLAYLIST_CHARS) {
        try {
          localStorage.setItem(
            ACTIVE_PLAYLIST_KEY,
            JSON.stringify({
              type: "local",
              name: label,
              rawText,
            })
          );
        } catch {
          // Ignore storage quota error
        }
        if (options.saveToLibrary !== false) {
          savePlaylistEntry({
            id: `local-${Date.now()}`,
            type: "local",
            name: label,
            rawText,
            channelCount: parsedChannels.length,
            savedAt: Date.now(),
          });
        }
      }

      setShowPlaylistModal(false);
    },
    [savePlaylistEntry, resetChannelFilters]
  );

  const loadPlaylistUrl = useCallback(
    async (url, label, options = {}) => {
      try {
        setIsLoading(true);
        setError(null);
        setUploadError("");

        const rawText = await fetchPlaylistTextWithFallback(url);
        const parsed = safeParseUrl(url);
        const resolvedName = label || (parsed ? parsed.hostname : "Custom Playlist");
        applyLoadedPlaylist(rawText, resolvedName, url, options);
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
      if (saved.type === "local" && saved.rawText) {
        try {
          applyLoadedPlaylist(saved.rawText, saved.name || "Saved Playlist", null, {
            restoreLastChannel: true,
            saveToLibrary: false,
          });
          setIsLoading(false);
          return;
        } catch {
          // Fall back to default playlist if saved local playlist is corrupted
        }
      }
      if (saved.url) {
        loadPlaylistUrl(saved.url, saved.name, {
          restoreLastChannel: true,
          saveToLibrary: false,
        });
        return;
      }
    }
    loadPlaylistUrl(CURATED_PLAYLISTS[0].url, CURATED_PLAYLISTS[0].name, {
      restoreLastChannel: true,
      saveToLibrary: false,
    });
  }, [loadPlaylistUrl, applyLoadedPlaylist]);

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

  const applyHttpsFilter = httpsOnly && !proxyEnabled && isHttpsPage();

  const visibleChannels = useMemo(
    () => getVisibleChannels(channels, hiddenChannelIds, applyHttpsFilter),
    [channels, hiddenChannelIds, applyHttpsFilter]
  );

  const fuseSearcher = useMemo(
    () => createChannelSearcher(visibleChannels),
    [visibleChannels]
  );

  const filteredNavigationChannels = useMemo(
    () =>
      filterAndSortChannels({
        visibleChannels,
        fuseSearcher,
        filters: channelFilters,
        favoriteSet,
        continueWatching,
      }),
    [
      visibleChannels,
      fuseSearcher,
      channelFilters,
      favoriteSet,
      continueWatching,
    ]
  );

  const navigationChannels = useMemo(() => {
    if (filteredNavigationChannels.length > 0) {
      return filteredNavigationChannels;
    }
    if (visibleChannels.length > 0) {
      return visibleChannels;
    }
    return channels;
  }, [filteredNavigationChannels, visibleChannels, channels]);

  const handleNextChannel = useCallback(() => {
    if (!navigationChannels.length || !selectedChannel) return;
    const currentIndex = navigationChannels.findIndex(
      (ch) => ch.id === selectedChannel.id
    );
    const start = currentIndex >= 0 ? currentIndex : -1;

    for (let offset = 1; offset <= navigationChannels.length; offset++) {
      const candidate =
        navigationChannels[(start + offset) % navigationChannels.length];
      if (candidate.id === selectedChannel.id) continue;
      if (!deadChannelIds.has(candidate.id)) {
        setSelectedChannel(candidate);
        return;
      }
    }
    for (let offset = 1; offset <= navigationChannels.length; offset++) {
      const candidate =
        navigationChannels[(start + offset) % navigationChannels.length];
      if (candidate.id === selectedChannel.id) continue;
      setSelectedChannel(candidate);
      return;
    }
  }, [navigationChannels, selectedChannel, deadChannelIds]);

  const handlePreviousChannel = useCallback(() => {
    if (!navigationChannels.length || !selectedChannel) return;
    const currentIndex = navigationChannels.findIndex(
      (ch) => ch.id === selectedChannel.id
    );
    const start = currentIndex >= 0 ? currentIndex : 0;

    for (let offset = 1; offset <= navigationChannels.length; offset++) {
      const candidate =
        navigationChannels[
          (start - offset + navigationChannels.length) %
            navigationChannels.length
        ];
      if (candidate.id === selectedChannel.id) continue;
      if (!deadChannelIds.has(candidate.id)) {
        setSelectedChannel(candidate);
        return;
      }
    }
    for (let offset = 1; offset <= navigationChannels.length; offset++) {
      const candidate =
        navigationChannels[
          (start - offset + navigationChannels.length) %
            navigationChannels.length
        ];
      if (candidate.id === selectedChannel.id) continue;
      setSelectedChannel(candidate);
      return;
    }
  }, [navigationChannels, selectedChannel, deadChannelIds]);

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
      const label =
        customPlaylistName.trim() || file.name.replace(/\.(m3u8?|txt)$/i, "");
      applyLoadedPlaylist(text, label, null);
      setCustomPlaylistName("");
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
      const label = customPlaylistName.trim() || "Pasted Playlist";
      applyLoadedPlaylist(pastedM3U, label, null);
      setPastedM3U("");
      setCustomPlaylistName("");
    } catch (err) {
      setUploadError(
        err.message || "No valid #EXTINF channel entries found in pasted text."
      );
    }
  };

  const handleExportBackup = () => {
    setBackupNotice("");
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      favorites,
      hiddenChannelIds: Array.from(hiddenChannelIds),
      playlistHistory,
      savedPlaylists,
      apiBaseUrl,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "signaltv-backup.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setBackupNotice("Backup exported to signaltv-backup.json.");
  };

  const handleImportBackup = async (e) => {
    setBackupNotice("");
    setUploadError("");
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed.favorites)) {
        replaceFavorites(parsed.favorites);
      }
      if (Array.isArray(parsed.hiddenChannelIds)) {
        replaceHiddenChannels(parsed.hiddenChannelIds);
      }
      if (Array.isArray(parsed.playlistHistory)) {
        setPlaylistHistory(parsed.playlistHistory.slice(0, 10));
      }
      if (Array.isArray(parsed.savedPlaylists)) {
        const cleaned = parsed.savedPlaylists.slice(0, 12);
        setSavedPlaylists(cleaned);
        persistSavedPlaylists(cleaned);
      }
      if (typeof parsed.apiBaseUrl === "string") {
        updateApiBaseUrl(parsed.apiBaseUrl);
      }
      setBackupNotice("Backup restored successfully.");
    } catch {
      setUploadError("Invalid backup JSON file.");
    } finally {
      e.target.value = "";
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
                  onClick={() => {
                    setPlaylistTab("presets");
                    setUploadError("");
                    setBackupNotice("");
                  }}
                >
                  Curated Presets
                </button>
                <button
                  role="tab"
                  aria-selected={playlistTab === "url"}
                  className={`modal-tab ${
                    playlistTab === "url" ? "active" : ""
                  }`}
                  onClick={() => {
                    setPlaylistTab("url");
                    setUploadError("");
                    setBackupNotice("");
                  }}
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
                  onClick={() => {
                    setPlaylistTab("file");
                    setUploadError("");
                    setBackupNotice("");
                  }}
                >
                  <FileText size={14} />
                  <span>File / Paste</span>
                </button>
                <button
                  role="tab"
                  aria-selected={playlistTab === "saved"}
                  className={`modal-tab ${
                    playlistTab === "saved" ? "active" : ""
                  }`}
                  onClick={() => {
                    setPlaylistTab("saved");
                    setUploadError("");
                    setBackupNotice("");
                  }}
                >
                  <Bookmark size={14} />
                  <span>Saved &amp; Backup</span>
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
                    <input
                      type="text"
                      className="playlist-name-input"
                      placeholder="Optional playlist name (e.g. Sports Backup)"
                      value={customPlaylistName}
                      onChange={(e) => setCustomPlaylistName(e.target.value)}
                    />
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

                {playlistTab === "saved" && (
                  <div className="saved-backup-panel">
                    <div className="saved-urls">
                      <h3>Saved Custom Playlists</h3>
                      {savedPlaylists.length === 0 ? (
                        <p className="epg-muted">
                          Custom URLs, uploaded files, and pasted playlists you load are saved here automatically.
                        </p>
                      ) : (
                        <ul>
                          {savedPlaylists.map((item) => (
                            <li key={item.id}>
                              <span title={item.url || item.name}>
                                {item.name} ·{" "}
                                {item.channelCount?.toLocaleString() || 0} ch
                              </span>
                              <div className="saved-url-actions">
                                <button
                                  className="btn-secondary btn-sm"
                                  onClick={() => {
                                    if (item.type === "url" && item.url) {
                                      loadPlaylistUrl(item.url, item.name, {
                                        saveToLibrary: false,
                                      });
                                    } else if (item.rawText) {
                                      applyLoadedPlaylist(
                                        item.rawText,
                                        item.name,
                                        null,
                                        { saveToLibrary: false }
                                      );
                                    }
                                  }}
                                >
                                  Load
                                </button>
                                <button
                                  className="icon-btn"
                                  title="Delete saved playlist"
                                  aria-label={`Delete ${item.name}`}
                                  onClick={() =>
                                    setSavedPlaylists((prev) => {
                                      const next = prev.filter(
                                        (p) => p.id !== item.id
                                      );
                                      persistSavedPlaylists(next);
                                      return next;
                                    })
                                  }
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="backup-section">
                      <h3>Settings &amp; Favorites Backup</h3>
                      <p className="epg-muted">
                        Export or restore your favorites ({favorites.length}), hidden channels ({hiddenChannelIds.size}), saved playlists, and proxy URL.
                      </p>
                      <div className="backup-actions">
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={handleExportBackup}
                        >
                          <Download size={14} />
                          <span>Export JSON Backup</span>
                        </button>
                        <label className="btn-secondary btn-sm backup-import-label">
                          <Upload size={14} />
                          <span>Import JSON Backup</span>
                          <input
                            type="file"
                            accept=".json,application/json"
                            onChange={handleImportBackup}
                            hidden
                          />
                        </label>
                      </div>
                      {backupNotice && (
                        <p className="backup-notice">{backupNotice}</p>
                      )}
                    </div>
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
                    <span>Fullscreen (or Double-Click Stage)</span>
                    <kbd>F</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Quick Channel Jump</span>
                    <kbd>G</kbd>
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
