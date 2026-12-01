/** Domain prefix so the signaling topic hash cannot be reused for anything else. */
const TOPIC_CONTEXT = "subscript-write/room-topic/v1:";

const base64url = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

/** A fresh random room secret for an invite link fragment. */
export const randomRoomSecret = () => base64url(crypto.getRandomValues(new Uint8Array(24)));

/**
 * The signaling topic for a room secret. Relays only ever see this one-way hash, so they can't
 * recover the secret that y-webrtc uses as the password for signaling and BroadcastChannel
 * encryption.
 */
export async function signalingTopicFor(secret: string) {
  const data = new TextEncoder().encode(`${TOPIC_CONTEXT}${secret}`);
  return `write-${base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))}`;
}
