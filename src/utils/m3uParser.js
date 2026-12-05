import Fuse from "fuse.js";

/**
 * M3U Playlist Parser & Search Utilities
 * Parses M3U/M3U8 playlists with deterministic portable channel IDs,
 * playlist-level EPG URLs, country/language extraction, and Fuse.js fuzzy search.
 */

let regionDisplayNames = null;
try {
  if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
    regionDisplayNames = new Intl.DisplayNames(["en"], { type: "region" });
  }
} catch {
  regionDisplayNames = null;
}

const COUNTRY_PRIMARY_LANGUAGE = {
  AE: "Arabic",
  AF: "Persian",
  AL: "Albanian",
  AM: "Armenian",
  AR: "Spanish",
  AT: "German",
  AU: "English",
  AZ: "Azerbaijani",
  BA: "Bosnian",
  BD: "Bengali",
  BE: "Dutch",
  BG: "Bulgarian",
  BH: "Arabic",
  BO: "Spanish",
  BR: "Portuguese",
  BY: "Belarusian",
  CA: "English",
  CH: "German",
  CL: "Spanish",
  CN: "Chinese",
  CO: "Spanish",
  CR: "Spanish",
  CU: "Spanish",
  CY: "Greek",
  CZ: "Czech",
  DE: "German",
  DK: "Danish",
  DO: "Spanish",
  DZ: "Arabic",
  EC: "Spanish",
  EE: "Estonian",
  EG: "Arabic",
  ES: "Spanish",
  ET: "Amharic",
  FI: "Finnish",
  FR: "French",
  GB: "English",
  GE: "Georgian",
  GH: "English",
  GR: "Greek",
  GT: "Spanish",
  HK: "Chinese",
  HN: "Spanish",
  HR: "Croatian",
  HU: "Hungarian",
  ID: "Indonesian",
  IE: "English",
  IL: "Hebrew",
  IN: "Hindi",
  IQ: "Arabic",
  IR: "Persian",
  IS: "Icelandic",
  IT: "Italian",
  JM: "English",
  JO: "Arabic",
  JP: "Japanese",
  KE: "Swahili",
  KH: "Khmer",
  KR: "Korean",
  KW: "Arabic",
  KZ: "Kazakh",
  LB: "Arabic",
  LK: "Sinhala",
  LT: "Lithuanian",
  LU: "French",
  LV: "Latvian",
  LY: "Arabic",
  MA: "Arabic",
  MD: "Romanian",
  ME: "Serbian",
  MK: "Macedonian",
  MN: "Mongolian",
  MX: "Spanish",
  MY: "Malay",
  NG: "English",
  NI: "Spanish",
  NL: "Dutch",
  NO: "Norwegian",
  NP: "Nepali",
  NZ: "English",
  OM: "Arabic",
  PA: "Spanish",
  PE: "Spanish",
  PH: "Filipino",
  PK: "Urdu",
  PL: "Polish",
  PR: "Spanish",
  PS: "Arabic",
  PT: "Portuguese",
  PY: "Spanish",
  QA: "Arabic",
  RO: "Romanian",
  RS: "Serbian",
  RU: "Russian",
  SA: "Arabic",
  SD: "Arabic",
  SE: "Swedish",
  SG: "English",
  SI: "Slovenian",
  SK: "Slovak",
  SO: "Somali",
  SV: "Spanish",
  SY: "Arabic",
  TH: "Thai",
  TN: "Arabic",
  TR: "Turkish",
  TW: "Chinese",
  TZ: "Swahili",
  UA: "Ukrainian",
  UG: "English",
  US: "English",
  UY: "Spanish",
  UZ: "Uzbek",
  VE: "Spanish",
  VN: "Vietnamese",
  YE: "Arabic",
  ZA: "English",
};

