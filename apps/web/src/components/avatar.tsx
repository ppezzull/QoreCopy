// A trader's profile picture, round like the ones on FOMO. The address picks one of the made-up pictures
// in public/traders, the same one on every page and paired with the banner.
import { pictureOf } from "@/lib/traits";

export function Avatar({ addr, size = 32 }: { addr: string; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static files, no resizing needed
    <img
      src={`/traders/pfp-${pictureOf(addr)}.jpg`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="shrink-0 rounded-full bg-raise object-cover"
      style={{ width: size, height: size }}
    />
  );
}
