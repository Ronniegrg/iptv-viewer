import { useWatchState } from "./useWatchState";

export const useContinueWatching = () => {
  const {
    continueWatching,
    addToContinueWatching,
    updateLastPosition,
    removeFromContinueWatching,
    clearContinueWatching,
  } = useWatchState();

  return {
    continueWatching,
    addToContinueWatching,
    updateLastPosition,
    removeFromContinueWatching,
    clearContinueWatching,
  };
};
