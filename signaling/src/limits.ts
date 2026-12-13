// Workers rejects a WebSocket attachment over 16,384 bytes. V8 stores a string
// with up to two bytes per character, so these caps keep the serialized topic
// list well under that limit (48 * 128 * 2 = 12,288 bytes plus framing).
// Write subscribes with one ~50-character topic per open shared script.
export const MAX_TOPICS_PER_SOCKET = 48;
export const MAX_TOPIC_LENGTH = 128;
// y-webrtc signaling messages carry encrypted SDP offers and ICE candidates,
// which stay well under this size.
export const MAX_MESSAGE_BYTES = 64 * 1024;
