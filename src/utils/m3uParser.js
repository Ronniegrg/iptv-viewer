import Fuse from "fuse.js";

/**
 * M3U Playlist Parser & Search Utilities
 * Parses M3U/M3U8 playlists with deterministic portable channel IDs,
 * playlist-level EPG URLs, and Fuse.js fuzzy search.
 */

function hashUrl(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

export function extractPlaylistEpgUrl(content) {
  if (!content || typeof content !== "string") return "";
  const firstLine = content.split(/\r?\n/, 3)[0] || "";
  const match = firstLine.match(/(?:x-tvg-url|url-tvg)="([^"]+)"/i);
  if (!match) return "";
  // Some playlists provide comma-separated URLs; take the first valid http(s) URL
  const firstUrl = match[1].split(",")[0]?.trim() || "";
  return /^https?:\/\//i.test(firstUrl) ? firstUrl : "";
}

export function parseM3U(content) {
  if (!content || typeof content !== "string") return [];
  const lines = content.split(/\r?\n/).map((line) => line.trim());
  const channels = [];
  const seenIds = new Map();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith("#EXTINF:")) {
      const extinfData = parseExtinf(line);
      let j = i + 1;
      while (j < lines.length && (!lines[j] || lines[j].startsWith("#"))) {
        if (lines[j].startsWith("#EXTGRP:")) {
          const grp = lines[j].substring(8).trim();
          if (
            grp &&
            (!extinfData.group || extinfData.group === "Uncategorized")
          ) {
            extinfData.group = grp;
          }
        }
        j++;
      }

      const nextLine = lines[j];
      if (nextLine && !nextLine.startsWith("#")) {
        const cleanUrl = nextLine.trim();
        const baseId = `ch_${hashUrl(cleanUrl)}`;
        const count = seenIds.get(baseId) || 0;
        seenIds.set(baseId, count + 1);
        const id = count === 0 ? baseId : `${baseId}_${count}`;

        channels.push({
          id,
          url: cleanUrl,
          ...extinfData,
        });
        i = j;
      }
    }
  }

  return channels;
}

function parseExtinf(extinf) {
  const content = extinf.substring(8);
  const commaIndex = content.indexOf(",");
  if (commaIndex === -1) {
    return {
      title: "Unknown Channel",
      duration: -1,
      logo: "",
      group: "Uncategorized",
      country: "",
      language: "",
      tvgId: "",
      tvgName: "",
      radio: false,
    };
  }

  const metadataStr = content.substring(0, commaIndex);
  const title = content.substring(commaIndex + 1).trim();
  const metadata = parseMetadata(metadataStr);

  return {
    title: title || metadata["tvg-name"] || "Unknown Channel",
    duration: metadata.duration || -1,
    logo: metadata["tvg-logo"] || metadata.logo || "",
    group: metadata["group-title"] || metadata.group || "Uncategorized",
    country: metadata["tvg-country"] || metadata.country || "",
    language: metadata["tvg-language"] || metadata.language || "",
    tvgId: metadata["tvg-id"] || "",
    tvgName: metadata["tvg-name"] || "",
    radio: metadata.radio === "true",
  };
}

function parseMetadata(metadataStr) {
  const metadata = {};

  const durationMatch = metadataStr.match(/^(-?\d+(?:\.\d+)?)/);
  if (durationMatch) {
    metadata.duration = parseFloat(durationMatch[1]);
  }

  const kvRegex = /(\w+(?:-\w+)*)="([^"]*?)"/g;
  let match;

  while ((match = kvRegex.exec(metadataStr)) !== null) {
    const key = match[1].toLowerCase();
    const value = match[2];
    metadata[key] = value;
  }

  return metadata;
}

export function groupChannelsByCategory(channels) {
  const groups = {};

  channels.forEach((channel) => {
    const category = channel.group || "Uncategorized";
    if (!groups[category]) {
      groups[category] = [];
    }
    groups[category].push(channel);
  });

  return groups;
}

export function createChannelSearcher(channels) {
  return new Fuse(channels, {
    keys: [
      { name: "title", weight: 0.6 },
      { name: "group", weight: 0.2 },
      { name: "country", weight: 0.1 },
      { name: "language", weight: 0.1 },
    ],
    threshold: 0.35,
    ignoreLocation: true,
    minMatchCharLength: 2,
  });
}

export function searchChannels(channels, query, fuseInstance) {
  const trimmed = query?.trim();
  if (!trimmed) return channels;

  if (trimmed.length < 2 || !fuseInstance) {
    const searchTerm = trimmed.toLowerCase();
    return channels.filter(
      (channel) =>
        channel.title?.toLowerCase().includes(searchTerm) ||
        channel.group?.toLowerCase().includes(searchTerm) ||
        channel.country?.toLowerCase().includes(searchTerm)
    );
  }

  return fuseInstance.search(trimmed).map((result) => result.item);
}
