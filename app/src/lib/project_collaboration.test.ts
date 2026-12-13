import { describe, expect, it } from "vitest";
import { relayStateOf } from "./project_collaboration";

const conn = (connected: boolean, unsuccessfulReconnects = 0) => ({
  connected,
  unsuccessfulReconnects,
});

describe("relayStateOf", () => {
  it("is connected once any relay is", () => {
    expect(relayStateOf([conn(false, 3), conn(true)])).toBe("connected");
  });

  it("is unreachable once every relay has failed without one connecting", () => {
    expect(relayStateOf([conn(false, 1), conn(false, 4)])).toBe("unreachable");
  });

  it("is connecting while a relay has not failed yet or no relay is configured", () => {
    expect(relayStateOf([conn(false, 2), conn(false)])).toBe("connecting");
    expect(relayStateOf([])).toBe("connecting");
  });
});
