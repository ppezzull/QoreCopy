"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/toast";
import { PICTURES } from "@/lib/traits";

// Your own page: pick a profile picture and a banner from the ones the app ships. Saved by the daemon,
// seen by everyone. Nothing is uploaded.
export function ProfileEditor({ picture, banner }: { picture: number; banner: number }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pic, setPic] = useState(picture);
  const [ban, setBan] = useState(banner);
  const [saving, setSaving] = useState(false);
  // Shown in the dialog: a toast would sit under the modal, where nobody sees it.
  const [error, setError] = useState<string | null>(null);
  const all = Array.from({ length: PICTURES }, (_, i) => i + 1);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/me/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ picture: pic, banner: ban }) });
      if (!res.ok) throw new Error(String(res.status));
      toast("Profile saved", "ok");
      dialog.current?.close();
      router.refresh();
    } catch {
      setError("Could not save the profile. Try again in a moment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => {
          setPic(picture);
          setBan(banner);
          setError(null);
          dialog.current?.showModal();
        }}
      >
        Edit profile
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="profile-editor-title"
        className="m-auto w-[min(640px,calc(100vw-32px))] rounded-xl border border-edge bg-panel p-0 text-chalk backdrop:bg-black/70"
      >
        <div className="max-h-[85vh] overflow-y-auto p-5">
          <h2 id="profile-editor-title" className="text-lg font-semibold">
            Edit profile
          </h2>
          {/* eslint-disable-next-line @next/next/no-img-element -- static file */}
          <img src={`/traders/banner-${ban}.jpg`} alt="" className="mt-4 h-[90px] w-full rounded-lg object-cover" />
          <fieldset className="mt-5">
            <legend className="text-sm font-semibold">Profile picture</legend>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {all.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={pic === n}
                  aria-label={`Picture ${n}`}
                  onClick={() => setPic(n)}
                  className={`aspect-square overflow-hidden rounded-full ring-2 ring-offset-2 ring-offset-panel transition ${pic === n ? "ring-brand" : "ring-transparent hover:ring-edge"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- static file */}
                  <img src={`/traders/pfp-${n}.jpg`} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="mt-5">
            <legend className="text-sm font-semibold">Banner</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {all.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={ban === n}
                  aria-label={`Banner ${n}`}
                  onClick={() => setBan(n)}
                  className={`overflow-hidden rounded-lg ring-2 ring-offset-2 ring-offset-panel transition ${ban === n ? "ring-brand" : "ring-transparent hover:ring-edge"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- static file */}
                  <img src={`/traders/banner-${n}.jpg`} alt="" className="h-12 w-full object-cover" />
                </button>
              ))}
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="mt-4 text-sm text-blood">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="button" className="btn btn-blue" disabled={saving} onClick={() => void save()}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
