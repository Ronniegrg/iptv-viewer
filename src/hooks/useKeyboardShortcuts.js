import { useEffect } from "react";

export const useKeyboardShortcuts = ({
  onNextChannel,
  onPreviousChannel,
  onToggleChannelList,
  onToggleFullscreen,
  onTogglePlayPause,
  onToggleMute,
  onVolumeUp,
  onVolumeDown,
  onToggleDarkMode,
  onOpenQuickSearch,
}) => {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "TEXTAREA" ||
        e.target.tagName === "SELECT"
      ) {
        return;
      }

      if (e.key === "ArrowRight") {
        onNextChannel?.();
      } else if (e.key === "ArrowLeft") {
        onPreviousChannel?.();
      }

      if (e.key === "f" || e.key === "F") {
        onToggleFullscreen?.();
      } else if (e.key === " ") {
        e.preventDefault();
        onTogglePlayPause?.();
      } else if (e.key === "m" || e.key === "M") {
        onToggleMute?.();
      } else if (e.key === "ArrowUp") {
        onVolumeUp?.();
      } else if (e.key === "ArrowDown") {
        onVolumeDown?.();
      }

      if (e.key === "c" || e.key === "C") {
        onToggleChannelList?.();
      } else if (e.key === "d" || e.key === "D") {
        onToggleDarkMode?.();
      } else if (e.key === "g" || e.key === "G") {
        e.preventDefault();
        onOpenQuickSearch?.();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    onNextChannel,
    onPreviousChannel,
    onToggleChannelList,
    onToggleFullscreen,
    onTogglePlayPause,
    onToggleMute,
    onVolumeUp,
    onVolumeDown,
    onToggleDarkMode,
    onOpenQuickSearch,
  ]);
};
