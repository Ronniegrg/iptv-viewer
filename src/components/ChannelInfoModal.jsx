import { useState } from "react";
import { X, Copy, Check, Play, Tv, Star } from "lucide-react";

function formatTimeRange(startMs, stopMs) {
  if (!startMs || !stopMs) return "";
  const opts = { hour: "numeric", minute: "2-digit" };
  const s = new Date(startMs).toLocaleTimeString([], opts);
  const e = new Date(stopMs).toLocaleTimeString([], opts);
  return `${s} – ${e}`;
}

function getProgressPercent(startMs, stopMs) {
  if (!startMs || !stopMs || stopMs <= startMs) return 0;
  const now = Date.now();
  return Math.max(0, Math.min(100, ((now - startMs) / (stopMs - startMs)) * 100));
}

const ChannelInfoModal = ({
  channel,
  currentProg,
  nextProg,
  upcomingProgs = [],
  epgLoading,
  epgError,
  isFavorite,
  onToggleFavorite,
  onClose,
  onPlay,
}) => {
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  if (!channel) return null;

  const metaParts = [
    channel.group,
    channel.country,
    channel.language,
    channel.radio ? "Radio" : null,
  ].filter(Boolean);

  const handleCopyUrl = async () => {
    if (!channel.url) return;
    try {
      await navigator.clipboard.writeText(channel.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted contexts
    }
  };

  const progressPct = currentProg
    ? getProgressPercent(currentProg.start, currentProg.stop)
    : 0;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="channel-info-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="channel-info-title"
      >
        <div className="channel-info-modal-header">
          <div className="channel-info-modal-identity">
            <div className="channel-info-modal-logo">
              {channel.logo && !imgFailed ? (
                <img
                  src={channel.logo}
                  alt={channel.title}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                />
              ) : (
                <Tv size={22} />
              )}
            </div>
            <div className="channel-info-modal-titles">
              <h2 id="channel-info-title">{channel.title}</h2>
              {metaParts.length > 0 && (
                <p className="channel-info-modal-meta">
                  {metaParts.join(" · ")}
                </p>
              )}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            {onToggleFavorite && (
              <button
                className={`icon-btn ${isFavorite ? "favorited" : ""}`}
                onClick={onToggleFavorite}
                title={isFavorite ? "Remove from favorites" : "Add to favorites"}
                aria-label="Toggle favorite"
                style={{
                  color: isFavorite ? "var(--color-favorite)" : undefined,
                }}
              >
                <Star
                  size={17}
                  fill={isFavorite ? "currentColor" : "none"}
                />
              </button>
            )}
            <button
              className="icon-btn"
              onClick={onClose}
              title="Close"
              aria-label="Close channel info"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="channel-info-modal-body">
          <div className="channel-info-section">
            <span className="section-label">Stream URL</span>
            <div className="stream-url-row">
              <code className="stream-url-code">{channel.url}</code>
              <button
                className="btn-ghost btn-sm"
                onClick={handleCopyUrl}
                title="Copy stream URL"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </div>

          <div className="channel-info-section">
            <span className="section-label">Program Guide</span>
            {epgLoading ? (
              <p className="epg-muted">Loading program guide...</p>
            ) : epgError ? (
              <p className="epg-muted">{epgError}</p>
            ) : currentProg || nextProg ? (
              <div className="epg-list">
                {currentProg && (
                  <div className="epg-item current">
                    <div className="epg-item-top">
                      <span className="epg-time-label">Now</span>
                      <span className="epg-clock tabular-nums">
                        {formatTimeRange(currentProg.start, currentProg.stop)}
                      </span>
                    </div>
                    <div className="epg-prog-title">{currentProg.title}</div>
                    {currentProg.desc && (
                      <div className="epg-prog-desc">{currentProg.desc}</div>
                    )}
                    <div className="epg-progress-track">
                      <div
                        className="epg-progress-fill"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}
                {nextProg && (
                  <div className="epg-item">
                    <div className="epg-item-top">
                      <span className="epg-time-label muted">Up next</span>
                      <span className="epg-clock tabular-nums">
                        {formatTimeRange(nextProg.start, nextProg.stop)}
                      </span>
                    </div>
                    <div className="epg-prog-title">{nextProg.title}</div>
                    {nextProg.desc && (
                      <div className="epg-prog-desc">{nextProg.desc}</div>
                    )}
                  </div>
                )}
                {upcomingProgs.slice(1).map((prog, idx) => (
                  <div key={`${prog.start}-${idx}`} className="epg-item compact">
                    <div className="epg-item-top">
                      <span className="epg-clock tabular-nums">
                        {formatTimeRange(prog.start, prog.stop)}
                      </span>
                      <span className="epg-prog-title">{prog.title}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="epg-muted">
                No program guide entries available for this channel.
              </p>
            )}
          </div>
        </div>

        <div className="channel-info-modal-footer">
          <button className="btn-secondary" onClick={onClose}>
            Close
          </button>
          {onPlay && (
            <button
              className="btn-primary"
              onClick={() => {
                onPlay(channel);
                onClose();
              }}
            >
              <Play size={15} />
              <span>Watch Channel</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default ChannelInfoModal;