const KNOWN_LANGUAGES = new Set([
  "afrikaans",
  "albanian",
  "amharic",
  "arabic",
  "armenian",
  "azerbaijani",
  "basque",
  "belarusian",
  "bengali",
  "bosnian",
  "bulgarian",
  "burmese",
  "catalan",
  "chinese",
  "croatian",
  "czech",
  "danish",
  "dutch",
  "english",
  "estonian",
  "filipino",
  "finnish",
  "french",
  "galician",
  "georgian",
  "german",
  "greek",
  "gujarati",
  "hebrew",
  "hindi",
  "hungarian",
  "icelandic",
  "indonesian",
  "irish",
  "italian",
  "japanese",
  "kannada",
  "kazakh",
  "khmer",
  "korean",
  "kurdish",
  "latvian",
  "lithuanian",
  "macedonian",
  "malay",
  "malayalam",
  "mandarin",
  "marathi",
  "mongolian",
  "nepali",
  "norwegian",
  "pashto",
  "persian",
  "polish",
  "portuguese",
  "punjabi",
  "romanian",
  "russian",
  "serbian",
  "sinhala",
  "slovak",
  "slovenian",
  "somali",
  "spanish",
  "swahili",
  "swedish",
  "tagalog",
  "tamil",
  "telugu",
  "thai",
  "turkish",
  "ukrainian",
  "urdu",
  "uzbek",
  "vietnamese",
  "welsh",
]);

function normalizeTitleWord(value) {
  const trimmed = (value || "").trim();
  if (!trimmed) return "";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function extractCountryCodeFromTvgId(tvgId) {
  if (!tvgId || typeof tvgId !== "string") return "";
  const match = tvgId.trim().match(/\.([a-z]{2,3})(?:@[^.\s]+)?$/i);
  if (!match) return "";
  const raw = match[1].toUpperCase();
  if (raw === "UK") return "GB";
  if (raw === "INT") return "INT";
  if (raw.length !== 2) return "";
  if (/^(X[A-Z]|Q[M-Z]|ZZ|AA)$/.test(raw)) return "";
  return raw;
}

function resolveCountryName(code) {
  if (!code) return "";
  const upper = code.toUpperCase() === "UK" ? "GB" : code.toUpperCase();
  if (upper === "INT") return "International";
  if (!/^[A-Z]{2}$/.test(upper)) return "";
  if (regionDisplayNames) {
    try {
      const label = regionDisplayNames.of(upper);
      if (label && label !== upper && !/unknown region/i.test(label)) {
        return label;
      }
    } catch {
      // Fallback below
    }
  }
  return upper;
}

function normalizeCountryMetadata(rawCountry, tvgId) {
  const cleaned = (rawCountry || "").trim();
  if (cleaned) {
    const primary = cleaned.split(/[;,]+/)[0]?.trim() || "";
    if (/^[a-z]{2}$/i.test(primary) || /^uk$/i.test(primary)) {
      const code = primary.toUpperCase() === "UK" ? "GB" : primary.toUpperCase();
      return {
        country: resolveCountryName(code) || primary.toUpperCase(),
        countryCode: code,
      };
    }
    return {
      country: primary,
      countryCode: "",
    };
  }

  const inferredCode = extractCountryCodeFromTvgId(tvgId);
  if (!inferredCode) {
    return { country: "", countryCode: "" };
  }
  return {
    country: resolveCountryName(inferredCode),
    countryCode: inferredCode,
  };
}

function normalizeLanguageMetadata(rawLanguage, group, countryCode) {
  const cleaned = (rawLanguage || "").trim();
  if (cleaned) {
    const parts = cleaned
      .split(/[;,/]+/)
      .map((item) => normalizeTitleWord(item))
      .filter(Boolean);
    if (parts.length > 0) {
      return Array.from(new Set(parts)).join(", ");
    }
  }

  const groupFirst = (group || "").split(/[;,]+/)[0]?.trim() || "";
  if (groupFirst && KNOWN_LANGUAGES.has(groupFirst.toLowerCase())) {
    return normalizeTitleWord(groupFirst);
  }

  if (countryCode && COUNTRY_PRIMARY_LANGUAGE[countryCode]) {
    return COUNTRY_PRIMARY_LANGUAGE[countryCode];
  }

  return "";
}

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
            if (!extinfData.language) {
              extinfData.language = normalizeLanguageMetadata(
                "",
                grp,
                extinfData.countryCode
              );
            }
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
      countryCode: "",
      language: "",
      tvgId: "",
      tvgName: "",
      radio: false,
    };
  }

  const metadataStr = content.substring(0, commaIndex);
  const title = content.substring(commaIndex + 1).trim();
  const metadata = parseMetadata(metadataStr);

  const tvgId = metadata["tvg-id"] || "";
  const group = metadata["group-title"] || metadata.group || "Uncategorized";
  const { country, countryCode } = normalizeCountryMetadata(
    metadata["tvg-country"] || metadata.country,
    tvgId
  );
  const language = normalizeLanguageMetadata(
    metadata["tvg-language"] ||
      metadata.language ||
      metadata["tvg-lang"] ||
      metadata.lang,
    group,
    countryCode
  );

  return {
    title: title || metadata["tvg-name"] || "Unknown Channel",
    duration: metadata.duration || -1,
    logo: metadata["tvg-logo"] || metadata.logo || "",
    group,
    country,
    countryCode,
    language,
    tvgId,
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
        channel.country?.toLowerCase().includes(searchTerm) ||
        channel.language?.toLowerCase().includes(searchTerm)
    );
  }

  return fuseInstance.search(trimmed).map((result) => result.item);
}

