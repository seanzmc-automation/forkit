export const MATCH_SOUND_FILE = "match_chime.wav";
export const CHIME_CHANNEL = "matches-chime-v2";

// Keep these for older binaries and existing Android channel preferences.
export const LEGACY_BELL_FILE = "dinner_bell.wav";
export const BELL_CHANNEL = "matches-dinner-bell";
export type MatchChannel = "default" | typeof BELL_CHANNEL | typeof CHIME_CHANNEL;
