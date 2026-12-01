import { describe, expect, it } from "vitest";
import { randomRoomSecret, signalingTopicFor } from "./share_room";

describe("share room secrets", () => {
  it("generates unpadded base64url secrets with 192 bits of entropy", () => {
    const secret = randomRoomSecret();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(randomRoomSecret()).not.toBe(secret);
  });

  it("derives a stable signaling topic that does not reveal the secret", async () => {
    const secret = "WPXyUoU9nZgXXKB22nyY0Q3L1x59nJNI";
    const topic = await signalingTopicFor(secret);
    expect(topic).toMatch(/^write-[A-Za-z0-9_-]{43}$/);
    expect(topic).not.toContain(secret);
    expect(await signalingTopicFor(secret)).toBe(topic);
    expect(await signalingTopicFor(`${secret}x`)).not.toBe(topic);
  });
});
