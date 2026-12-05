import React, {
  useReducer,
  useEffect,
  useCallback,
  useRef,
  useState,
} from "react";
import ReactPlayer from "react-player";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  PictureInPicture2,
  Scaling,
  Info,
  Copy,
  Check,
  Tv,
  AlertCircle,
  RefreshCw,
  Search,
  ListVideo,
  X,
  EyeOff,
  Repeat,
  Lock,
  Radio,
} from "lucide-react";
import "./VideoPlayer.css";
import ChannelList from "./ChannelList";
import { getErrorDetails } from "../utils/errorHandler";
import { useContinueWatching } from "../hooks/useContinueWatching";
import { useWatchState } from "../hooks/useWatchState";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import {
  buildApiUrl,
  buildPublicProxyUrl,
  isHttpsPage,
  isStaticDeployment,
  upgradeHttpToHttpsIfEligible,
} from "../utils/deployment";

const initialState = {
  isLoading: true,
  hasError: false,
  isPlaying: false,
  errorDetails: null,
  retryCount: 0,
};

function playerReducer(state, action) {
  switch (action.type) {
    case "RESET":
      return { ...initialState };
    case "SET_LOADING":
      return {
        ...state,
        isLoading: true,
        hasError: false,
        isPlaying: true,
        errorDetails: null,
      };
    case "SET_PLAYING":
      return {
        ...state,
        isLoading: false,
        hasError: false,
        isPlaying: true,
      };
    case "SET_PAUSED":
      return {
        ...state,
        isPlaying: false,
      };
    case "SET_RESUMED":
      return {
        ...state,
        isPlaying: true,
      };
    case "SET_BUFFERING":
      return { ...state, isLoading: true };
    case "SET_BUFFER_END":
      return { ...state, isLoading: false, isPlaying: true };
    case "SET_ERROR":
      return {
        ...state,
        isLoading: false,
        isPlaying: false,
        hasError: true,
        errorDetails: action.payload,
      };
    case "RETRY":
      return {
        ...state,
        isLoading: true,
        hasError: false,
        isPlaying: true,
        errorDetails: null,
        retryCount: state.retryCount + 1,
      };
    default:
      return state;
  }
}

const isEmbedPlatform = (url) => {
  if (!url) return false;
  return /(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|dailymotion\.com|soundcloud\.com|facebook\.com|streamable\.com|wistia\.com|mixcloud\.com)/i.test(
    url
  );
};

