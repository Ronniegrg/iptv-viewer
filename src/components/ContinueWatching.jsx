import { useState, useRef, useEffect, useCallback } from "react";
import {
  X,
  History,
  Play,
  Star,
  Radio,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useContinueWatching } from "../hooks/useContinueWatching";
import { useWatchState } from "../hooks/useWatchState";
import "./ContinueWatching.css";

function getChannelMonogram(name) {
  const cleaned = String(name || "")
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim();
  if (!cleaned) return "TV";
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return words[0].slice(0, 2).toUpperCase();
}

function formatRelativeTime(timestamp, now) {
  if (!timestamp || !Number.isFinite(timestamp)) return "";
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString([], {
    month: "short",
    day: "numeric",
  });
}

function isAudioStream(channelObj) {
  if (!channelObj) return false;
  const group = (channelObj.group || "").toLowerCase();
  const url = (channelObj.url || "").toLowerCase();
  return (
    group.includes("radio") ||
    group.includes("music") ||
    group.includes("audio") ||
    /\.(mp3|aac|ogg|opus|flac|m4a)(\?|$)/i.test(url)
  );
}

const ContinueWatching = ({ onChannelSelect, selectedChannel, channels }) => {
  const {
    continueWatching,
    removeFromContinueWatching,
    clearContinueWatching,
  } = useContinueWatching();
  const { favoriteSet, toggleFavorite } = useWatchState();

  const [failedLogos, setFailedLogos] = useState({});
  const [now, setNow] = useState(() => Date.now());
  const [scrollState, setScrollState] = useState({
    canScrollLeft: false,
    canScrollRight: false,
  });

  const railRef = useRef(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const updateScrollState = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const canScrollLeft = el.scrollLeft > 4;
    const canScrollRight = maxScroll - el.scrollLeft > 4;
    setScrollState((prev) =>
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight
        ? prev
        : { canScrollLeft, canScrollRight }
    );
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = railRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(el);
    return () => observer.disconnect();
  }, [continueWatching.length, updateScrollState]);

  const scrollRail = (direction) => {
    const el = railRef.current;
    if (!el) return;
    const step = Math.max(240, Math.floor(el.clientWidth * 0.7));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  if (continueWatching.length === 0) {
    return null;
  }

  const hasOverflow = scrollState.canScrollLeft || scrollState.canScrollRight;

  return (
    <section
      className="continue-watching-section"
      aria-label="Recently watched channels"
    >
      <div className="cw-header">
        <div className="cw-heading">
          <History size={15} className="cw-heading-icon" aria-hidden="true" />
          <h2>Recently Watched</h2>
          <span className="cw-count tabular-nums">
            · {continueWatching.length}{" "}
            {continueWatching.length === 1 ? "channel" : "channels"}
          </span>
        </div>

        <div className="cw-header-actions">
          {hasOverflow && (
            <div className="cw-rail-nav" aria-label="Scroll history rail">
              <button
                type="button"
                className="cw-nav-btn"
                onClick={() => scrollRail(-1)}
                disabled={!scrollState.canScrollLeft}
                aria-label="Scroll left"
                title="Scroll left"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                className="cw-nav-btn"
                onClick={() => scrollRail(1)}
                disabled={!scrollState.canScrollRight}
                aria-label="Scroll right"
                title="Scroll right"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
          {clearContinueWatching && (
            <button
              type="button"
              className="cw-clear-btn"
              onClick={clearContinueWatching}
              title="Clear watch history"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="cw-rail-wrap">
        {scrollState.canScrollLeft && (
          <div className="cw-fade cw-fade-left" aria-hidden="true" />
        )}

        <div
          className="continue-watching-list"
          ref={railRef}
          onScroll={updateScrollState}
        >
          {continueWatching.map((item) => {
            const matchedChannel = channels?.find(
              (ch) =>
                ch.id === item.channelId ||
                (item.channelUrl && ch.url === item.channelUrl)
            );
            const channelObj = item.channelData
              ? matchedChannel
                ? { ...matchedChannel, ...item.channelData }
                : item.channelData
              : matchedChannel ||
                (item.channelUrl
                  ? {
                      id: item.channelId,
                      url: item.channelUrl,
                      title: item.channelName || "Unknown Channel",
                      name: item.channelName || "Unknown Channel",
                    }
                  : null);

            const displayName =
              item.channelName ||
              channelObj?.name ||
              channelObj?.title ||
              "Unknown Channel";
            const logo =
              item.channelData?.logo ||
              channelObj?.logo ||
              matchedChannel?.logo;
            const isCurrent =
              selectedChannel?.id === item.channelId ||
              (Boolean(item.channelUrl) &&
                selectedChannel?.url === item.channelUrl);
            const showLogo = logo && !failedLogos[item.channelId];
            const audioOnly = isAudioStream(channelObj);

            const favoriteKey = matchedChannel?.id || channelObj?.id || item.channelId;
            const isFavorite = favoriteSet.has(favoriteKey);

            const categoryLabel =
              [channelObj?.group, channelObj?.country]
                .filter(Boolean)
                .join(" · ") || (audioOnly ? "Radio" : "Live TV");
            const relativeTime = formatRelativeTime(item.timestamp, now);

            return (
              <div
                key={item.channelId}
                className={`continue-watching-item ${isCurrent ? "active" : ""}`}
                title={displayName}
                role="button"
                tabIndex={0}
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => channelObj && onChannelSelect(channelObj)}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && channelObj) {
                    e.preventDefault();
                    onChannelSelect(channelObj);
                  }
                }}
              >
                <div className="cw-item-emblem">
                  {showLogo ? (
                    <img
                      src={logo}
                      alt={displayName}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedLogos((prev) => ({
                          ...prev,
                          [item.channelId]: true,
                        }))
                      }
                    />
                  ) : audioOnly ? (
                    <Radio
                      size={18}
                      className="cw-emblem-fallback-icon"
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="cw-emblem-monogram" aria-hidden="true">
                      {getChannelMonogram(displayName)}
                    </span>
                  )}

                  {!isCurrent && (
                    <div className="cw-emblem-overlay" aria-hidden="true">
                      <Play size={14} fill="currentColor" />
                    </div>
                  )}
                </div>

                <div className="cw-item-text">
                  <div className="cw-item-name">{displayName}</div>
                  <div className="cw-item-meta">
                    {isCurrent ? (
                      <>
                        <span className="cw-meta-playing">Playing</span>
                        <span aria-hidden="true"> · </span>
                        <span>{categoryLabel}</span>
                      </>
                    ) : (
                      <>
                        <span>{categoryLabel}</span>
                        {relativeTime && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="tabular-nums">{relativeTime}</span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="cw-item-actions">
                  <button
                    type="button"
                    className={`cw-action-btn cw-fav-btn ${
                      isFavorite ? "favorited" : ""
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(favoriteKey);
                    }}
                    title={
                      isFavorite ? "Remove from favorites" : "Add to favorites"
                    }
                    aria-label={
                      isFavorite
                        ? `Remove ${displayName} from favorites`
                        : `Add ${displayName} to favorites`
                    }
                    aria-pressed={isFavorite}
                  >
                    <Star
                      size={13}
                      fill={isFavorite ? "currentColor" : "none"}
                    />
                  </button>

                  <button
                    type="button"
                    className="cw-action-btn cw-remove-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeFromContinueWatching(item.channelId);
                    }}
                    title="Remove from history"
                    aria-label={`Remove ${displayName} from history`}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {scrollState.canScrollRight && (
          <div className="cw-fade cw-fade-right" aria-hidden="true" />
        )}
      </div>
    </section>
  );
};

export default ContinueWatching;
