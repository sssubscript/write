import { ComputerDesktopIcon } from "@heroicons/react/24/outline";
import { CheckBadgeIcon } from "@heroicons/react/24/solid";
import type { WriteConfig } from "../lib/config";
import { type DeviceIdentity, type IdentityProfile, renameIdentity } from "../lib/identity";
import { avatarUrlFor } from "./avatar";

type IdentityProps = {
  identity: DeviceIdentity | null;
  setIdentity: (identity: DeviceIdentity) => void;
  config: WriteConfig;
};

const authoritativeProfile = (identity: DeviceIdentity | null) =>
  identity?.identity?.assurance === "authoritative" ? identity.identity : null;

function IdentityName({
  identity,
  setIdentity,
  config,
  profile,
}: IdentityProps & { profile: IdentityProfile | null }) {
  if (profile?.profileUrl)
    return (
      <a href={profile.profileUrl} target="_blank" rel="noreferrer">
        {profile.fullName}
      </a>
    );
  if (!identity) return <strong>Creating identity…</strong>;
  return (
    <input
      aria-label="Local device username"
      className="identity-name-input"
      defaultValue={identity.name}
      onBlur={async (event) =>
        setIdentity(await renameIdentity(identity, event.currentTarget.value, config))
      }
    />
  );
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
    <button
      className="identity-sign-in-cta"
      type="button"
      onClick={() => window.location.assign(signInUrl)}
    >
      Sign In
    </button>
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
    </>
  );
}