const isAudioOnlyChannel = (channel) => {
  if (!channel) return false;
  if (channel.radio) return true;
  return /\.(mp3|aac|wav|m4a|ogg|opus)(\?|#|$)/i.test(channel.url || "");
};

const canPlayDirectWithoutProxy = (url) => {
  if (!url) return false;
  const trimmed = url.trim();
  if (!isHttpsPage()) return true;
  if (/^https:\/\//i.test(trimmed)) return true;
  return Boolean(upgradeHttpToHttpsIfEligible(trimmed));
};

const formatShortClock = (ms) => {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
};

const validateChannel = (channel) => {
  if (!channel) return { valid: false, reason: "No channel provided" };
  if (!channel.url) return { valid: false, reason: "No URL provided" };
  const url = channel.url.trim();
  if (!url) return { valid: false, reason: "Empty URL" };
  try {
    const urlObj = new URL(url);
    const supportedProtocols = ["http:", "https:", "rtmp:", "rtmps:"];
    if (!supportedProtocols.includes(urlObj.protocol)) {
      return {
        valid: false,
        reason: `Unsupported protocol: ${urlObj.protocol}`,
      };
    }
    return { valid: true, reason: "URL appears valid" };
  } catch {
    return { valid: false, reason: "Invalid URL format" };
  }
};

const VideoPlayer = ({
  channel,
  epgUrl,
  onError,
  onTimeout,
  onNextChannel,
  onPreviousChannel,
  channels = [],
  onChannelSelect,
  onShowChannelList,
  showInspector,
  onToggleInspector,
}) => {
  const [state, dispatch] = useReducer(playerReducer, initialState);
  const { addToContinueWatching, updateLastPosition } = useContinueWatching();
  const {
    markChannelDead,
    markChannelAlive,
    hideChannel,
    proxyEnabled,
    httpsOnly,
    setHttpsOnly,
    apiBaseUrl,
    updateApiBaseUrl,
  } = useWatchState();

  const videoRef = useRef(null);
  const videoWrapperRef = useRef(null);
  const timeoutRef = useRef(null);
  const controlsHideTimerRef = useRef(null);
  const searchInputRef = useRef(null);
  const searchItemRefs = useRef([]);
  const channelListSearchInputRef = useRef(null);
  const bufferRef = useRef("");
  const hlsCleanupRef = useRef(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [fitMode, setFitMode] = useState("contain"); // 'contain' | 'cover'
  const [controlsVisible, setControlsVisible] = useState(true);
  const [hlsLevels, setHlsLevels] = useState([]);
  const [selectedLevel, setSelectedLevel] = useState(-1);
  const [audioTracks, setAudioTracks] = useState([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState(0);
  const [subtitleTracks, setSubtitleTracks] = useState([]);
  const [selectedSubtitleTrack, setSelectedSubtitleTrack] = useState(-1);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [proxyInput, setProxyInput] = useState(apiBaseUrl || "");
  const [proxyInputError, setProxyInputError] = useState("");
  const [usePublicProxy, setUsePublicProxy] = useState(false);
  const [liveEpg, setLiveEpg] = useState(null);
  const [autoSkip, setAutoSkip] = useState(() => {
    try {
      const stored = localStorage.getItem("iptv-auto-skip");
      return stored === null ? true : stored === "true";
    } catch {
      return true;
    }
  });
  const [errorCountdown, setErrorCountdown] = useState(5);

  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchValue, setSearchValue] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [showChannelListOverlay, setShowChannelListOverlay] = useState(false);
  const [showChannelInfoOverlay, setShowChannelInfoOverlay] = useState(false);
  const channelInfoTimeoutRef = useRef(null);

  const effectiveUsePublicProxy =
    isStaticDeployment &&
    !proxyEnabled &&
    Boolean(channel?.url) &&
    !isEmbedPlatform(channel?.url) &&
    (usePublicProxy || !canPlayDirectWithoutProxy(channel?.url));

  const nudgeToBuffered = useCallback(() => {
    const internal = videoRef.current?.getInternalPlayer();
    if (!internal || !internal.buffered || internal.buffered.length === 0) {
      return false;
    }
    const ct = internal.currentTime || 0;
    for (let i = 0; i < internal.buffered.length; i++) {
      const start = internal.buffered.start(i);
      const end = internal.buffered.end(i);
      if (ct < start - 0.05 && end - start > 0.2) {
        internal.currentTime = start + 0.05;
        internal.play?.().catch(() => {});
        return true;
      }
      if (
        ct >= start &&
        ct <= end &&
        end - ct < 0.25 &&
        i + 1 < internal.buffered.length
      ) {
        const nextStart = internal.buffered.start(i + 1);
        if (nextStart - ct < 8) {
          internal.currentTime = nextStart + 0.05;
          internal.play?.().catch(() => {});
          return true;
        }
      }
    }
    return false;
  }, []);

  const handleError = useCallback(
    (error, data, hlsInstance, hlsGlobal) => {
      if (error?.name === "NotAllowedError") {
        setIsMuted(true);
        const internal = videoRef.current?.getInternalPlayer();
        if (internal && typeof internal.play === "function") {
          internal.muted = true;
          internal.play().catch(() => {});
        }
        return;
      }

      if (error === "hlsError" && data) {
        if (!data.fatal) {
          if (
            data.details === "bufferStalledError" ||
            data.details === "bufferNudgeOnStall" ||
            data.details === "bufferSeekOverHole"
          ) {
            nudgeToBuffered();
          }
          return;
        }
        if (
          hlsInstance &&
          hlsGlobal &&
          data.type === hlsGlobal.ErrorTypes?.MEDIA_ERROR
        ) {
          hlsInstance.recoverMediaError();
          return;
        }
      }

      const normalizedError =
        error === "hlsError" && data
          ? {
              message: `HLS ${data.type || "stream"} error: ${
                data.details || "manifest or segment failed to load"
              }${data.response?.code ? ` (HTTP ${data.response.code})` : ""}`,
              code: data.details || data.type || "HLS_ERROR",
              type: data.type || "STREAM_ERROR",
            }
          : typeof error === "string"
            ? { message: error, code: error, type: "STREAM_ERROR" }
            : {
                message: error?.message || "Stream playback error",
                code: error?.code || error?.name || "STREAM_ERROR",
                type: error?.type || "STREAM_ERROR",
              };

      console.warn("Video player warning:", normalizedError.message, {
        url: channel?.url,
        code: normalizedError.code,
        type: normalizedError.type,
      });

      if (
        isStaticDeployment &&
        !proxyEnabled &&
        !effectiveUsePublicProxy &&
        channel?.url &&
        !isEmbedPlatform(channel.url)
      ) {
        setUsePublicProxy(true);
        dispatch({ type: "RETRY" });
        return;
      }

      const baseErrorInfo = getErrorDetails(normalizedError);
      let errorInfo = baseErrorInfo;

      if (!proxyEnabled && channel?.url) {
        const isHttpOnHttps =
          isHttpsPage() && /^http:\/\//i.test(channel.url.trim());

        if (isHttpOnHttps) {
          const triedUpgrade = Boolean(
            upgradeHttpToHttpsIfEligible(channel.url)
          );
          errorInfo = {
            ...baseErrorInfo,
            type: "MIXED_CONTENT",
            title: "Blocked on HTTPS (Mixed Content)",
            message: triedUpgrade
              ? "This http:// stream could not be upgraded to HTTPS or proxied, and browsers block plain http:// streams on HTTPS sites like GitHub Pages."
              : "This channel uses an insecure http:// stream URL, which browsers block on HTTPS sites such as GitHub Pages.",
            suggestion:
              "Filter to HTTPS-only streams or connect a proxy server below to play http:// channels.",
          };
        } else if (
          normalizedError.type === "networkError" ||
          baseErrorInfo.type === "NETWORK_ERROR"
        ) {
          errorInfo = {
            ...baseErrorInfo,
            type: "CORS_BLOCKED",
            title: "Blocked by CORS or Unavailable",
            message:
              "GitHub Pages cannot load this stream directly because the broadcaster does not allow cross-origin (CORS) requests or the stream is offline.",
            suggestion:
              "Streams without CORS headers require the Express stream proxy (included when running server.ts or connected below).",
          };
        }
      }

      dispatch({
        type: "SET_ERROR",
        payload: {
          ...errorInfo,
          url: channel?.url,
          timestamp: new Date().toISOString(),
          originalError: normalizedError,
        },
      });

      if (channel?.id) {
        markChannelDead(channel.id);
      }

      if (onError) {
        onError(normalizedError);
      }
    },
    [
      channel,
      onError,
      markChannelDead,
      nudgeToBuffered,
      proxyEnabled,
      effectiveUsePublicProxy,
    ]
  );

  // Reset player state when channel changes
  useEffect(() => {
    hlsCleanupRef.current?.();
    hlsCleanupRef.current = null;
    setLogoFailed(false);
    setHlsLevels([]);
    setSelectedLevel(-1);
    setAudioTracks([]);
    setSelectedAudioTrack(0);
    setSubtitleTracks([]);
    setSelectedSubtitleTrack(-1);
    setErrorCountdown(5);
    setUsePublicProxy(false);

    if (channel) {
      const validation = validateChannel(channel);
      if (!validation.valid) {
        handleError({
          message: validation.reason,
          code: "VALIDATION_ERROR",
          type: "VALIDATION_ERROR",
        });
        return;
      }
      if (
        !proxyEnabled &&
        !isStaticDeployment &&
        isHttpsPage() &&
        /^http:\/\//i.test(channel.url.trim()) &&
        !upgradeHttpToHttpsIfEligible(channel.url)
      ) {
        handleError({
          message: "Mixed content blocked on HTTPS",
          code: "MIXED_CONTENT",
          type: "MIXED_CONTENT",
        });
        return;
      }
      dispatch({ type: "SET_LOADING" });
    }

    return () => {
      hlsCleanupRef.current?.();
      hlsCleanupRef.current = null;
    };
  }, [channel, handleError, proxyEnabled]);

  // Fetch live Now-Playing EPG program for the active channel when proxy is available
  useEffect(() => {
    if (!channel?.tvgId || !proxyEnabled) {
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams({ tvgId: channel.tvgId });
    if (epgUrl) {
      params.set("epgUrl", epgUrl);
    }

    fetch(buildApiUrl(`/api/epg?${params.toString()}`))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) {
          setLiveEpg(data?.current ? data : null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLiveEpg(null);
        }
      });

    return () => {
      cancelled = true;
      setLiveEpg(null);
    };
  }, [channel?.tvgId, epgUrl, proxyEnabled]);

  const syncHlsTracks = useCallback((hls) => {
    if (!hls) return;

    if (Array.isArray(hls.levels) && hls.levels.length > 0) {
      const levels = hls.levels.map((lvl, idx) => ({
        index: idx,
        height: lvl.height,
        bitrate: lvl.bitrate,
        label: lvl.height
          ? `${lvl.height}p`
          : `${Math.round((lvl.bitrate || 0) / 1000)}k`,
      }));
      setHlsLevels(levels);
      setSelectedLevel(hls.currentLevel ?? -1);
    } else {
      setHlsLevels([]);
    }

    if (Array.isArray(hls.audioTracks) && hls.audioTracks.length > 0) {
      if (hls.audioTrack === -1) {
        hls.audioTrack = 0;
      }
      setAudioTracks(
        hls.audioTracks.map((track, idx) => ({
          index: idx,
          label: track.name || track.lang || `Audio ${idx + 1}`,
        }))
      );
      setSelectedAudioTrack(
        typeof hls.audioTrack === "number" && hls.audioTrack >= 0
          ? hls.audioTrack
          : 0
      );
    } else {
      setAudioTracks([]);
    }

    if (Array.isArray(hls.subtitleTracks) && hls.subtitleTracks.length > 0) {
      setSubtitleTracks(
        hls.subtitleTracks.map((track, idx) => ({
          index: idx,
          label: track.name || track.lang || `CC ${idx + 1}`,
        }))
      );
      setSelectedSubtitleTrack(
        typeof hls.subtitleTrack === "number" ? hls.subtitleTrack : -1
      );
    } else {
      setSubtitleTracks([]);
    }
  }, []);

  const handleReady = useCallback(() => {
    dispatch({ type: "SET_PLAYING" });
    if (channel?.id) {
      markChannelAlive(channel.id);
    }
    const hls = videoRef.current?.getInternalPlayer("hls");
    if (hls) {
      syncHlsTracks(hls);
      hlsCleanupRef.current?.();
      if (typeof hls.on === "function" && typeof hls.off === "function") {
        const onTracksUpdated = () => syncHlsTracks(hls);
        hls.on("hlsLevelsUpdated", onTracksUpdated);
        hls.on("hlsAudioTracksUpdated", onTracksUpdated);
        hls.on("hlsSubtitleTracksUpdated", onTracksUpdated);
        hlsCleanupRef.current = () => {
          hls.off("hlsLevelsUpdated", onTracksUpdated);
          hls.off("hlsAudioTracksUpdated", onTracksUpdated);
          hls.off("hlsSubtitleTracksUpdated", onTracksUpdated);
        };
      }
    } else {
      setHlsLevels([]);
      setAudioTracks([]);
      setSubtitleTracks([]);
    }
  }, [channel, markChannelAlive, syncHlsTracks]);

  const handleQualityChange = (levelIndex) => {
    const idx = Number(levelIndex);
    setSelectedLevel(idx);
    const hls = videoRef.current?.getInternalPlayer("hls");
    if (hls) {
      hls.currentLevel = idx;
    }
  };

  const handleAudioTrackChange = (trackIndex) => {
    const idx = Number(trackIndex);
    setSelectedAudioTrack(idx);
    const hls = videoRef.current?.getInternalPlayer("hls");
    if (hls) {
      hls.audioTrack = idx;
    }
  };

  const handleSubtitleTrackChange = (trackIndex) => {
    const idx = Number(trackIndex);
    setSelectedSubtitleTrack(idx);
    const hls = videoRef.current?.getInternalPlayer("hls");
    if (hls) {
      hls.subtitleTrack = idx;
      hls.subtitleDisplay = idx >= 0;
    }
  };

  const handleBuffer = useCallback(() => {
    dispatch({ type: "SET_BUFFERING" });
  }, []);

  const handleBufferEnd = useCallback(() => {
    dispatch({ type: "SET_BUFFER_END" });
  }, []);

  // Auto-hide controls after 3s of inactivity while playing
  const scheduleControlsHide = useCallback(() => {
    if (controlsHideTimerRef.current) {
      clearTimeout(controlsHideTimerRef.current);
      controlsHideTimerRef.current = null;
    }
    if (
      state.isPlaying &&
      !state.hasError &&
      !showSearchBar &&
      !showChannelListOverlay
    ) {
      controlsHideTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  }, [state.isPlaying, state.hasError, showSearchBar, showChannelListOverlay]);

  const bumpControlsVisibility = useCallback(() => {
    setControlsVisible(true);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  useEffect(() => {
    scheduleControlsHide();
    return () => {
      if (controlsHideTimerRef.current) {
        clearTimeout(controlsHideTimerRef.current);
        controlsHideTimerRef.current = null;
      }
    };
  }, [scheduleControlsHide, isFullscreen]);

  // Watchdog to unstick streams paused on A/V PTS offset or initial buffer holes
  useEffect(() => {
    if (!channel || !state.isPlaying || state.hasError) return;
    const intervalId = setInterval(() => {
      const internal = videoRef.current?.getInternalPlayer();
      if (!internal) return;
      if (internal.readyState <= 2) {
        nudgeToBuffered();
      }
      if (internal.paused && internal.readyState >= 2) {
        internal.play?.().catch(() => {});
      }
    }, 1500);
    return () => clearInterval(intervalId);
  }, [channel, state.isPlaying, state.hasError, nudgeToBuffered]);

  // Persist auto-skip preference
  useEffect(() => {
    try {
      localStorage.setItem("iptv-auto-skip", String(autoSkip));
    } catch {
      // Ignore storage failures
    }
  }, [autoSkip]);

  const handleToggleAutoSkip = useCallback(() => {
    setErrorCountdown(5);
    setAutoSkip((prev) => !prev);
  }, []);

  // Stream loading timeout (15s)
  useEffect(() => {
    if (channel && state.isLoading && !state.hasError) {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => {
        if (channel?.id) {
          markChannelDead(channel.id);
        }
        if (autoSkip) {
          if (onTimeout) {
            onTimeout();
          }
        } else {
          dispatch({
            type: "SET_ERROR",
            payload: {
              type: "TIMEOUT_ERROR",
              title: "Connection Timed Out",
              message: "The stream did not respond within 15 seconds.",
              suggestion:
                "Auto-skip is off. Click Retry, choose Next Channel, or turn Auto-Skip back on.",
              url: channel?.url,
              timestamp: new Date().toISOString(),
            },
          });
        }
      }, 15000);
    }
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [
    channel,
    state.isLoading,
    state.hasError,
    autoSkip,
    onTimeout,
    markChannelDead,
  ]);

  // Error auto-advance countdown (5s) when Auto-Skip is enabled
  useEffect(() => {
    if (!state.hasError || !autoSkip) {
      return;
    }

    let remaining = 5;
    const initTimer = setTimeout(() => {
      setErrorCountdown(remaining);
    }, 0);

    const intervalId = setInterval(() => {
      remaining -= 1;
      setErrorCountdown(Math.max(0, remaining));
      if (remaining <= 0) {
        clearInterval(intervalId);
        if (onTimeout) {
          onTimeout();
        }
      }
    }, 1000);

    return () => {
      clearTimeout(initTimer);
      clearInterval(intervalId);
    };
  }, [state.hasError, autoSkip, onTimeout, channel]);

  // Track fullscreen state
  useEffect(() => {
    const handleFullscreenChange = () => {
      const fsElement =
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement;
      setIsFullscreen(!!fsElement);
      setControlsVisible(true);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
    document.addEventListener("MSFullscreenChange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener(
        "webkitfullscreenchange",
        handleFullscreenChange
      );
      document.removeEventListener(
        "mozfullscreenchange",
        handleFullscreenChange
      );
      document.removeEventListener(
        "MSFullscreenChange",
        handleFullscreenChange
      );
    };
  }, []);

  // Channel info toast when switching in fullscreen
  useEffect(() => {
    if (channel) {
      setShowChannelInfoOverlay(true);
      if (channelInfoTimeoutRef.current) {
        clearTimeout(channelInfoTimeoutRef.current);
      }
      channelInfoTimeoutRef.current = setTimeout(() => {
        setShowChannelInfoOverlay(false);
      }, 4000);
    }
    return () => {
      if (channelInfoTimeoutRef.current) {
        clearTimeout(channelInfoTimeoutRef.current);
      }
    };
  }, [channel]);

  // Search overlay filtering
  useEffect(() => {
    if (showSearchBar && searchValue.trim()) {
      const q = searchValue.toLowerCase();
      const filtered = channels
        .filter((ch) => ch.title.toLowerCase().includes(q))
        .slice(0, 30);
      setSearchResults(filtered);
      setHighlightedIndex(0);
    } else {
      setSearchResults([]);
      setHighlightedIndex(0);
    }
  }, [searchValue, showSearchBar, channels]);

  useEffect(() => {
    if (showSearchBar && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [showSearchBar]);

  useEffect(() => {
    if (showSearchBar && searchItemRefs.current[highlightedIndex]) {
      searchItemRefs.current[highlightedIndex].scrollIntoView({
        block: "nearest",
      });
    }
  }, [highlightedIndex, showSearchBar, searchResults]);

  useEffect(() => {
    if (showChannelListOverlay && channelListSearchInputRef.current) {
      channelListSearchInputRef.current.focus();
    }
  }, [showChannelListOverlay]);

  // Fullscreen keyboard shortcuts (s+Enter search, l+Enter list)
  useEffect(() => {
    const maxBufferLength = 6;
    function handleSearchShortcut(e) {
      if (showSearchBar) {
        if (e.key === "Escape") {
          setShowSearchBar(false);
          setSearchValue("");
          bufferRef.current = "";
        }
        return;
      }
      if (showChannelListOverlay) {
        if (e.key === "Escape") {
          setShowChannelListOverlay(false);
        }
        return;
      }
      if (!isFullscreen) {
        bufferRef.current = "";
        return;
      }
      if (e.key.length === 1 && /[a-zA-Z]/.test(e.key)) {
        bufferRef.current += e.key;
        if (bufferRef.current.length > maxBufferLength) {
          bufferRef.current = bufferRef.current.slice(-maxBufferLength);
        }
      }
      if (e.key === "Enter") {
        const bufferLower = bufferRef.current.toLowerCase();
        if (bufferLower === "s") {
          setShowSearchBar(true);
          setSearchValue("");
        } else if (bufferLower === "l") {
          setShowChannelListOverlay(true);
          if (onShowChannelList) onShowChannelList();
        }
        bufferRef.current = "";
      }
    }
    window.addEventListener("keydown", handleSearchShortcut);
    return () => window.removeEventListener("keydown", handleSearchShortcut);
  }, [
    isFullscreen,
    showSearchBar,
    showChannelListOverlay,
    onShowChannelList,
  ]);

  // Continue watching tracking
  useEffect(() => {
    if (channel && !state.hasError) {
      addToContinueWatching(channel);
    }
  }, [channel, state.hasError, addToContinueWatching]);

  const handleProgress = useCallback(
    ({ playedSeconds }) => {
      if (channel) {
        updateLastPosition(channel.id, playedSeconds);
      }
    },
    [channel, updateLastPosition]
  );

  const handleToggleFullscreen = useCallback(() => {
    if (!isFullscreen) {
      const el = videoWrapperRef.current;
      if (!el) return;
      if (el.requestFullscreen) el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else if (el.mozRequestFullScreen) el.mozRequestFullScreen();
      else if (el.msRequestFullscreen) el.msRequestFullscreen();
    } else {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.webkitFullscreenElement)
        document.webkitExitFullscreen();
      else if (document.mozFullScreenElement) document.mozCancelFullScreen();
      else if (document.msFullscreenElement) document.msExitFullscreen();
    }
  }, [isFullscreen]);

  const handleTogglePlayPause = useCallback(() => {
    const internal = videoRef.current?.getInternalPlayer();
    if (state.isPlaying) {
      internal?.pause?.();
      dispatch({ type: "SET_PAUSED" });
    } else {
      internal?.play?.()?.catch(() => {});
      dispatch({ type: "SET_RESUMED" });
    }
    bumpControlsVisibility();
  }, [state.isPlaying, bumpControlsVisibility]);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
    bumpControlsVisibility();
  }, [bumpControlsVisibility]);

  const handleVolumeUp = useCallback(() => {
    setIsMuted(false);
    setVolume((prev) => Math.min(1, Number((prev + 0.1).toFixed(2))));
    bumpControlsVisibility();
  }, [bumpControlsVisibility]);

  const handleVolumeDown = useCallback(() => {
    setVolume((prev) => {
      const next = Math.max(0, Number((prev - 0.1).toFixed(2)));
      if (next === 0) setIsMuted(true);
      return next;
    });
    bumpControlsVisibility();
  }, [bumpControlsVisibility]);

  const handleTogglePiP = async () => {
    try {
      const internal = videoRef.current?.getInternalPlayer();
      if (!internal || !document.pictureInPictureEnabled) return;
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof internal.requestPictureInPicture === "function") {
        await internal.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejection if stream is not yet ready
    }
  };

  const handleStageDoubleClick = useCallback(
    (e) => {
      if (
        e.target.closest(
          ".player-controls-overlay, .video-error-overlay, .fullscreen-search-overlay, .fullscreen-channel-list-overlay, button, select, input, details"
        )
      ) {
        return;
      }
      handleToggleFullscreen();
    },
    [handleToggleFullscreen]
  );

  const handleStageTouchEnd = useCallback(
    (e) => {
      if (
        e.target.closest(
          ".player-controls-overlay, .video-error-overlay, .fullscreen-search-overlay, .fullscreen-channel-list-overlay, button, select, input, details"
        )
      ) {
        return;
      }
      if (!state.hasError && state.isPlaying) {
        setControlsVisible((prev) => {
          const next = !prev;
          if (next) {
            scheduleControlsHide();
          }
          return next;
        });
      }
    },
    [state.hasError, state.isPlaying, scheduleControlsHide]
  );

  const handleOpenQuickSearch = useCallback(() => {
    setShowSearchBar(true);
    setSearchValue("");
  }, []);

  useKeyboardShortcuts({
    onToggleFullscreen: handleToggleFullscreen,
    onTogglePlayPause: handleTogglePlayPause,
    onToggleMute: handleToggleMute,
    onVolumeUp: handleVolumeUp,
    onVolumeDown: handleVolumeDown,
    onOpenQuickSearch: handleOpenQuickSearch,
  });

  const getProxiedUrl = (url) => {
    if (!url) return url;
    const trimmed = url.trim();
    if (trimmed.startsWith("/api/stream-proxy") || isEmbedPlatform(trimmed)) {
      return trimmed.startsWith("/api/") ? buildApiUrl(trimmed) : trimmed;
    }
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      if (proxyEnabled) {
        return buildApiUrl(`/api/stream-proxy?url=${encodeURIComponent(trimmed)}`);
      }
      if (effectiveUsePublicProxy) {
        return buildPublicProxyUrl(trimmed);
      }
      if (isHttpsPage()) {
        const upgraded = upgradeHttpToHttpsIfEligible(trimmed);
        if (upgraded) return upgraded;
      }
      return trimmed;
    }
    return trimmed;
  };

  const handleCopyChannelUrl = async () => {
    if (!channel?.url) return;
    try {
      await navigator.clipboard.writeText(channel.url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSearchInputKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      setHighlightedIndex((i) => Math.min(i + 1, searchResults.length - 1));
      e.preventDefault();
    } else if (e.key === "ArrowUp") {
      setHighlightedIndex((i) => Math.max(i - 1, 0));
      e.preventDefault();
    } else if (e.key === "Enter") {
      if (searchResults.length > 0 && searchResults[highlightedIndex]) {
        onChannelSelect?.(searchResults[highlightedIndex]);
        setShowSearchBar(false);
        setSearchValue("");
      }
      e.preventDefault();
    } else if (e.key === "Escape") {
      setShowSearchBar(false);
      setSearchValue("");
    }
  };

  if (!channel) {
    return (
      <div className="video-player-container">
        <div className="video-empty-stage">
          <div className="video-empty-icon">
            <Tv size={32} />
          </div>
          <h2>Select a channel to start watching</h2>
          <p>
            Pick any stream from the directory or switch playlists using the
            toolbar above.
          </p>
        </div>
      </div>
    );
  }

  const { isLoading, hasError, isPlaying, errorDetails, retryCount } = state;
  const metaParts = [
    channel.group,
    channel.country,
    channel.language,
    channel.radio ? "Radio" : null,
  ].filter(Boolean);

  const initials = (channel.title || "TV")
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="video-player-container">
      {/* Clean Now Playing Bar */}
      <div className="now-playing-bar">
        <div className="now-playing-identity">
          <div className="now-playing-logo">
            {channel.logo && !logoFailed ? (
              <img
                src={channel.logo}
                alt={channel.title}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <span>{initials || <Tv size={18} />}</span>
            )}
          </div>
          <div className="now-playing-text">
            <div className="now-playing-title-row">
              <h1 className="now-playing-title">{channel.title}</h1>
              <span
                className={`stream-status ${
                  hasError
                    ? "is-error"
                    : isLoading
                      ? "is-loading"
                      : isPlaying
                        ? "is-live"
                        : "is-paused"
                }`}
              >
                {isPlaying && !isLoading && !hasError && (
                  <span className="live-dot" aria-hidden="true" />
                )}
                {hasError
                  ? "Unavailable"
                  : isLoading
                    ? "Connecting"
                    : isPlaying
                      ? "Live"
                      : "Paused"}
              </span>
            </div>
            {metaParts.length > 0 && (
              <div className="now-playing-meta">{metaParts.join(" · ")}</div>
            )}
            {liveEpg?.current && (
              <div className="now-playing-epg">
                <div className="now-playing-epg-text tabular-nums">
                  <span>Now: {liveEpg.current.title}</span>
                  <span>
                    {" · "}
                    {formatShortClock(liveEpg.current.start)}–
                    {formatShortClock(liveEpg.current.stop)}
                  </span>
                </div>
                <div className="now-playing-epg-bar">
                  <div
                    className="now-playing-epg-fill"
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          ((Date.now() - liveEpg.current.start) /
                            Math.max(
                              1,
                              liveEpg.current.stop - liveEpg.current.start
                            )) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="now-playing-actions">
          <button
            className="toolbar-btn"
            onClick={handleOpenQuickSearch}
            title="Quick jump to channel (G)"
            aria-label="Quick jump to channel"
          >
            <Search size={14} />
            <span>Jump</span>
          </button>
          <button
            className={`toolbar-btn ${autoSkip ? "active" : ""}`}
            onClick={handleToggleAutoSkip}
            title={
              autoSkip
                ? "Auto-skip is on: automatically moves to the next channel if a stream fails or times out"
                : "Auto-skip is off: stays on the current channel if a stream fails or times out"
            }
            aria-label={autoSkip ? "Turn auto-skip off" : "Turn auto-skip on"}
            aria-pressed={autoSkip}
          >
            <Repeat size={14} />
            <span>{autoSkip ? "Auto-Skip On" : "Auto-Skip Off"}</span>
          </button>
          <button
            className="toolbar-btn"
            onClick={handleCopyChannelUrl}
            title="Copy stream URL"
          >
            {copiedUrl ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiedUrl ? "Copied" : "Copy URL"}</span>
          </button>
          {onToggleInspector && (
            <button
              className={`toolbar-btn ${showInspector ? "active" : ""}`}
              onClick={onToggleInspector}
              title="Toggle stream details"
              aria-pressed={showInspector}
            >
              <Info size={14} />
              <span>Stream Info</span>
            </button>
          )}
        </div>
      </div>

      {/* Cinema Video Stage */}
      <div
        className={`video-wrapper fit-${fitMode} ${
          isFullscreen ? "fullscreen" : ""
        } ${
          isFullscreen &&
          !hasError &&
          !(controlsVisible || !isPlaying || showSearchBar || showChannelListOverlay)
            ? "controls-hidden"
            : ""
        }`}
        ref={videoWrapperRef}
        onMouseMove={bumpControlsVisibility}
        onPointerMove={bumpControlsVisibility}
        onMouseEnter={bumpControlsVisibility}
        onMouseDown={bumpControlsVisibility}
        onTouchStart={bumpControlsVisibility}
        onTouchEnd={handleStageTouchEnd}
        onDoubleClick={handleStageDoubleClick}
        onMouseLeave={() => {
          if (!isFullscreen && state.isPlaying && !state.hasError) {
            setControlsVisible(false);
          }
        }}
      >
        {!hasError && (
          <ReactPlayer
            key={`${channel?.id || channel?.url}-${retryCount}-${
              effectiveUsePublicProxy ? "proxy" : "direct"
            }`}
            ref={videoRef}
            url={getProxiedUrl(channel?.url)}
            playing={state.isPlaying}
            onReady={handleReady}
            onPlay={handleBufferEnd}
            onBuffer={handleBuffer}
            onBufferEnd={handleBufferEnd}
            onError={handleError}
            onProgress={handleProgress}
            width="100%"
            height="100%"
            controls={false}
            muted={isMuted}
            volume={volume}
            config={{
              file: {
                hlsVersion: "1.5.18",
                forceHLS:
                  !isEmbedPlatform(channel?.url) &&
                  (/\.m3u8(\?|#|$)/i.test(channel?.url || "") ||
                    (!/\.mpd(\?|#|$)/i.test(channel?.url || "") &&
                      !/\.(mp4|webm|ogg|mp3|aac|wav|m4a|flv)(\?|#|$)/i.test(
                        channel?.url || ""
                      ))),
                forceDASH:
                  !isEmbedPlatform(channel?.url) &&
                  /\.mpd(\?|#|$)/i.test(channel?.url || ""),
                hlsOptions: {
                  enableWorker: true,
                  lowLatencyMode: false,
                  startFragPrefetch: true,
                  maxBufferHole: 5,
                  maxFragLookUpTolerance: 0.5,
                  nudgeOffset: 0.2,
                  nudgeMaxRetry: 10,
                  liveSyncDurationCount: 3,
                  liveMaxLatencyDurationCount: 10,
                  backBufferLength: 30,
                  manifestLoadingTimeOut: 15000,
                  manifestLoadingMaxRetry: 3,
                  fragLoadingTimeOut: 20000,
                  fragLoadingMaxRetry: 3,
                },
              },
            }}
          />
        )}

        {/* Radio / Audio-Only Stream Stage */}
        {!hasError && !isLoading && isAudioOnlyChannel(channel) && (
          <div className="audio-stage-overlay">
            <div className="audio-stage-logo">
              {channel.logo && !logoFailed ? (
                <img
                  src={channel.logo}
                  alt={channel.title}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <Radio size={34} />
              )}
            </div>
            <h2 className="audio-stage-title">{channel.title}</h2>
            <p className="audio-stage-subtitle">
              {metaParts.length > 0
                ? `${metaParts.join(" · ")} · Live Audio`
                : "Live Audio Stream"}
            </p>
          </div>
        )}

        {/* Loading Overlay */}
        {isLoading && !hasError && (
          <div className="loading-overlay">
            <div className="stream-spinner" />
            <p>Connecting to {channel.title}...</p>
          </div>
        )}

        {/* Error Overlay */}
        {hasError && (
          <div className="video-error-overlay">
            <div className="video-error-content">
              <div className="video-error-icon">
                <AlertCircle size={28} />
              </div>
              <h3>{errorDetails?.title || "Stream Unavailable"}</h3>
              <p>{errorDetails?.message}</p>
              {errorDetails?.suggestion && (
                <p className="error-suggestion">{errorDetails.suggestion}</p>
              )}
              <div className="error-autoskip-bar">
                <span className="error-autoskip-text tabular-nums">
                  {autoSkip
                    ? errorCountdown > 0
                      ? `Auto-skipping to next channel in ${errorCountdown}s`
                      : "Advancing to next available channel..."
                    : "Auto-skip is off — staying on this channel"}
                </span>
                <button
                  type="button"
                  className={`error-autoskip-toggle ${
                    autoSkip ? "is-on" : "is-off"
                  }`}
                  onClick={handleToggleAutoSkip}
                  aria-pressed={autoSkip}
                >
                  {autoSkip ? "Stop Auto-Skip" : "Turn Auto-Skip On"}
                </button>
              </div>
              <div className="error-actions">
                <button
                  className="btn-primary"
                  onClick={() => {
                    setErrorCountdown(5);
                    dispatch({ type: "RETRY" });
                  }}
                >
                  <RefreshCw size={15} />
                  <span>Retry ({retryCount + 1})</span>
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => {
                    if (onNextChannel) onNextChannel();
                    else if (onTimeout) onTimeout();
                  }}
                >
                  <SkipForward size={15} />
                  <span>Next Channel</span>
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => {
                    if (channel?.id) {
                      hideChannel(channel.id);
                      markChannelDead(channel.id);
                    }
                    if (onNextChannel) onNextChannel();
                    else if (onTimeout) onTimeout();
                  }}
                  title="Hide this channel (restore anytime from sidebar)"
                >
                  <EyeOff size={15} />
                  <span>Hide Channel</span>
                </button>
                {isStaticDeployment &&
                  !proxyEnabled &&
                  canPlayDirectWithoutProxy(channel?.url) && (
                    <button
                      className="btn-secondary"
                      onClick={() => {
                        setUsePublicProxy((prev) => !prev);
                        setErrorCountdown(5);
                        dispatch({ type: "RETRY" });
                      }}
                      title={
                        effectiveUsePublicProxy
                          ? "Retry loading the stream directly without the public relay"
                          : "Retry loading the stream through the public CORS relay"
                      }
                    >
                      <RefreshCw size={15} />
                      <span>
                        {effectiveUsePublicProxy
                          ? "Try Direct Stream"
                          : "Retry via Public Relay"}
                      </span>
                    </button>
                  )}
                {!proxyEnabled &&
                  errorDetails?.type === "MIXED_CONTENT" &&
                  !httpsOnly && (
                    <button
                      className="btn-secondary"
                      onClick={() => {
                        setHttpsOnly(true);
                        if (onNextChannel) onNextChannel();
                        else if (onTimeout) onTimeout();
                      }}
                      title="Hide http:// streams on this HTTPS site and jump to an HTTPS stream"
                    >
                      <Lock size={15} />
                      <span>HTTPS Streams Only</span>
                    </button>
                  )}
              </div>
              {!proxyEnabled &&
                (errorDetails?.type === "MIXED_CONTENT" ||
                  errorDetails?.type === "CORS_BLOCKED") && (
                  <details className="error-proxy-panel">
                    <summary>Connect Proxy Server to Play This Stream</summary>
                    <form
                      className="error-proxy-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = proxyInput.trim().replace(/\/+$/, "");
                        if (!trimmed) return;
                        try {
                          const parsed = new URL(trimmed);
                          if (
                            parsed.protocol !== "http:" &&
                            parsed.protocol !== "https:"
                          ) {
                            setProxyInputError(
                              "Enter a valid https:// or http:// proxy URL."
                            );
                            return;
                          }
                          setProxyInputError("");
                          updateApiBaseUrl(trimmed);
                          setErrorCountdown(5);
                          dispatch({ type: "RETRY" });
                        } catch {
                          setProxyInputError(
                            "Enter a valid proxy URL (e.g. https://your-proxy.example.com)."
                          );
                        }
                      }}
                    >
                      <input
                        type="url"
                        value={proxyInput}
                        onChange={(e) => setProxyInput(e.target.value)}
                        placeholder="https://your-express-proxy.example.com"
                        aria-label="Express proxy server URL"
                      />
                      <button type="submit" className="btn-primary btn-sm">
                        Save &amp; Retry
                      </button>
                    </form>
                    {proxyInputError && (
                      <p className="error-proxy-msg">{proxyInputError}</p>
                    )}
                  </details>
                )}
              {errorDetails?.originalError && (
                <details className="error-details">
                  <summary>Technical Details</summary>
                  <pre className="error-stack">
                    {JSON.stringify(
                      {
                        message: errorDetails.originalError.message,
                        code: errorDetails.originalError.code,
                        type: errorDetails.originalError.type,
                        url: errorDetails.url,
                      },
                      null,
                      2
                    )}
                  </pre>
                </details>
              )}
            </div>
          </div>
        )}

        {/* Interactive On-Screen Controls Bar */}
        {!hasError && (
          <div
            className={`player-controls-overlay ${
              controlsVisible || !isPlaying || showSearchBar || showChannelListOverlay
                ? "visible"
                : ""
            }`}
          >
            <div className="controls-left">
              <button
                className="player-ctrl-btn"
                onClick={handleTogglePlayPause}
                title={isPlaying ? "Pause (Space)" : "Play (Space)"}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? (
                  <Pause size={18} fill="currentColor" />
                ) : (
                  <Play size={18} fill="currentColor" />
                )}
              </button>

              <button
                className="player-ctrl-btn"
                onClick={onPreviousChannel}
                title="Previous channel (←)"
                aria-label="Previous channel"
              >
                <SkipBack size={17} />
              </button>

              <button
                className="player-ctrl-btn"
                onClick={onNextChannel}
                title="Next channel (→)"
                aria-label="Next channel"
              >
                <SkipForward size={17} />
              </button>

              <div className="volume-control">
                <button
                  className="player-ctrl-btn"
                  onClick={handleToggleMute}
                  title={isMuted ? "Unmute (M)" : "Mute (M)"}
                  aria-label={isMuted ? "Unmute" : "Mute"}
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX size={18} />
                  ) : (
                    <Volume2 size={18} />
                  )}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const nextVol = parseFloat(e.target.value);
                    setVolume(nextVol);
                    setIsMuted(nextVol === 0);
                    bumpControlsVisibility();
                  }}
                  className="volume-slider"
                  aria-label="Volume"
                />
              </div>
            </div>

            <div className="controls-right">
              {audioTracks.length > 1 && (
                <select
                  className="quality-select track-select"
                  value={selectedAudioTrack}
                  onChange={(e) => handleAudioTrackChange(e.target.value)}
                  title="Audio track"
                  aria-label="Audio track"
                >
                  {audioTracks.map((track) => (
                    <option key={track.index} value={track.index}>
                      {track.label}
                    </option>
                  ))}
                </select>
              )}

              {subtitleTracks.length > 0 && (
                <select
                  className="quality-select track-select"
                  value={selectedSubtitleTrack}
                  onChange={(e) => handleSubtitleTrackChange(e.target.value)}
                  title="Subtitles / Closed Captions"
                  aria-label="Subtitles"
                >
                  <option value={-1}>CC: Off</option>
                  {subtitleTracks.map((track) => (
                    <option key={track.index} value={track.index}>
                      {track.label}
                    </option>
                  ))}
                </select>
              )}

              {hlsLevels.length > 1 && (
                <select
                  className="quality-select tabular-nums"
                  value={selectedLevel}
                  onChange={(e) => handleQualityChange(e.target.value)}
                  title="Stream quality"
                  aria-label="Stream quality"
                >
                  <option value={-1}>Auto</option>
                  {hlsLevels.map((lvl) => (
                    <option key={lvl.index} value={lvl.index}>
                      {lvl.label}
                    </option>
                  ))}
                </select>
              )}

              <button
                className="player-ctrl-btn"
                onClick={() =>
                  setFitMode((m) => (m === "contain" ? "cover" : "contain"))
                }
                title={
                  fitMode === "contain"
                    ? "Switch to Fill (Crop)"
                    : "Switch to Fit (Original Aspect)"
                }
                aria-label="Toggle video aspect fit"
              >
                <Scaling size={17} />
              </button>

              {typeof document !== "undefined" &&
                document.pictureInPictureEnabled && (
                  <button
                    className="player-ctrl-btn"
                    onClick={handleTogglePiP}
                    title="Picture-in-Picture"
                    aria-label="Picture-in-Picture"
                  >
                    <PictureInPicture2 size={17} />
                  </button>
                )}

              {isFullscreen && (
                <>
                  <button
                    className="player-ctrl-btn"
                    onClick={() => {
                      setShowSearchBar(true);
                      setSearchValue("");
                    }}
                    title="Quick search channels"
                    aria-label="Quick search channels"
                  >
                    <Search size={17} />
                  </button>
                  <button
                    className="player-ctrl-btn"
                    onClick={() => setShowChannelListOverlay(true)}
                    title="Channel guide"
                    aria-label="Open channel guide"
                  >
                    <ListVideo size={17} />
                  </button>
                </>
              )}

              <button
                className="player-ctrl-btn"
                onClick={handleToggleFullscreen}
                title={isFullscreen ? "Exit Fullscreen (Esc)" : "Fullscreen (F)"}
                aria-label={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              >
                {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
              </button>
            </div>
          </div>
        )}

        {/* Fullscreen Channel Banner */}
        {isFullscreen && showChannelInfoOverlay && channel && (
          <div className="channel-info-overlay">
            <div className="channel-info-overlay-title">{channel.title}</div>
            {metaParts.length > 0 && (
              <div className="channel-info-overlay-meta">
                {metaParts.join(" · ")}
              </div>
            )}
          </div>
        )}

        {/* Fullscreen Quick Search Modal */}
        {showSearchBar && (
          <div
            className="fullscreen-search-overlay"
            onClick={() => setShowSearchBar(false)}
          >
            <form
              className="fullscreen-search-form"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                if (searchResults.length > 0 && searchResults[highlightedIndex]) {
                  onChannelSelect?.(searchResults[highlightedIndex]);
                  setShowSearchBar(false);
                  setSearchValue("");
                }
              }}
            >
              <div className="fullscreen-search-input-row">
                <Search size={16} />
                <input
                  ref={searchInputRef}
                  className="fullscreen-search-input"
                  type="text"
                  placeholder="Jump to channel..."
                  value={searchValue}
                  onChange={(e) => setSearchValue(e.target.value)}
                  onKeyDown={handleSearchInputKeyDown}
                  autoFocus
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowSearchBar(false)}
                  aria-label="Close search"
                >
                  <X size={16} />
                </button>
              </div>
              {searchValue && (
                <div className="fullscreen-search-results">
                  {searchResults.length === 0 ? (
                    <div className="fullscreen-search-empty">
                      No matching channels
                    </div>
                  ) : (
                    <ul className="fullscreen-search-list">
                      {searchResults.map((ch, idx) => (
                        <li
                          key={ch.id}
                          ref={(el) => (searchItemRefs.current[idx] = el)}
                          className={
                            idx === highlightedIndex ? "highlighted" : ""
                          }
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          onMouseDown={() => {
                            onChannelSelect?.(ch);
                            setShowSearchBar(false);
                            setSearchValue("");
                          }}
                        >
                          <span>{ch.title}</span>
                          {ch.group && (
                            <span className="fs-result-group">{ch.group}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </form>
          </div>
        )}

        {/* Fullscreen Channel List Overlay */}
        {showChannelListOverlay && (
          <div
            className="fullscreen-channel-list-overlay"
            onClick={() => setShowChannelListOverlay(false)}
          >
            <div
              className="fullscreen-channel-list-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <ChannelList
                channels={channels}
                epgUrl={epgUrl}
                selectedChannel={channel}
                onChannelSelect={(ch) => {
                  setShowChannelListOverlay(false);
                  onChannelSelect?.(ch);
                }}
                onClose={() => setShowChannelListOverlay(false)}
                fullscreenOverlay={true}
                initialHighlightedChannelId={channel?.id}
                externalSearchInputRef={channelListSearchInputRef}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default React.memo(VideoPlayer);
