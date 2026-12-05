import { useState, useCallback, useMemo } from "react";
import { WatchStateContext } from "../hooks/useWatchState";
import {
  isStaticDeployment,
  getApiBaseUrl,
  setCustomApiBaseUrl,
} from "../utils/deployment";
import { DEFAULT_CHANNEL_FILTERS } from "../utils/m3uParser";

const CONTINUE_WATCHING_KEY = "iptv_continue_watching";
const FAVORITES_KEY = "iptv-favorites";
const HTTPS_ONLY_KEY = "iptv-https-only";
const HIDDEN_CHANNELS_KEY = "iptv-hidden-channels";

function loadJsonArray(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHiddenIds(set) {
  try {
    localStorage.setItem(HIDDEN_CHANNELS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage errors
  }
}

export const WatchStateProvider = ({ children }) => {
  const [continueWatching, setContinueWatching] = useState(() =>
    loadJsonArray(CONTINUE_WATCHING_KEY)
  );
  const [favorites, setFavorites] = useState(() => loadJsonArray(FAVORITES_KEY));
  const [deadChannelIds, setDeadChannelIds] = useState(() => new Set());
  const [hiddenChannelIds, setHiddenChannelIds] = useState(
    () => new Set(loadJsonArray(HIDDEN_CHANNELS_KEY))
  );
  const [apiBaseUrl, setApiBaseUrl] = useState(() => getApiBaseUrl());
  const [channelFilters, setChannelFilters] = useState(DEFAULT_CHANNEL_FILTERS);
  const [httpsOnly, setHttpsOnlyState] = useState(() => {
    try {
      return localStorage.getItem(HTTPS_ONLY_KEY) === "true";
    } catch {
      return false;
    }
  });

  const updateChannelFilter = useCallback((key, value) => {
    setChannelFilters((prev) =>
      prev[key] === value ? prev : { ...prev, [key]: value }
    );
  }, []);

  const resetChannelFilters = useCallback(() => {
    setChannelFilters(DEFAULT_CHANNEL_FILTERS);
  }, []);

  const updateApiBaseUrl = useCallback((nextUrl) => {
    setCustomApiBaseUrl(nextUrl);
    setApiBaseUrl(getApiBaseUrl());
  }, []);

  const setHttpsOnly = useCallback((nextValue) => {
    setHttpsOnlyState((prev) => {
      const resolved = typeof nextValue === "function" ? nextValue(prev) : Boolean(nextValue);
      try {
        localStorage.setItem(HTTPS_ONLY_KEY, String(resolved));
      } catch {
        // Ignore storage errors
      }
      return resolved;
    });
  }, []);

  const proxyEnabled = !isStaticDeployment || Boolean(apiBaseUrl);

  const addToContinueWatching = useCallback((channel) => {
    const resolvedId = channel?.id || channel?.url;
    if (!resolvedId) return;

    const resolvedName =
      channel.name || channel.title || "Unknown Channel";
    const fullChannelData = {
      ...channel,
      id: resolvedId,
      name: resolvedName,
      title: channel.title || resolvedName,
    };

    const newItem = {
      channelId: resolvedId,
      channelUrl: channel.url,
      channelName: resolvedName,
      timestamp: Date.now(),
      lastPosition: 0,
      channelData: fullChannelData,
    };

    setContinueWatching((prev) => {
      const filtered = prev.filter(
        (item) =>
          item.channelId !== resolvedId &&
          (!item.channelUrl || item.channelUrl !== channel.url)
      );
      const updated = [newItem, ...filtered].slice(0, 15);
      localStorage.setItem(CONTINUE_WATCHING_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  const updateLastPosition = useCallback((channelId, position) => {
    setContinueWatching((prev) => {
      const idx = prev.findIndex((item) => item.channelId === channelId);
      if (idx === -1) return prev;
      const updated = prev.map((item) =>
        item.channelId === channelId
          ? { ...item, lastPosition: position }
          : item
      );
      localStorage.setItem(CONTINUE_WATCHING_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  const removeFromContinueWatching = useCallback((channelId) => {
    setContinueWatching((prev) => {
      const updated = prev.filter((item) => item.channelId !== channelId);
      localStorage.setItem(CONTINUE_WATCHING_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  const clearContinueWatching = useCallback(() => {
    localStorage.removeItem(CONTINUE_WATCHING_KEY);
    setContinueWatching([]);
  }, []);

  const toggleFavorite = useCallback((channelId) => {
    if (!channelId) return;
    setFavorites((prev) => {
      const updated = prev.includes(channelId)
        ? prev.filter((id) => id !== channelId)
        : [...prev, channelId];
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  const replaceFavorites = useCallback((ids) => {
    const clean = Array.isArray(ids) ? Array.from(new Set(ids)) : [];
    setFavorites(clean);
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  const markChannelDead = useCallback((channelId) => {
    if (!channelId) return;
    setDeadChannelIds((prev) => {
      if (prev.has(channelId)) return prev;
      const next = new Set(prev);
      next.add(channelId);
      return next;
    });
  }, []);

  const markChannelAlive = useCallback((channelId) => {
    if (!channelId) return;
    setDeadChannelIds((prev) => {
      if (!prev.has(channelId)) return prev;
      const next = new Set(prev);
      next.delete(channelId);
      return next;
    });
  }, []);

  const hideChannel = useCallback((channelId) => {
    if (!channelId) return;
    setHiddenChannelIds((prev) => {
      const next = new Set(prev);
      next.add(channelId);
      saveHiddenIds(next);
      return next;
    });
  }, []);

  const unhideChannel = useCallback((channelId) => {
    if (!channelId) return;
    setHiddenChannelIds((prev) => {
      if (!prev.has(channelId)) return prev;
      const next = new Set(prev);
      next.delete(channelId);
      saveHiddenIds(next);
      return next;
    });
  }, []);

  const replaceHiddenChannels = useCallback((ids) => {
    const next = new Set(Array.isArray(ids) ? ids : []);
    setHiddenChannelIds(next);
    saveHiddenIds(next);
  }, []);

  const resetHiddenChannels = useCallback(() => {
    const empty = new Set();
    setHiddenChannelIds(empty);
    saveHiddenIds(empty);
    setDeadChannelIds(new Set());
  }, []);

  const value = useMemo(
    () => ({
      continueWatching,
      addToContinueWatching,
      updateLastPosition,
      removeFromContinueWatching,
      clearContinueWatching,
      favorites,
      favoriteSet,
      toggleFavorite,
      replaceFavorites,
      deadChannelIds,
      markChannelDead,
      markChannelAlive,
      hiddenChannelIds,
      hideChannel,
      unhideChannel,
      replaceHiddenChannels,
      resetHiddenChannels,
      apiBaseUrl,
      updateApiBaseUrl,
      proxyEnabled,
      httpsOnly,
      setHttpsOnly,
      channelFilters,
      updateChannelFilter,
      resetChannelFilters,
    }),
    [
      continueWatching,
      addToContinueWatching,
      updateLastPosition,
      removeFromContinueWatching,
      clearContinueWatching,
      favorites,
      favoriteSet,
      toggleFavorite,
      replaceFavorites,
      deadChannelIds,
      markChannelDead,
      markChannelAlive,
      hiddenChannelIds,
      hideChannel,
      unhideChannel,
      replaceHiddenChannels,
      resetHiddenChannels,
      apiBaseUrl,
      updateApiBaseUrl,
      proxyEnabled,
      httpsOnly,
      setHttpsOnly,
      channelFilters,
      updateChannelFilter,
      resetChannelFilters,
    ]
  );

  return (
    <WatchStateContext.Provider value={value}>
      {children}
    </WatchStateContext.Provider>
  );
};
