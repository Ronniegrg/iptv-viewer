import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { FixedSizeList as List, FixedSizeGrid as Grid } from "react-window";
import {
  Search,
  X,
  List as ListIcon,
  LayoutGrid,
  Shuffle,
  Tv,
  RotateCcw,
  Lock,
} from "lucide-react";
import {
  createChannelSearcher,
  searchChannels,
  groupChannelsByCategory,
} from "../utils/m3uParser";
import { useWatchState } from "../hooks/useWatchState";
import { buildApiUrl, isHttpsPage } from "../utils/deployment";
import ChannelItem from "./ChannelItem";
import ChannelInfoModal from "./ChannelInfoModal";
import "./ChannelList.css";

const ChannelList = ({
  channels,
  epgUrl,
  selectedChannel,
  onChannelSelect,
  onClose,
  fullscreenOverlay = false,
  initialHighlightedChannelId,
  externalSearchInputRef,
}) => {
  const {
    favoriteSet,
    toggleFavorite,
    continueWatching,
    deadChannelIds,
    hiddenChannelIds,
    resetHiddenChannels,
    proxyEnabled,
    httpsOnly,
    setHttpsOnly,
  } = useWatchState();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedCountry, setSelectedCountry] = useState("all");
  const [selectedLanguage, setSelectedLanguage] = useState("all");
  const [viewMode, setViewMode] = useState("list");
  const [activeTab, setActiveTab] = useState("all"); // 'all' | 'favorites' | 'recent'
  const [modalChannel, setModalChannel] = useState(null);
  const [sortOption, setSortOption] = useState("default");

  const [epgResult, setEpgResult] = useState({
    current: null,
    next: null,
    upcoming: [],
  });
  const [epgLoading, setEpgLoading] = useState(false);
  const [epgError, setEpgError] = useState("");

  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [containerSize, setContainerSize] = useState({
    width: 340,
    height: 520,
  });

  const searchInputRef = useRef(null);
  const listRef = useRef(null);
  const gridRef = useRef(null);
  const containerRef = useRef(null);

  // Measure virtualized list/grid container dynamically
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 80 && rect.height > 100) {
        setContainerSize({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewMode, fullscreenOverlay]);

  // '/' keyboard shortcut focuses the search input
  useEffect(() => {
    if (fullscreenOverlay) return;
    const handleSlashFocus = (e) => {
      if (
        e.key === "/" &&
        !e.shiftKey &&
        e.target.tagName !== "INPUT" &&
        e.target.tagName !== "TEXTAREA" &&
        e.target.tagName !== "SELECT"
      ) {
        e.preventDefault();
        (externalSearchInputRef || searchInputRef).current?.focus();
      }
    };
    window.addEventListener("keydown", handleSlashFocus);
    return () => window.removeEventListener("keydown", handleSlashFocus);
  }, [fullscreenOverlay, externalSearchInputRef]);

  const applyHttpsFilter = httpsOnly && !proxyEnabled && isHttpsPage();

  const visibleChannels = useMemo(
    () =>
      channels.filter((ch) => {
        if (hiddenChannelIds.has(ch.id)) return false;
        if (applyHttpsFilter && /^http:\/\//i.test((ch.url || "").trim())) {
          return false;
        }
        return true;
      }),
    [channels, hiddenChannelIds, applyHttpsFilter]
  );

  const fuseSearcher = useMemo(
    () => createChannelSearcher(visibleChannels),
    [visibleChannels]
  );

  const channelGroups = useMemo(
    () => groupChannelsByCategory(visibleChannels),
    [visibleChannels]
  );

  const categories = useMemo(
    () => Object.keys(channelGroups).sort(),
    [channelGroups]
  );

  const countries = useMemo(() => {
    const counts = new Map();
    visibleChannels.forEach((ch) => {
      if (ch.country) {
        counts.set(ch.country, (counts.get(ch.country) || 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, count]) => ({ name, count }));
  }, [visibleChannels]);

  const languages = useMemo(() => {
    const counts = new Map();
    visibleChannels.forEach((ch) => {
      if (!ch.language) return;
      const parts = ch.language
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      parts.forEach((lang) => {
        counts.set(lang, (counts.get(lang) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, count]) => ({ name, count }));
  }, [visibleChannels]);

  const filteredChannels = useMemo(() => {
    let filtered = searchChannels(visibleChannels, searchQuery, fuseSearcher);

    filtered = filtered.filter(
      (channel) => channel.title && channel.title !== "Undefined"
    );

    if (selectedCategory !== "all") {
      filtered = filtered.filter(
        (channel) => channel.group === selectedCategory
      );
    }

    if (selectedCountry !== "all") {
      filtered = filtered.filter(
        (channel) => channel.country === selectedCountry
      );
    }

    if (selectedLanguage !== "all") {
      filtered = filtered.filter((channel) => {
        if (!channel.language) return false;
        return channel.language
          .split(/[,;]+/)
          .map((s) => s.trim())
          .includes(selectedLanguage);
      });
    }

    if (activeTab === "favorites") {
      filtered = filtered.filter((channel) => favoriteSet.has(channel.id));
    } else if (activeTab === "recent") {
      const byId = new Map(filtered.map((ch) => [ch.id, ch]));
      const byUrl = new Map(filtered.map((ch) => [ch.url, ch]));
      filtered = continueWatching
        .map((item) => byId.get(item.channelId) || byUrl.get(item.channelUrl))
        .filter(Boolean);
    }

    const compareFieldWithEmptyLast = (aVal, bVal, aTitle, bTitle) => {
      const aClean = (aVal || "").trim();
      const bClean = (bVal || "").trim();
      if (!aClean && !bClean) return aTitle.localeCompare(bTitle);
      if (!aClean) return 1;
      if (!bClean) return -1;
      const primary = aClean.localeCompare(bClean);
      return primary !== 0 ? primary : aTitle.localeCompare(bTitle);
    };

    if (sortOption === "title-az") {
      filtered = [...filtered].sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortOption === "title-za") {
      filtered = [...filtered].sort((a, b) => b.title.localeCompare(a.title));
    } else if (sortOption === "group") {
      filtered = [...filtered].sort((a, b) =>
        compareFieldWithEmptyLast(a.group, b.group, a.title, b.title)
      );
    } else if (sortOption === "country") {
      filtered = [...filtered].sort((a, b) =>
        compareFieldWithEmptyLast(a.country, b.country, a.title, b.title)
      );
    } else if (sortOption === "language") {
      filtered = [...filtered].sort((a, b) =>
        compareFieldWithEmptyLast(a.language, b.language, a.title, b.title)
      );
    }

    return filtered;
  }, [
    visibleChannels,
    searchQuery,
    fuseSearcher,
    selectedCategory,
    selectedCountry,
    selectedLanguage,
    activeTab,
    favoriteSet,
    continueWatching,
    sortOption,
  ]);

  const handleChannelClick = useCallback(
    (channel) => {
      onChannelSelect(channel);
      if (window.innerWidth <= 768 && onClose) {
        onClose();
      }
    },
    [onChannelSelect, onClose]
  );

  const handleShuffleChannel = useCallback(() => {
    if (!filteredChannels.length) return;
    const healthyPool = filteredChannels.filter(
      (ch) => ch.id !== selectedChannel?.id && !deadChannelIds.has(ch.id)
    );
    const pool = healthyPool.length > 0 ? healthyPool : filteredChannels;
    const randomChannel = pool[Math.floor(Math.random() * pool.length)];
    if (randomChannel) {
      handleChannelClick(randomChannel);
    }
  }, [filteredChannels, selectedChannel, deadChannelIds, handleChannelClick]);

  // Fetch EPG from cached backend endpoint when modalChannel changes
  useEffect(() => {
    if (!modalChannel) return;
    if (!proxyEnabled) {
      setEpgResult({ current: null, next: null, upcoming: [] });
      setEpgError("");
      setEpgLoading(false);
      return;
    }
    if (!modalChannel.tvgId) {
      setEpgResult({ current: null, next: null, upcoming: [] });
      setEpgError("");
      setEpgLoading(false);
      return;
    }

    let cancelled = false;
    setEpgError("");
    setEpgLoading(true);

    const params = new URLSearchParams({ tvgId: modalChannel.tvgId });
    if (epgUrl) {
      params.set("epgUrl", epgUrl);
    }

    fetch(buildApiUrl(`/api/epg?${params.toString()}`))
      .then((res) => {
        if (!res.ok) throw new Error("EPG request failed");
        return res.json();
      })
      .then((data) => {
        if (!cancelled) {
          setEpgResult({
            current: data.current || null,
            next: data.next || null,
            upcoming: Array.isArray(data.upcoming) ? data.upcoming : [],
          });
          setEpgLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEpgError("Program guide unavailable");
          setEpgLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [modalChannel, epgUrl, proxyEnabled]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [
    searchQuery,
    selectedCategory,
    selectedCountry,
    selectedLanguage,
    activeTab,
    sortOption,
  ]);

  const handleSearchKeyDown = (e) => {
    if (filteredChannels.length === 0) return;
    if (e.key === "ArrowDown") {
      setHighlightedIndex((i) => Math.min(i + 1, filteredChannels.length - 1));
      e.preventDefault();
    } else if (e.key === "ArrowUp") {
      setHighlightedIndex((i) => Math.max(i - 1, 0));
      e.preventDefault();
    } else if (e.key === "Enter") {
      if (filteredChannels[highlightedIndex]) {
        handleChannelClick(filteredChannels[highlightedIndex]);
      }
      e.preventDefault();
    }
  };

  useEffect(() => {
    if (!fullscreenOverlay) return;
    function handleGlobalKeyDown(e) {
      if (document.activeElement === searchInputRef.current) return;
      if (filteredChannels.length === 0) return;
      if (e.key === "ArrowDown") {
        setHighlightedIndex((i) =>
          Math.min(i + 1, filteredChannels.length - 1)
        );
        e.preventDefault();
      } else if (e.key === "ArrowUp") {
        setHighlightedIndex((i) => Math.max(i - 1, 0));
        e.preventDefault();
      } else if (e.key === "Enter") {
        if (filteredChannels[highlightedIndex]) {
          handleChannelClick(filteredChannels[highlightedIndex]);
        }
        e.preventDefault();
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [
    fullscreenOverlay,
    filteredChannels,
    highlightedIndex,
    handleChannelClick,
  ]);

  useEffect(() => {
    if (fullscreenOverlay && initialHighlightedChannelId) {
      const idx = filteredChannels.findIndex(
        (ch) => ch.id === initialHighlightedChannelId
      );
      if (idx !== -1) setHighlightedIndex(idx);
    }
  }, [fullscreenOverlay, initialHighlightedChannelId, filteredChannels]);

  const columnCount = Math.max(
    2,
    Math.floor((containerSize.width - 12) / 162)
  );
  const columnWidth = Math.floor((containerSize.width - 12) / columnCount);
  const rowCount = Math.ceil(filteredChannels.length / columnCount);

  useEffect(() => {
    if (viewMode === "list" && listRef.current) {
      listRef.current.scrollToItem(highlightedIndex, "smart");
    } else if (viewMode === "grid" && gridRef.current) {
      gridRef.current.scrollToItem({
        rowIndex: Math.floor(highlightedIndex / columnCount),
        columnIndex: highlightedIndex % columnCount,
        align: "smart",
      });
    }
  }, [highlightedIndex, viewMode, columnCount]);

  const selectedIndex = useMemo(
    () => filteredChannels.findIndex((ch) => ch.id === selectedChannel?.id),
    [filteredChannels, selectedChannel]
  );

  useEffect(() => {
    if (selectedIndex === -1) return;
    if (viewMode === "list" && listRef.current) {
      listRef.current.scrollToItem(selectedIndex, "smart");
    } else if (viewMode === "grid" && gridRef.current) {
      gridRef.current.scrollToItem({
        rowIndex: Math.floor(selectedIndex / columnCount),
        columnIndex: selectedIndex % columnCount,
        align: "smart",
      });
    }
  }, [selectedIndex, viewMode, columnCount]);

  const favCount = useMemo(
    () => visibleChannels.filter((c) => favoriteSet.has(c.id)).length,
    [visibleChannels, favoriteSet]
  );

  const recentCount = useMemo(() => {
    const visibleIds = new Set(visibleChannels.map((c) => c.id));
    const visibleUrls = new Set(visibleChannels.map((c) => c.url));
    return continueWatching.filter(
      (item) => visibleIds.has(item.channelId) || visibleUrls.has(item.channelUrl)
    ).length;
  }, [visibleChannels, continueWatching]);

  const resetFilters = () => {
    setSearchQuery("");
    setSelectedCategory("all");
    setSelectedCountry("all");
    setSelectedLanguage("all");
    setActiveTab("all");
    setSortOption("default");
  };

  return (
    <div
      className={`channel-list ${fullscreenOverlay ? "is-fullscreen" : ""}`}
    >
      {modalChannel && (
        <ChannelInfoModal
          channel={modalChannel}
          epgLoading={epgLoading}
          epgError={epgError}
          currentProg={epgResult.current}
          nextProg={epgResult.next}
          upcomingProgs={epgResult.upcoming}
          isFavorite={favoriteSet.has(modalChannel.id)}
          onToggleFavorite={() => toggleFavorite(modalChannel.id)}
          onClose={() => setModalChannel(null)}
          onPlay={handleChannelClick}
        />
      )}

      <div className="channel-list-header">
        <div className="channel-list-top">
          <div className="channel-list-heading">
            <h2>Channels</h2>
            <span className="channel-list-count tabular-nums">
              {filteredChannels.length.toLocaleString()}
            </span>
          </div>
          <div className="channel-list-top-actions">
            {!proxyEnabled && isHttpsPage() && (
              <button
                className={`https-filter-btn ${httpsOnly ? "active" : ""}`}
                onClick={() => setHttpsOnly((prev) => !prev)}
                title={
                  httpsOnly
                    ? "Showing HTTPS streams only (click to show all streams)"
                    : "Hide http:// streams blocked on HTTPS pages"
                }
                aria-pressed={httpsOnly}
              >
                <Lock size={12} />
                <span>HTTPS</span>
              </button>
            )}
            {hiddenChannelIds.size > 0 && (
              <button
                className="https-filter-btn tabular-nums"
                onClick={resetHiddenChannels}
                title={`Restore ${hiddenChannelIds.size} hidden channel(s)`}
                aria-label={`Restore ${hiddenChannelIds.size} hidden channels`}
              >
                <RotateCcw size={12} />
                <span>{hiddenChannelIds.size}</span>
              </button>
            )}
            <button
              className="icon-btn"
              onClick={handleShuffleChannel}
              disabled={filteredChannels.length === 0}
              title="Play random channel"
              aria-label="Play random channel"
            >
              <Shuffle size={15} />
            </button>
            <div className="view-toggle" role="group" aria-label="View mode">
              <button
                className={`view-btn ${viewMode === "list" ? "active" : ""}`}
                onClick={() => setViewMode("list")}
                title="List view"
                aria-label="List view"
                aria-pressed={viewMode === "list"}
              >
                <ListIcon size={15} />
              </button>
              <button
                className={`view-btn ${viewMode === "grid" ? "active" : ""}`}
                onClick={() => setViewMode("grid")}
                title="Grid view"
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
              >
                <LayoutGrid size={15} />
              </button>
            </div>
            {onClose && (
              <button
                className="icon-btn mobile-only-close"
                onClick={onClose}
                title="Close channel list"
                aria-label="Close channel list"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="search-box">
          <Search className="search-box-icon" size={15} aria-hidden="true" />
          <input
            type="text"
            placeholder="Search channels (press /)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="search-box-input"
            aria-label="Search channels"
            ref={externalSearchInputRef || searchInputRef}
            onKeyDown={handleSearchKeyDown}
          />
          {searchQuery && (
            <button
              className="search-box-clear"
              onClick={() => setSearchQuery("")}
              title="Clear search"
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="channel-tabs" role="tablist" aria-label="Channel filter">
          <button
            role="tab"
            aria-selected={activeTab === "all"}
            className={`channel-tab ${activeTab === "all" ? "active" : ""}`}
            onClick={() => setActiveTab("all")}
          >
            All{" "}
            <span className="tabular-nums">
              {visibleChannels.length.toLocaleString()}
            </span>
          </button>
          <button
            role="tab"
            aria-selected={activeTab === "favorites"}
            className={`channel-tab ${
              activeTab === "favorites" ? "active" : ""
            }`}
            onClick={() => setActiveTab("favorites")}
          >
            Favorites <span className="tabular-nums">{favCount}</span>
          </button>
          <button
            role="tab"
            aria-selected={activeTab === "recent"}
            className={`channel-tab ${activeTab === "recent" ? "active" : ""}`}
            onClick={() => setActiveTab("recent")}
          >
            Recent <span className="tabular-nums">{recentCount}</span>
          </button>
        </div>

        <div className="filter-selects">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="filter-select"
            aria-label="Filter by category"
          >
            <option value="all">All Categories</option>
            {categories.map((category) => (
              <option key={category} value={category}>
                {category} ({channelGroups[category].length})
              </option>
            ))}
          </select>

          {countries.length > 0 && (
            <select
              value={selectedCountry}
              onChange={(e) => setSelectedCountry(e.target.value)}
              className="filter-select"
              aria-label="Filter by country"
            >
              <option value="all">All Countries</option>
              {countries.map(({ name, count }) => (
                <option key={name} value={name}>
                  {name} ({count})
                </option>
              ))}
            </select>
          )}

          {languages.length > 0 && (
            <select
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              className="filter-select"
              aria-label="Filter by language"
            >
              <option value="all">All Languages</option>
              {languages.map(({ name, count }) => (
                <option key={name} value={name}>
                  {name} ({count})
                </option>
              ))}
            </select>
          )}

          <select
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value)}
            className="filter-select"
            aria-label="Sort channels"
          >
            <option value="default">Default Order</option>
            <option value="title-az">Name (A–Z)</option>
            <option value="title-za">Name (Z–A)</option>
            <option value="group">By Category</option>
            <option value="country">By Country</option>
            <option value="language">By Language</option>
          </select>
        </div>
      </div>

      <div className={`channels-container ${viewMode}`} ref={containerRef}>
        {filteredChannels.length === 0 ? (
          <div className="empty-channels">
            <Tv size={28} className="empty-channels-icon" aria-hidden="true" />
            <h3>No matching channels</h3>
            <p>
              {activeTab === "favorites"
                ? "Star channels in the directory to build your favorites list."
                : activeTab === "recent"
                  ? "Channels you watch will appear here for quick switching."
                  : "Adjust your search query or filters."}
            </p>
            {(searchQuery ||
              selectedCategory !== "all" ||
              selectedCountry !== "all" ||
              selectedLanguage !== "all" ||
              activeTab !== "all" ||
              applyHttpsFilter) && (
              <button
                className="btn-secondary btn-sm"
                onClick={() => {
                  resetFilters();
                  if (applyHttpsFilter) setHttpsOnly(false);
                }}
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : viewMode === "list" ? (
          <List
            ref={listRef}
            height={containerSize.height}
            itemCount={filteredChannels.length}
            itemSize={64}
            width="100%"
            overscanCount={8}
          >
            {({ index, style }) => {
              const channel = filteredChannels[index];
              const isSelected = selectedChannel?.id === channel.id;
              const isHighlighted =
                highlightedIndex > 0 && index === highlightedIndex;

              return (
                <ChannelItem
                  key={channel.id}
                  channel={channel}
                  style={style}
                  viewMode="list"
                  isSelected={isSelected}
                  isHighlighted={isHighlighted}
                  isDead={deadChannelIds.has(channel.id)}
                  isFavorite={favoriteSet.has(channel.id)}
                  onClick={() => handleChannelClick(channel)}
                  onFavorite={() => toggleFavorite(channel.id)}
                  onInfo={() => setModalChannel(channel)}
                />
              );
            }}
          </List>
        ) : (
          <Grid
            ref={gridRef}
            className="virtual-grid"
            columnCount={columnCount}
            columnWidth={columnWidth}
            height={containerSize.height}
            rowCount={rowCount}
            rowHeight={156}
            width={containerSize.width}
            overscanRowCount={3}
          >
            {({ columnIndex, rowIndex, style }) => {
              const idx = rowIndex * columnCount + columnIndex;
              const channel = filteredChannels[idx];
              if (!channel) return null;

              return (
                <div style={{ ...style, padding: 4 }}>
                  <ChannelItem
                    key={channel.id}
                    channel={channel}
                    style={{ width: "100%", height: "100%" }}
                    viewMode="grid"
                    isSelected={selectedChannel?.id === channel.id}
                    isHighlighted={idx === highlightedIndex}
                    isDead={deadChannelIds.has(channel.id)}
                    isFavorite={favoriteSet.has(channel.id)}
                    onClick={() => handleChannelClick(channel)}
                    onFavorite={() => toggleFavorite(channel.id)}
                    onInfo={() => setModalChannel(channel)}
                  />
                </div>
              );
            }}
          </Grid>
        )}
      </div>
    </div>
  );
};

export default ChannelList;
