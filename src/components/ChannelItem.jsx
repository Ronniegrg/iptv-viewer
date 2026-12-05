import { useState, memo } from "react";
import { Star, Info, Play, Tv } from "lucide-react";

const ChannelItem = memo(
  ({
    channel,
    isSelected,
    isHighlighted,
    isDead,
    onClick,
    onFavorite,
    onInfo,
    isFavorite,
    style,
    viewMode = "list",
    itemRef,
  }) => {
    const [imgFailed, setImgFailed] = useState(false);

    const metaParts = [
      channel.group,
      channel.country,
      channel.language,
      channel.radio ? "Radio" : null,
      isDead ? "Unavailable" : null,
    ].filter(Boolean);

    const initials = (channel.title || "TV")
      .replace(/[^a-zA-Z0-9\s]/g, "")
      .trim()
      .slice(0, 2)
      .toUpperCase();

    return (
      <div
        ref={itemRef}
        style={style}
        className={`channel-row ${viewMode} ${isSelected ? "selected" : ""} ${
          isHighlighted ? "highlighted" : ""
        } ${isDead ? "is-dead" : ""}`}
        onClick={onClick}
        tabIndex={0}
        role="button"
        aria-pressed={isSelected}
        aria-label={`Select channel ${channel.title}`}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onClick();
          }
        }}
      >
        <div className="channel-row-logo">
          {channel.logo && !imgFailed ? (
            <img
              src={channel.logo}
              alt={channel.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <span className="channel-row-monogram" aria-hidden="true">
              {initials || <Tv size={16} />}
            </span>
          )}
          {isSelected && (
            <span className="channel-row-playing-indicator" aria-hidden="true">
              <Play size={10} fill="currentColor" />
            </span>
          )}
        </div>

        <div className="channel-row-body">
          <div className="channel-row-title" title={channel.title}>
            {channel.title}
          </div>
          {metaParts.length > 0 && (
            <div className="channel-row-meta" title={metaParts.join(" · ")}>
              {metaParts.join(" · ")}
            </div>
          )}
        </div>

        <div className="channel-row-actions">
          <button
            className={`channel-action-btn ${isFavorite ? "favorited" : ""}`}
            title={isFavorite ? "Remove from favorites" : "Add to favorites"}
            aria-label={
              isFavorite
                ? `Remove ${channel.title} from favorites`
                : `Add ${channel.title} to favorites`
            }
            onClick={(e) => {
              e.stopPropagation();
              onFavorite();
            }}
          >
            <Star size={14} fill={isFavorite ? "currentColor" : "none"} />
          </button>
          <button
            className="channel-action-btn"
            onClick={(e) => {
              e.stopPropagation();
              onInfo();
            }}
            title="Channel details"
            aria-label={`Show info for channel ${channel.title}`}
          >
            <Info size={14} />
          </button>
        </div>
      </div>
    );
  }
);

ChannelItem.displayName = "ChannelItem";

export default ChannelItem;
