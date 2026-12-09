export type IdentityAssurance = "authoritative" | "self-issued";

export type IdentityProfile = {
  subject: string;
  fullName: string;
  username?: string;
  avatarUrl?: string;
  profileUrl?: string;
  issuer: string;
  jwksUri?: string;
  assurance: IdentityAssurance;
  assertion: string;
  expiresAt: number;
};

export type Author = {
  id: string;
  name: string;
  publicKey: JsonWebKey;
  identity?: IdentityProfile;
};

export type DeviceIdentity = Author & {
  privateKey: CryptoKey;
  idp: {
    /** `pending` while the provider has yet to answer and the device identity stands in. */
    status: "authoritative" | "signed-out" | "error" | "pending";
    message?: string;
    signInUrl?: string;
    csrfToken?: string;
  };
};

export type Signed<T> = {
  payload: T;
  author: Author;
  signature: string;
  algorithm: "Ed25519";
};
