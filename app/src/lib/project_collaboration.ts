import { WebrtcProvider } from "y-webrtc";
import type * as Y from "yjs";
import { signalingUrls, type WriteConfig } from "./config";
import type { DeviceIdentity } from "./identity";
import { iceServersFor, presenceColor, remotePresencesFrom } from "./project_presence";
import type { CollaboratorPresence, RelayState } from "./project_types";
import { signalingTopicFor } from "./share_room";

/** How often a joined room rechecks its relays: a failed relay connection emits no event. */
const relayCheckInterval = 1000;

/** The y-webrtc signaling connection fields Write reads to tell whether a relay is reachable. */
type SignalingConnState = { connected: boolean; unsuccessfulReconnects: number };

/**
 * The state of a room's signaling relays: connected once any relay is, unreachable once every
 * relay has failed at least one attempt without any connecting, and connecting before that.
 */
export function relayStateOf(conns: readonly SignalingConnState[]): RelayState {
  if (conns.some((conn) => conn.connected)) return "connected";
  if (conns.length > 0 && conns.every((conn) => conn.unsuccessfulReconnects > 0)) {
    return "unreachable";
  }
  return "connecting";
}

/**
 * A project's collaboration room: the y-webrtc provider, the peer count, and the local author,
 * caret and pointer shared with collaborators through awareness.
 */
export class ProjectCollaboration {
  private provider: WebrtcProvider | null = null;
  private connectAttempt = 0;
  private peerCount = 0;
  private joinedRoom: string | null = null;
  private relayState: RelayState = "connecting";
  private relayTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly doc: Y.Doc,
    private readonly config: WriteConfig,
    private readonly author: () => DeviceIdentity,
    private readonly onChange: () => void,
  ) {}

  get peers() {
    return this.peerCount;
  }

  /** The invite secret of the room this project last joined, or null while it stays local. */
  get room() {
    return this.joinedRoom;
  }

  get connected() {
    return Boolean(this.provider?.connected);
  }

  /** Whether the joined room reaches a signaling relay; y-webrtc's connected ignores relays. */
  get relay() {
    return this.relayState;
  }

  /**
   * Joins the collaboration room for an invite secret. The secret never leaves the browser: the
   * signaling topic is a hash of it and it is the y-webrtc password that encrypts signaling and
   * BroadcastChannel messages, so relays can't join the room or read the draft.
   */
  async connect(secret: string) {
    const attempt = ++this.connectAttempt;
    this.joinedRoom = secret;
    this.closeProvider();
    const topic = await signalingTopicFor(secret);
    if (attempt !== this.connectAttempt) return;
    const provider = new WebrtcProvider(topic, this.doc, {
      signaling: signalingUrls(this.config.signalingUrl),
      password: secret,
      peerOpts: { config: { iceServers: iceServersFor(this.config) } },
    });
    this.provider = provider;
    this.publishAuthor();
    const refresh = () => {
      this.peerCount = Math.max(0, provider.awareness.getStates().size - 1);
      this.relayState = relayStateOf(provider.signalingConns);
      this.onChange();
    };
    provider.on("status", refresh);
    provider.on("peers", refresh);
    provider.awareness.on("change", refresh);
    this.relayTimer = setInterval(() => {
      if (relayStateOf(provider.signalingConns) !== this.relayState) refresh();
    }, relayCheckInterval);
    refresh();
  }

  private closeProvider() {
    if (this.relayTimer !== null) clearInterval(this.relayTimer);
    this.relayTimer = null;
    this.provider?.destroy();
    this.provider = null;
    this.relayState = "connecting";
  }

  publishAuthor() {
    const identity = this.author();
    this.provider?.awareness.setLocalStateField("author", {
      id: identity.id,
      name: identity.name,
      color: presenceColor(identity.id),
    });
  }

  /** The client ids of every writer in the joined room, this one included; empty while local. */
  roomClientIds(): number[] {
    return this.provider ? [...this.provider.awareness.getStates().keys()] : [];
  }

  presences(): CollaboratorPresence[] {
    if (!this.provider) return [];
    return remotePresencesFrom(this.provider.awareness.getStates(), this.doc.clientID);
  }

  setCursor(paragraphId: string, anchor: number, head: number) {
    this.provider?.awareness.setLocalStateField("cursor", { paragraphId, anchor, head });
  }

  clearCursor() {
    this.provider?.awareness.setLocalStateField("cursor", null);
  }

  setPointer(x: number, y: number, page: number) {
    this.provider?.awareness.setLocalStateField("pointer", { x, y, page });
  }

  clearPointer() {
    this.provider?.awareness.setLocalStateField("pointer", null);
  }

  disconnect() {
    this.connectAttempt++;
    this.closeProvider();
    this.joinedRoom = null;
    this.peerCount = 0;
    this.onChange();
  }

  destroy() {
    this.connectAttempt++;
    this.closeProvider();
  }
}
