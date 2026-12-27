export const MATCH_SOUND_FILE = "match_chime.wav";
export const CHIME_CHANNEL = "matches-chime-v3";

// 1.0.9 test builds registered this channel before the chime was rebalanced.
export const OLD_CHIME_CHANNEL = "matches-chime-v2";

// Keep these for older binaries and existing Android channel preferences.
export const LEGACY_BELL_FILE = "dinner_bell.wav";
export const BELL_CHANNEL = "matches-dinner-bell";
export type MatchChannel = "default" | typeof BELL_CHANNEL | typeof OLD_CHIME_CHANNEL | typeof CHIME_CHANNEL;
