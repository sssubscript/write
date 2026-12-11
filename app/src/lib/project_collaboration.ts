import { WebrtcProvider } from "y-webrtc";
import type * as Y from "yjs";
import { signalingUrls, type WriteConfig } from "./config";
import type { DeviceIdentity } from "./identity";
import { iceServersFor, presenceColor, remotePresencesFrom } from "./project_presence";
import type { CollaboratorPresence } from "./project_types";
import { signalingTopicFor } from "./share_room";

/**
 * A project's collaboration room: the y-webrtc provider, the peer count, and the local author,
 * caret and pointer shared with collaborators through awareness.
 */
export class ProjectCollaboration {
  private provider: WebrtcProvider | null = null;
  private connectAttempt = 0;
  private peerCount = 0;
  private joinedRoom: string | null = null;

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

  /**
   * Joins the collaboration room for an invite secret. The secret never leaves the browser: the
   * signaling topic is a hash of it and it is the y-webrtc password that encrypts signaling and
   * BroadcastChannel messages, so relays can't join the room or read the draft.
   */
  async connect(secret: string) {
    const attempt = ++this.connectAttempt;
    this.joinedRoom = secret;
    this.provider?.destroy();
    this.provider = null;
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
      this.onChange();
    };
    provider.on("status", refresh);
    provider.on("peers", refresh);
    provider.awareness.on("change", refresh);
    refresh();
  }

  publishAuthor() {
    const identity = this.author();
    this.provider?.awareness.setLocalStateField("author", {
      id: identity.id,
      name: identity.name,
      color: presenceColor(identity.id),
    });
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

  setPointer(x: number, y: number) {
    this.provider?.awareness.setLocalStateField("pointer", { x, y });
  }

  clearPointer() {
    this.provider?.awareness.setLocalStateField("pointer", null);
  }

  disconnect() {
    this.connectAttempt++;
    this.provider?.destroy();
    this.provider = null;
    this.joinedRoom = null;
    this.peerCount = 0;
    this.onChange();
  }

  destroy() {
    this.connectAttempt++;
    this.provider?.destroy();
  }
}
