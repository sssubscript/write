import type { WriteConfig } from "./config";
import type { CollaboratorPresence } from "./project_types";

export const presenceColor = (identityId: string) => {
  let hash = 0;
  for (const character of identityId) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return `hsl(${Math.abs(hash) % 360} 68% 58%)`;
};

export const iceServersFor = (
  config: Pick<WriteConfig, "stunUrl" | "turnUrl" | "turnUsername" | "turnCredential">,
) => {
  const iceServers: RTCIceServer[] = [{ urls: config.stunUrl }];
  if (config.turnUrl) {
    iceServers.push({
      urls: config.turnUrl,
      username: config.turnUsername,
      credential: config.turnCredential,
    });
  }
  return iceServers;
};

export const remotePresencesFrom = (
  states: Map<number, Record<string, unknown>>,
  ownClientId: number,
): CollaboratorPresence[] =>
  [...states].flatMap(([clientId, state]) => {
    if (clientId === ownClientId || !state.author) return [];
    return [{ clientId, ...state } as CollaboratorPresence];
  });
