import { useState } from "react";
import { X, Tv, History } from "lucide-react";
import { useContinueWatching } from "../hooks/useContinueWatching";
import "./ContinueWatching.css";

const ContinueWatching = ({ onChannelSelect, selectedChannel, channels }) => {
  const {
    continueWatching,
    removeFromContinueWatching,
    clearContinueWatching,
  } = useContinueWatching();
  const [failedLogos, setFailedLogos] = useState({});

  if (continueWatching.length === 0) {
    return null;
  }

  return (
    <section
      className="continue-watching-section"
      aria-label="Recently watched channels"
    >
      <div className="cw-header">
        <div className="cw-heading">
          <History size={14} aria-hidden="true" />
          <h2>Recently Watched</h2>
          <span className="cw-count tabular-nums">{continueWatching.length}</span>
        </div>
        {clearContinueWatching && (
          <button
            className="cw-clear-btn"
            onClick={clearContinueWatching}
            title="Clear watch history"
          >
            Clear
          </button>
        )}
      </div>

      <div className="continue-watching-list">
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
          const logo = item.channelData?.logo || channelObj?.logo || matchedChannel?.logo;
          const isCurrent =
            selectedChannel?.id === item.channelId ||
            (Boolean(item.channelUrl) &&
              selectedChannel?.url === item.channelUrl);
          const showLogo = logo && !failedLogos[item.channelId];
          const metaText =
            [channelObj?.group, channelObj?.country].filter(Boolean).join(" · ") ||
            "Live";

          return (
            <div
              key={item.channelId}
              className={`continue-watching-item ${isCurrent ? "active" : ""}`}
              title={displayName}
              role="button"
              tabIndex={0}
              onClick={() => channelObj && onChannelSelect(channelObj)}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && channelObj) {
                  e.preventDefault();
                  onChannelSelect(channelObj);
                }
              }}
            >
              <div className="cw-item-logo">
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
                ) : (
                  <Tv size={16} aria-hidden="true" />
                )}
              </div>

              <div className="cw-item-text">
                <div className="cw-item-name">{displayName}</div>
                <div className="cw-item-meta">{metaText}</div>
              </div>

              <button
                className="cw-remove-btn"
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
          );
        })}
      </div>
    </section>
  );
};

export default ContinueWatching;
