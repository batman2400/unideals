import { buildMapsUrl, formatPlace } from "../lib/place";

/**
 * Detail-page location block. Tapping opens the place in Google Maps.
 */
export default function PlaceRow({
  label,
  name,
  address,
  emptyText = "Location TBA",
}) {
  const cleanName = name?.trim() || "";
  const cleanAddress = address?.trim() || "";
  const hasPlace = Boolean(cleanName || cleanAddress);
  const mapsUrl = buildMapsUrl({ name: cleanName, address: cleanAddress });
  const mapsLabel = formatPlace({ name: cleanName, address: cleanAddress });

  const content = (
    <>
      <span className="material-symbols-outlined mt-0.5 text-primary">
        location_on
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
          {label}
        </span>
        <span className="mt-0.5 block font-medium text-on-background">
          {hasPlace ? cleanName || cleanAddress : emptyText}
        </span>
        {cleanName && cleanAddress ? (
          <span className="mt-0.5 block text-sm text-on-surface-variant">
            {cleanAddress}
          </span>
        ) : null}
        {mapsUrl ? (
          <span className="mt-1 block text-xs font-bold text-primary">
            Open in Maps
          </span>
        ) : null}
      </span>
      {mapsUrl ? (
        <span className="material-symbols-outlined text-on-surface-variant">
          chevron_right
        </span>
      ) : null}
    </>
  );

  const className =
    "flex items-start gap-3 rounded-2xl border border-outline-variant/20 bg-surface p-4 text-left shadow-sm transition-colors";

  if (!mapsUrl) {
    return <div className={className}>{content}</div>;
  }

  return (
    <a
      href={mapsUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label}: ${mapsLabel}. Open in Maps`}
      className={`${className} hover:border-primary/40`}
    >
      {content}
    </a>
  );
}
