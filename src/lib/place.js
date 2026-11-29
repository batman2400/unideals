export const LOCATION_NAME_MAX = 120;
export const LOCATION_ADDRESS_MAX = 240;

/** Human-readable one-liner, e.g. "Cargills Food City, 12 Galle Rd, Colombo". */
export function formatPlace({ name, address } = {}) {
  const parts = [name?.trim(), address?.trim()].filter(Boolean);
  if (
    parts.length === 2 &&
    parts[1].toLowerCase().startsWith(parts[0].toLowerCase())
  ) {
    return parts[1];
  }
  return parts.join(", ");
}

/** Google Maps search URL, or null when there is nothing to search. */
export function buildMapsUrl(place) {
  const query = formatPlace(place);
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Returns an error message when a required location is incomplete.
 * Stores need a name and a street address. Events need a venue name only.
 */
export function validateLocation(
  place,
  { required = false, requireAddress = required, subject = "Location" } = {},
) {
  const name = place?.name?.trim() ?? "";
  const address = place?.address?.trim() ?? "";

  if (name.length > LOCATION_NAME_MAX) {
    return `${subject} name must be ${LOCATION_NAME_MAX} characters or fewer.`;
  }
  if (address.length > LOCATION_ADDRESS_MAX) {
    return `Address must be ${LOCATION_ADDRESS_MAX} characters or fewer.`;
  }
  if (required && !name) {
    return `${subject} name is required.`;
  }
  if (requireAddress && !address) {
    return "Address is required so students can find you in Maps.";
  }
  return "";
}

export function eventIsOnline(event) {
  return Boolean(event?.is_online ?? event?.isOnline);
}

/** Card and list label. Empty when an in-person event has no venue yet. */
export function eventPlaceLabel(event) {
  if (eventIsOnline(event)) return "Online event";
  return event?.location_name?.trim() || event?.locationName?.trim() || "";
}
