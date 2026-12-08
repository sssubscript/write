import { ComputerDesktopIcon } from "@heroicons/react/24/outline";
import { CheckBadgeIcon } from "@heroicons/react/24/solid";
import { useEffect, useRef, useState } from "react";
import type { WriteConfig } from "../lib/config";
import { type DeviceIdentity, type IdentityProfile, renameIdentity } from "../lib/identity";
import { startSignIn } from "../lib/sign_in_return";
import { avatarUrlFor } from "./avatar";

type IdentityProps = {
  identity: DeviceIdentity | null;
  onRenameIdentity: (pending: Promise<DeviceIdentity>) => void;
  config: WriteConfig;
};

const authoritativeProfile = (identity: DeviceIdentity | null) =>
  identity?.identity?.assurance === "authoritative" ? identity.identity : null;

const isSaveShortcut = (event: React.KeyboardEvent) =>
  (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s";

function NameInput({
  identity,
  onRenameIdentity,
  config,
}: IdentityProps & { identity: DeviceIdentity }) {
  const [nameDraft, setNameDraft] = useState(identity.name);
  // Set by Escape so the blur it triggers discards the draft instead of saving it.
  const cancelEdit = useRef(false);

  useEffect(() => {
    setNameDraft(identity.name);
  }, [identity.name]);

  const handleBlur = () => {
    const cancelled = cancelEdit.current;
    cancelEdit.current = false;
    const name = nameDraft.trim();
    // A blank name keeps the current one, so show the name actually in use.
    if (cancelled || !name || name === identity.name) {
      setNameDraft(identity.name);
      return;
    }
    setNameDraft(name);
    onRenameIdentity(renameIdentity(identity, name, config));
  };

  const handleKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // Blurring saves the rename before Ctrl/Cmd+S reaches the editor, so the version is signed with it.
    if (event.key === "Enter" || isSaveShortcut(event)) event.currentTarget.blur();
    if (event.key === "Escape") {
      cancelEdit.current = true;
      setNameDraft(identity.name);
      event.currentTarget.blur();
    }
  };

  return (
    <input
      aria-label="Local device username"
      className="identity-name-input"
      value={nameDraft}
      onChange={(event) => {
        cancelEdit.current = false;
        setNameDraft(event.currentTarget.value);
      }}
      onBlur={handleBlur}
      onKeyDown={handleKey}
    />
  );
}

function IdentityName({
  identity,
  profile,
  ...props
}: IdentityProps & { profile: IdentityProfile | null }) {
  if (profile?.profileUrl)
    return (
      <a href={profile.profileUrl} target="_blank" rel="noreferrer">
        {profile.fullName}
      </a>
    );
  // The account's name belongs to the provider; only the device name can be edited here.
  if (profile) return <strong>{profile.fullName}</strong>;
  if (!identity) return <strong>Creating identity…</strong>;
  return <NameInput {...props} identity={identity} />;
}

function IdentityBadge({
  identity,
  profile,
}: {
  identity: DeviceIdentity | null;
  profile: IdentityProfile | null;
}) {
  if (profile) return <CheckBadgeIcon className="identity-verified-badge" aria-label="Verified" />;
  if (!identity) return null;
  return <ComputerDesktopIcon className="identity-verified-badge" aria-label="Local device" />;
}

function SignInButton({ identity }: { identity: DeviceIdentity | null }) {
  const signInUrl = identity?.idp.signInUrl;
  if (!signInUrl || authoritativeProfile(identity)) return null;
  return (
    <button className="identity-sign-in-cta" type="button" onClick={() => startSignIn(signInUrl)}>
      Sign In
    </button>
  );
}

/** Why Write signs as the local device when the provider couldn't confirm the account. */
function IdentityMessage({ identity }: { identity: DeviceIdentity | null }) {
  if (!identity?.idp.message) return null;
  return (
    <div className="identity-status identity-status-error" role="status">
      {identity.idp.message}
    </div>
  );
}

/** The signed-in account, or this device's local identity, at the foot of the scene panel. */
export function IdentityCard(props: IdentityProps) {
  const { identity } = props;
  const profile = authoritativeProfile(identity);
  return (
    <>
      <SignInButton identity={identity} />
      <div className="local-card">
        {identity ? (
          <img
            className="identity-avatar"
            src={avatarUrlFor(identity)}
            alt={`${profile?.fullName || "Local device"} avatar`}
          />
        ) : (
          <span className="key-glyph">⌁</span>
        )}
        <div>
          <span className="identity-name">
            <IdentityName {...props} profile={profile} />
            <IdentityBadge identity={identity} profile={profile} />
          </span>
          <span>{profile?.username ? `@${profile.username}` : ""}</span>
        </div>
      </div>
      <IdentityMessage identity={identity} />
    </>
  );
}
