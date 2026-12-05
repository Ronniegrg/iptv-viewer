import { useState, useCallback, useMemo } from "react";
import { WatchStateContext } from "../hooks/useWatchState";

const CONTINUE_WATCHING_KEY = "iptv_continue_watching";
const FAVORITES_KEY = "iptv-favorites";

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

export const WatchStateProvider = ({ children }) => {
  const [continueWatching, setContinueWatching] = useState(() =>
    loadJsonArray(CONTINUE_WATCHING_KEY)
  );
  const [favorites, setFavorites] = useState(() => loadJsonArray(FAVORITES_KEY));
  const [deadChannelIds, setDeadChannelIds] = useState(() => new Set());
  const [hiddenChannelIds, setHiddenChannelIds] = useState(() => new Set());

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
      return next;
    });
  }, []);

  const resetHiddenChannels = useCallback(() => {
    setHiddenChannelIds(new Set());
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
      deadChannelIds,
      markChannelDead,
      markChannelAlive,
      hiddenChannelIds,
      hideChannel,
      resetHiddenChannels,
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
      deadChannelIds,
      markChannelDead,
      markChannelAlive,
      hiddenChannelIds,
      hideChannel,
      resetHiddenChannels,
    ]
  );

  return (
    <WatchStateContext.Provider value={value}>
      {children}
    </WatchStateContext.Provider>
  );
};
