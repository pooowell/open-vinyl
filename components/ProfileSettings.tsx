"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, Disc3, Speaker, X } from "lucide-react";
import SocialShell from "@/components/SocialShell";
import { apiRequest } from "@/lib/library-client";
import { profileSchema, type Profile, type ProfileFields } from "@/lib/social";
import { searchEquipment, type EquipmentKind } from "@/lib/equipment";
function PhotoEditor({
  kind,
  username,
  initial,
}: {
  kind: "avatar" | EquipmentKind;
  username: string;
  initial?: string;
}) {
  const [src, setSrc] = useState(initial),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function change(file?: File) {
    if (!file) return;
    if (file.size > 4_000_000) {
      setError("Choose a photo smaller than 4 MB.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/profile-media?kind=${kind}`, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setSrc(
        `/api/profile-media?username=${encodeURIComponent(username)}&kind=${kind}&v=${Date.now()}`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/profile-media?kind=${kind}`, {
        method: "DELETE",
      });
      if (!r.ok) throw new Error("Couldn’t remove photo.");
      setSrc(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="photo-editor">
      <div className={`setup-photo ${kind === "avatar" ? "avatar-photo" : ""}`}>
        {src ? (
          <Image src={src} alt={`${kind} photo`} fill sizes="160px" />
        ) : kind === "turntable" ? (
          <Disc3 size={35} strokeWidth={1} />
        ) : kind === "speakers" ? (
          <Speaker size={35} strokeWidth={1} />
        ) : (
          <Camera size={30} strokeWidth={1} />
        )}
      </div>
      <div>
        <label className="button">
          <Camera size={15} />
          {busy ? "Saving…" : src ? "Change photo" : "Add photo"}
          <input
            type="file"
            className="visually-hidden"
            aria-label={`Upload ${kind} photo`}
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => {
              void change(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {src && (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={remove}
          >
            Remove photo
          </button>
        )}
        <p className="form-help">
          JPG, PNG or WebP · up to 4 MB
          <br />
          Photos save immediately.
        </p>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
function EquipmentEditor({
  kind,
  value,
  onChange,
  profile,
}: {
  kind: EquipmentKind;
  value: ProfileFields["turntable"];
  onChange: (value: ProfileFields["turntable"]) => void;
  profile: Profile;
}) {
  const [open, setOpen] = useState(false);
  const models = searchEquipment(kind, value.model);
  return (
    <section className="settings-section">
      <h2>{kind === "turntable" ? "Turntable" : "Speakers"}</h2>
      <PhotoEditor
        kind={kind}
        username={profile.username}
        initial={profile.media[kind]}
      />
      <div
        className="equipment-search"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
      >
        <label>
          {kind === "turntable" ? "Turntable model" : "Speaker model"}
          <input
            value={value.model}
            maxLength={120}
            placeholder="Search by brand or model"
            autoComplete="off"
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
            }}
            onChange={(e) => {
              onChange({ model: e.target.value, url: "" });
              setOpen(true);
            }}
          />
        </label>
        {open && (
          <div id={`${kind}-suggestions`} className="equipment-results">
            <span className="eyebrow">Suggested models</span>
            {models.map((m) => (
              <button
                type="button"
                key={m.model}
                onClick={() => {
                  onChange({ model: m.model, url: m.url });
                  setOpen(false);
                }}
              >
                {m.model}
              </button>
            ))}
            {value.model.trim() && (
              <button type="button" onClick={() => setOpen(false)}>
                Use “{value.model.trim()}” as a custom model
              </button>
            )}
            {!models.length && !value.model.trim() && (
              <p className="form-help">Enter a brand or model.</p>
            )}
          </div>
        )}
      </div>
      <label>
        Product link <span className="muted">Optional</span>
        <input
          type="url"
          placeholder="https://"
          value={value.url}
          maxLength={1000}
          onChange={(e) => onChange({ ...value, url: e.target.value })}
        />
      </label>
      {value.model && (
        <button
          className="text-button"
          type="button"
          onClick={() => onChange({ model: "", url: "" })}
        >
          <X size={14} />
          Clear model
        </button>
      )}
    </section>
  );
}
export default function ProfileSettings({
  initial,
  blockedUsers,
}: {
  initial: Profile;
  blockedUsers: string[];
}) {
  const router = useRouter();
  const [fields, setFields] = useState<ProfileFields>(
      profileSchema.parse(initial),
    ),
    [version, setVersion] = useState(initial.version),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [blocks, setBlocks] = useState(blockedUsers);
  function field<K extends keyof ProfileFields>(
    key: K,
    value: ProfileFields[K],
  ) {
    setFields((old) => ({ ...old, [key]: value }));
    setSaved(false);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const parsed = profileSchema.safeParse(fields);
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      const result = await apiRequest<{ version: number }>("/api/social", {
        kind: "profile",
        profile: parsed.data,
        version,
      });
      setVersion(result.version);
      setSaved(true);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function unblock(username: string) {
    setError("");
    try {
      await apiRequest("/api/social", {
        kind: "block",
        username,
        blocked: false,
      });
      setBlocks(blocks.filter((b) => b !== username));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <SocialShell username={initial.username} active="settings">
      <div className="social-page-heading">
        <div>
          <span className="eyebrow">@{initial.username}</span>
          <h1>Settings</h1>
        </div>
        <Link className="button" href={`/u/${initial.username}`}>
          View profile
        </Link>
      </div>
      <form className="settings-form" onSubmit={submit}>
        <section className="settings-section">
          <h2>Profile</h2>
          <PhotoEditor
            kind="avatar"
            username={initial.username}
            initial={initial.media.avatar}
          />
          <label>
            Display name
            <input
              maxLength={60}
              value={fields.displayName}
              onChange={(e) => field("displayName", e.target.value)}
              placeholder={initial.username}
            />
          </label>
          <label>
            Bio
            <textarea
              rows={3}
              maxLength={240}
              value={fields.bio}
              onChange={(e) => field("bio", e.target.value)}
              placeholder="Optional"
            />
          </label>
        </section>
        <section className="settings-section">
          <h2>Sharing</h2>
          <label className="check-label">
            <input
              type="checkbox"
              checked={fields.visibility === "public"}
              onChange={(e) =>
                field("visibility", e.target.checked ? "public" : "private")
              }
            />
            Public profile and collection
          </label>
          <p className="form-help">
            Anyone with your link can see your collection, reviews, ratings and
            setup. Private notes, condition and values stay private.
          </p>
          <label className="check-label">
            <input
              type="checkbox"
              checked={fields.showWishlist}
              onChange={(e) => field("showWishlist", e.target.checked)}
            />
            Show my wishlist
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={fields.shareAdds}
              onChange={(e) => field("shareAdds", e.target.checked)}
            />
            Share new additions in followers’ feeds
          </label>
        </section>
        <EquipmentEditor
          kind="turntable"
          value={fields.turntable}
          onChange={(v) => field("turntable", v)}
          profile={initial}
        />
        <EquipmentEditor
          kind="speakers"
          value={fields.speakers}
          onChange={(v) => field("speakers", v)}
          profile={initial}
        />
        <div className="settings-save">
          {error && (
            <p role="alert" className="inline-error">
              {error}
            </p>
          )}
          <button className="button primary" disabled={busy}>
            {busy ? "Saving…" : "Save settings"}
          </button>
          {saved && <span role="status">Saved</span>}
        </div>
      </form>
      {blocks.length > 0 && (
        <section className="settings-section">
          <h2>Blocked profiles</h2>
          {blocks.map((u) => (
            <div className="block-row" key={u}>
              <span>@{u}</span>
              <button className="button" onClick={() => unblock(u)}>
                Unblock
              </button>
            </div>
          ))}
        </section>
      )}
      <button
        className="text-button"
        onClick={async () => {
          await apiRequest("/api/auth/sign-out", {});
          router.push("/signin");
          router.refresh();
        }}
      >
        Sign out
      </button>
    </SocialShell>
  );
}