export const DEFAULT_CHANNEL_FILTERS = {
  searchQuery: "",
  selectedCategory: "all",
  selectedCountry: "all",
  selectedLanguage: "all",
  activeTab: "all",
  sortOption: "default",
};

export function getVisibleChannels(channels, hiddenChannelIds, applyHttpsFilter) {
  return (channels || []).filter((ch) => {
    if (hiddenChannelIds?.has(ch.id)) return false;
    if (applyHttpsFilter && /^http:\/\//i.test((ch.url || "").trim())) {
      return false;
    }
    return true;
  });
}

function compareFieldWithEmptyLast(aVal, bVal, aTitle, bTitle) {
  const aClean = (aVal || "").trim();
  const bClean = (bVal || "").trim();
  if (!aClean && !bClean) return aTitle.localeCompare(bTitle);
  if (!aClean) return 1;
  if (!bClean) return -1;
  const primary = aClean.localeCompare(bClean);
  return primary !== 0 ? primary : aTitle.localeCompare(bTitle);
}

export function filterAndSortChannels({
  visibleChannels,
  fuseSearcher,
  filters,
  favoriteSet,
  continueWatching,
}) {
  const {
    searchQuery = "",
    selectedCategory = "all",
    selectedCountry = "all",
    selectedLanguage = "all",
    activeTab = "all",
    sortOption = "default",
  } = filters || DEFAULT_CHANNEL_FILTERS;

  let filtered = searchChannels(visibleChannels, searchQuery, fuseSearcher);

  filtered = filtered.filter(
    (channel) => channel.title && channel.title !== "Undefined"
  );

  if (selectedCategory !== "all") {
    filtered = filtered.filter(
      (channel) => channel.group === selectedCategory
    );
  }

  if (selectedCountry !== "all") {
    filtered = filtered.filter(
      (channel) => channel.country === selectedCountry
    );
  }

  if (selectedLanguage !== "all") {
    filtered = filtered.filter((channel) => {
      if (!channel.language) return false;
      return channel.language
        .split(/[,;]+/)
        .map((s) => s.trim())
        .includes(selectedLanguage);
    });
  }

  if (activeTab === "favorites") {
    filtered = filtered.filter((channel) => favoriteSet?.has(channel.id));
  } else if (activeTab === "recent") {
    const byId = new Map(filtered.map((ch) => [ch.id, ch]));
    const byUrl = new Map(filtered.map((ch) => [ch.url, ch]));
    filtered = (continueWatching || [])
      .map((item) => byId.get(item.channelId) || byUrl.get(item.channelUrl))
      .filter(Boolean);
  }

  if (sortOption === "title-az") {
    filtered = [...filtered].sort((a, b) => a.title.localeCompare(b.title));
  } else if (sortOption === "title-za") {
    filtered = [...filtered].sort((a, b) => b.title.localeCompare(a.title));
  } else if (sortOption === "group") {
    filtered = [...filtered].sort((a, b) =>
      compareFieldWithEmptyLast(a.group, b.group, a.title, b.title)
    );
  } else if (sortOption === "country") {
    filtered = [...filtered].sort((a, b) =>
      compareFieldWithEmptyLast(a.country, b.country, a.title, b.title)
    );
  } else if (sortOption === "language") {
    filtered = [...filtered].sort((a, b) =>
      compareFieldWithEmptyLast(a.language, b.language, a.title, b.title)
    );
  }

  return filtered;
}
