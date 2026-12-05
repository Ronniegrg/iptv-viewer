import { createContext, useContext } from "react";

export const WatchStateContext = createContext(null);

export const useWatchState = () => {
  const ctx = useContext(WatchStateContext);
  if (!ctx) {
    throw new Error("useWatchState must be used within WatchStateProvider");
  }
  return ctx;
};
