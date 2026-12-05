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
          const channelObj = item.channelData || matchedChannel;
          const logo = channelObj?.logo || matchedChannel?.logo;
          const isCurrent = selectedChannel?.id === item.channelId;
          const showLogo = logo && !failedLogos[item.channelId];

          return (
            <div
              key={item.channelId}
              className={`continue-watching-item ${isCurrent ? "active" : ""}`}
              title={item.channelName}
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
                    alt={item.channelName}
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
                <div className="cw-item-name">{item.channelName}</div>
                <div className="cw-item-meta">
                  {channelObj?.group || "Live"}
                </div>
              </div>

              <button
                className="cw-remove-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  removeFromContinueWatching(item.channelId);
                }}
                title="Remove from history"
                aria-label={`Remove ${item.channelName} from history`}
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
