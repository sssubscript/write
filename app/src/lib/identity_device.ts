import { digest } from "./identity_encoding";

// The device keypair that signs this browser's records, persisted in IndexedDB.
export type StoredDevice = {
  id: string;
  name: string;
  publicKey: JsonWebKey;
  privateKey: CryptoKey;
};

type LegacyDevice = {
  id: string;
  name: string;
  publicKey: JsonWebKey;
  privateKey: JsonWebKey;
};

const storageKey = "subscript.editor.identity.v1";
const databaseName = "subscript-editor-identity";
const storeName = "device";
let volatileDevice: StoredDevice | null = null;
const deviceNameWords = [
  "amber",
  "atlas",
  "cinder",
  "juniper",
  "lumen",
  "marigold",
  "nova",
  "river",
  "sable",
  "wren",
];

const openStore = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const readStoredDevice = async (): Promise<StoredDevice | null> => {
  if (typeof indexedDB === "undefined") return volatileDevice;
  const database = await openStore();
  return new Promise<StoredDevice | null>((resolve, reject) => {
    const request = database
      .transaction(storeName, "readonly")
      .objectStore(storeName)
      .get("current");
    request.onsuccess = () => resolve((request.result as StoredDevice | undefined) || null);
    request.onerror = () => reject(request.error);
  }).finally(() => database.close());
};

export const writeStoredDevice = async (device: StoredDevice) => {
  if (typeof indexedDB === "undefined") {
    volatileDevice = device;
    return;
  }
  const database = await openStore();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(device, "current");
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
};

const createStoredDevice = async (): Promise<StoredDevice> => {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return {
    id: (await digest(publicKey)).slice(0, 22),
    name: `${deviceNameWords[Math.floor(Math.random() * deviceNameWords.length)]}-${deviceNameWords[Math.floor(Math.random() * deviceNameWords.length)]}-${crypto.randomUUID().slice(0, 4)}`,
    publicKey,
    privateKey: pair.privateKey,
  };
};

const migrateLegacyDevice = async (): Promise<StoredDevice | null> => {
  const stored = localStorage.getItem(storageKey);
  if (!stored) return null;
  const legacy = JSON.parse(stored) as LegacyDevice;
  if (!legacy.privateKey || !legacy.publicKey) return null;
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    legacy.privateKey,
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  const device = { id: legacy.id, name: legacy.name, publicKey: legacy.publicKey, privateKey };
  await writeStoredDevice(device);
  localStorage.setItem(
    storageKey,
    JSON.stringify({ id: device.id, name: device.name, publicKey: device.publicKey }),
  );
  return device;
};

export const loadStoredDevice = async () => {
  const existing = await readStoredDevice();
  if (existing) return existing;
  const migrated = await migrateLegacyDevice();
  if (migrated) return migrated;
  const created = await createStoredDevice();
  await writeStoredDevice(created);
  return created;
};
