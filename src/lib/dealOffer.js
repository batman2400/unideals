export const OFFER_TYPE_OPTIONS = [
  { value: "percentage_off", label: "Percentage Off" },
  { value: "flat_amount_off", label: "Flat Amount Off" },
  { value: "bogo", label: "Buy One Get One" },
  { value: "free_trial", label: "Free Trial / Free Period" },
  { value: "free_item", label: "Freebie / Combo" },
  { value: "stackable", label: "Stackable Percent" },
  { value: "custom", label: "Custom Offer" },
];

export const FREEBIE_KIND_OPTIONS = [
  { value: "item", label: "Free item" },
  { value: "upgrade", label: "Free size upgrade" },
  { value: "combo", label: "Student combo" },
];

export const OFFPEAK_DAY_OPTIONS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 7, label: "Sun" },
];

export function isOfferValueRequired(offerType, freebieKind = "item") {
  if (offerType === "bogo") return false;
  if (offerType === "free_item" && freebieKind === "upgrade") return false;
  return true;
}

export function getOfferValueLabel(offerType, freebieKind = "item") {
  switch (offerType) {
    case "percentage_off":
      return "Percent Value";
    case "stackable":
      return "Percent off full price";
    case "flat_amount_off":
      return "Amount Value";
    case "free_trial":
      return "Free Period";
    case "free_item":
      if (freebieKind === "upgrade") return "Upgrade note (optional)";
      if (freebieKind === "combo") return "Combo name and price";
      return "Free item";
    case "custom":
      return "Custom Offer Text";
    default:
      return "Offer Value";
  }
}

export function getOfferValuePlaceholder(offerType, freebieKind = "item") {
  switch (offerType) {
    case "percentage_off":
    case "stackable":
      return "Enter percent, e.g. 10";
    case "flat_amount_off":
      return "Enter amount, e.g. Rs. 500";
    case "free_trial":
      return "Enter period, e.g. 1 Month";
    case "free_item":
      if (freebieKind === "upgrade") return "Optional, e.g. any drink";
      if (freebieKind === "combo") return "e.g. Rs. 950 Student Combo";
      return "e.g. Iced Coffee";
    case "custom":
      return "Describe your offer";
    default:
      return "Enter offer value";
  }
}

export function buildOfferLabel(offerType, offerValue, freebieKind = "item") {
  const normalized = String(offerValue ?? "").trim();

  switch (offerType) {
    case "percentage_off":
    case "stackable": {
      const numberOnly = normalized.replace(/%/g, "");
      return numberOnly ? `${numberOnly}% OFF` : "";
    }
    case "free_item":
      if (freebieKind === "upgrade") return "FREE SIZE UPGRADE";
      if (freebieKind === "combo") return normalized;
      return normalized ? `FREE ${normalized}` : "";
    case "flat_amount_off":
      return normalized ? `${normalized} OFF` : "";
    case "bogo":
      return "BUY 1 GET 1";
    case "free_trial":
      return normalized ? `FREE ${normalized}` : "";
    case "custom":
      return normalized;
    default:
      return normalized;
  }
}

export function parseOfferLabel(offerLabel) {
  const normalized = String(offerLabel ?? "").trim();

  if (!normalized) {
    return {
      offerType: "percentage_off",
      offerValue: "",
    };
  }

  const percentageMatch = normalized.match(/^(\d+(?:\.\d+)?)\s*%\s*OFF$/i);
  if (percentageMatch) {
    return {
      offerType: "percentage_off",
      offerValue: percentageMatch[1],
    };
  }

  if (/^buy\s*1\s*get\s*1$/i.test(normalized) || /^bogo$/i.test(normalized)) {
    return {
      offerType: "bogo",
      offerValue: "",
    };
  }

  const freeMatch = normalized.match(/^FREE\s+(.+)$/i);
  if (freeMatch) {
    const freeValue = freeMatch[1].trim();
    const likelyTrial =
      /\b(months?|weeks?|days?|hours?|hrs?|mins?|minutes?|sessions?|class(?:es)?|terms?|semesters?|years?|trials?|subscriptions?|pass(?:es)?)\b/i.test(
        freeValue,
      );

    return {
      offerType: likelyTrial ? "free_trial" : "free_item",
      offerValue: freeValue,
    };
  }

  const flatMatch = normalized.match(/^(.+?)\s+OFF$/i);
  if (flatMatch) {
    return {
      offerType: "flat_amount_off",
      offerValue: flatMatch[1].trim(),
    };
  }

  return {
    offerType: "custom",
    offerValue: normalized,
  };
}

/** Percent 1–100, flat amount > 0. Empty string means valid. */
export function validateOfferValue(offerType, offerValue, freebieKind = "item") {
  if (!isOfferValueRequired(offerType, freebieKind)) return "";

  const raw = String(offerValue ?? "").trim();
  if (!raw) return "Please enter an offer value.";

  if (offerType === "percentage_off" || offerType === "stackable") {
    const n = Number(raw.replace(/%/g, "").replace(/,/g, "").trim());
    if (!Number.isFinite(n) || n < 1 || n > 100) {
      return "Percent off must be between 1 and 100.";
    }
  }

  if (offerType === "flat_amount_off") {
    if (raw.includes("-")) {
      return "Flat amount off must be greater than 0.";
    }
    const n = Number(raw.replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(n) || n <= 0) {
      return "Flat amount off must be greater than 0.";
    }
  }

  return "";
}

/**
 * End must be on or after start. If there is no start, end must be in the future.
 * `requireFutureEnd` also rejects an end that is already past when a start is set.
 */
export function validateSchedule(startValue, endValue, options = {}) {
  const start = startValue ? new Date(startValue) : null;
  const end = endValue ? new Date(endValue) : null;
  const startOk = start && !Number.isNaN(start.getTime());
  const endOk = end && !Number.isNaN(end.getTime());

  if (startValue && !startOk) return "Invalid start date.";
  if (endValue && !endOk) return "Invalid end date.";

  if (startOk && endOk && end.getTime() < start.getTime()) {
    return "End date must be on or after the start date.";
  }

  if (
    endOk &&
    end.getTime() <= Date.now() &&
    (!startValue || options.requireFutureEnd)
  ) {
    return "End date must be in the future.";
  }

  return "";
}

const TRAILING_STUDENT_OFFER = /(?:\s*[,.:;\-–—]?\s*)?student offer[.!?]*\s*$/i;

/** Compare deal lines after trimming a trailing "student offer." suffix. */
export function normalizeDealCopy(value) {
  return String(value ?? "")
    .replace(TRAILING_STUDENT_OFFER, "")
    .replace(/[\s.,;:!?…\-–—]+$/g, "")
    .trim()
    .toLowerCase();
}

/** True when a subtitle or description repeats the title or discount. */
export function isRedundantDealCopy(value, ...against) {
  const normalized = normalizeDealCopy(value);
  if (!normalized) return true;
  return against.some((item) => normalizeDealCopy(item) === normalized);
}

const COLOMBO_OFFSET_MS = 330 * 60 * 1000;
const DAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_LONG = [
  "",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export const REGULAR_PRICE_NOTE =
  "Valid on regular-priced items; not combinable with bank card promos";
export const FREEBIE_NOTE =
  "Not combinable with other offers or bank card promos";

export function emptyOfferDraft() {
  return {
    offerType: "percentage_off",
    offerValue: "",
    freebieKind: "item",
    minSpend: "",
    saleExtraPercent: "",
    offpeakEnabled: false,
    offpeakDays: [],
    offpeakStart: "",
    offpeakEnd: "",
  };
}

function timeInputValue(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "").trim());
  if (!match) return "";
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

function toDraftNumber(value) {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function offerDraftFromRow(row) {
  const parsed = parseOfferLabel(String(row?.discount ?? ""));
  const freebieKind = ["item", "upgrade", "combo"].includes(row?.freebie_kind)
    ? row.freebie_kind
    : null;
  const saleExtra = toDraftNumber(row?.sale_extra_percent);
  const minSpend = toDraftNumber(row?.min_spend);
  const days = Array.isArray(row?.offpeak_days)
    ? row.offpeak_days.map(Number).filter((day) => day >= 1 && day <= 7)
    : [];
  const start = timeInputValue(row?.offpeak_start);
  const end = timeInputValue(row?.offpeak_end);
  let offerType = parsed.offerType;
  let offerValue = parsed.offerValue;
  let kind = "item";

  if (freebieKind) {
    offerType = "free_item";
    kind = freebieKind;
    if (freebieKind === "combo") offerValue = String(row.discount ?? "").trim();
    if (freebieKind === "upgrade") offerValue = "";
  } else if (saleExtra != null) {
    offerType = "stackable";
  }

  return {
    offerType,
    offerValue,
    freebieKind: kind,
    minSpend: minSpend == null ? "" : String(minSpend),
    saleExtraPercent: saleExtra == null ? "" : String(saleExtra),
    offpeakEnabled: days.length > 0 && Boolean(start) && Boolean(end),
    offpeakDays: days,
    offpeakStart: start,
    offpeakEnd: end,
  };
}

export function parsePositiveAmount(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return null;
  const amount = Number(trimmed.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return amount;
}

export function parsePercent(value) {
  const trimmed = String(value ?? "").trim().replace(/%/g, "");
  if (!trimmed) return null;
  const percent = Number(trimmed);
  if (!Number.isFinite(percent) || percent < 1 || percent > 100) return null;
  return percent;
}

export function parseClockMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function clockToSql(value) {
  const minutes = parseClockMinutes(value);
  if (minutes == null) return null;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`;
}

export function validateOfferDraft(draft) {
  const valueError = validateOfferValue(
    draft.offerType,
    draft.offerValue,
    draft.freebieKind,
  );
  if (valueError) return valueError;
  if (!buildOfferLabel(draft.offerType, draft.offerValue, draft.freebieKind).trim()) {
    return "Please choose the offer details.";
  }
  if (draft.offerType === "stackable" && parsePercent(draft.saleExtraPercent) == null) {
    return "Extra percent off sale items must be a number between 1 and 100.";
  }
  if (String(draft.minSpend ?? "").trim() && parsePositiveAmount(draft.minSpend) == null) {
    return "Minimum bill must be a positive amount in Rs.";
  }
  if (draft.offpeakEnabled) {
    if (!draft.offpeakDays?.length) return "Choose at least one off-peak day.";
    const start = parseClockMinutes(draft.offpeakStart);
    const end = parseClockMinutes(draft.offpeakEnd);
    if (start == null || end == null) {
      return "Off-peak hours must use 24-hour time, such as 14:00 and 17:00.";
    }
    if (start >= end) {
      return "Off-peak end time must be later than the start time on the same day.";
    }
  }
  return "";
}

export function offerColumnPayload(draft) {
  const discount = buildOfferLabel(
    draft.offerType,
    draft.offerValue,
    draft.freebieKind,
  );
  const startMinutes = parseClockMinutes(draft.offpeakStart);
  const endMinutes = parseClockMinutes(draft.offpeakEnd);
  const offpeakReady =
    draft.offpeakEnabled &&
    draft.offpeakDays?.length > 0 &&
    clockToSql(draft.offpeakStart) != null &&
    clockToSql(draft.offpeakEnd) != null &&
    startMinutes < endMinutes;

  return {
    discount,
    min_spend: String(draft.minSpend ?? "").trim()
      ? parsePositiveAmount(draft.minSpend)
      : null,
    sale_extra_percent:
      draft.offerType === "stackable" ? parsePercent(draft.saleExtraPercent) : null,
    freebie_kind: draft.offerType === "free_item" ? draft.freebieKind : null,
    offpeak_days: offpeakReady
      ? [...new Set(draft.offpeakDays)]
          .filter((day) => day >= 1 && day <= 7)
          .sort((a, b) => a - b)
      : null,
    offpeak_start: offpeakReady ? clockToSql(draft.offpeakStart) : null,
    offpeak_end: offpeakReady ? clockToSql(draft.offpeakEnd) : null,
  };
}

export function colomboParts(date) {
  const shifted = new Date(date.getTime() + COLOMBO_OFFSET_MS);
  const utcDay = shifted.getUTCDay();
  return {
    isoDay: utcDay === 0 ? 7 : utcDay,
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

export function isOfferWindowOpen(deal, now = new Date()) {
  const days = deal?.offpeakDays ?? [];
  const start = parseClockMinutes(timeInputValue(deal?.offpeakStart));
  const end = parseClockMinutes(timeInputValue(deal?.offpeakEnd));
  if (!days.length || start == null || end == null) return true;
  const { isoDay, minutes } = colomboParts(now);
  return days.includes(isoDay) && minutes >= start && minutes < end;
}

function clockParts(value) {
  const minutes = parseClockMinutes(timeInputValue(value));
  if (minutes == null) return null;
  const hour = Math.floor(minutes / 60);
  return {
    hour12: hour % 12 || 12,
    minute: minutes % 60,
    period: hour >= 12 ? "PM" : "AM",
  };
}

function formatClock(value, alwaysMinutes) {
  const parts = clockParts(value);
  if (!parts) return "";
  const minuteText =
    alwaysMinutes || parts.minute !== 0
      ? `:${String(parts.minute).padStart(2, "0")}`
      : "";
  return `${parts.hour12}${minuteText} ${parts.period}`;
}

function formatDaySpan(days) {
  const sorted = [...new Set(days)].filter((day) => day >= 1 && day <= 7).sort((a, b) => a - b);
  const runs = [];
  for (const day of sorted) {
    const last = runs[runs.length - 1];
    if (last && day === last[last.length - 1] + 1) last.push(day);
    else runs.push([day]);
  }
  return runs
    .map((run) => {
      if (run.length >= 3) return `${DAY_SHORT[run[0]]}–${DAY_SHORT[run[run.length - 1]]}`;
      return run.map((day) => DAY_SHORT[day]).join(", ");
    })
    .join(", ");
}

function formatCompactHours(start, end) {
  const startParts = clockParts(start);
  const endParts = clockParts(end);
  if (!startParts || !endParts) return "";
  if (startParts.minute === 0 && endParts.minute === 0) {
    if (startParts.period === endParts.period) {
      return `${startParts.hour12}–${endParts.hour12} ${endParts.period}`;
    }
    return `${startParts.hour12} ${startParts.period}–${endParts.hour12} ${endParts.period}`;
  }
  return `${formatClock(start, true)}–${formatClock(end, true)}`;
}

function formatRs(amount) {
  const [whole, fraction] = (
    Number.isInteger(amount) ? String(amount) : amount.toFixed(2)
  ).split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `Rs. ${fraction ? `${withCommas}.${fraction}` : withCommas}`;
}

function headlinePercent(discount) {
  const match = /^(\d+(?:\.\d+)?)\s*%/i.exec(String(discount ?? "").trim());
  return match?.[1] ?? "";
}

export function compactOfferTagline(deal) {
  const parts = [];
  if (deal?.saleExtraPercent != null) {
    parts.push(`or +${deal.saleExtraPercent}% on sale items`);
  }
  if (deal?.minSpend != null) parts.push(`Min ${formatRs(deal.minSpend)}`);
  if (deal?.offpeakDays?.length && deal.offpeakStart && deal.offpeakEnd) {
    const days = formatDaySpan(deal.offpeakDays);
    const hours = formatCompactHours(deal.offpeakStart, deal.offpeakEnd);
    if (days && hours) parts.push(`${days} ${hours}`);
  }
  return parts.join(" · ");
}

export function fullOfferTerms(deal) {
  const lines = [];
  if (deal?.saleExtraPercent != null) {
    const regular = headlinePercent(deal.discount);
    const extra = deal.saleExtraPercent;
    lines.push(
      regular
        ? `${regular}% off full price, or an extra ${extra}% off sale items`
        : `An extra ${extra}% off sale items`,
    );
  }
  if (deal?.minSpend != null) lines.push(`On bills over ${formatRs(deal.minSpend)}`);
  if (deal?.offpeakDays?.length && deal.offpeakStart && deal.offpeakEnd) {
    const days = formatDaySpan(deal.offpeakDays);
    const start = formatClock(deal.offpeakStart, true);
    const end = formatClock(deal.offpeakEnd, true);
    if (days && start && end) lines.push(`${days}, ${start} – ${end}`);
  }
  return lines;
}

export function defaultOfferNote(deal) {
  if (deal?.saleExtraPercent != null) return null;
  if (["item", "upgrade", "combo"].includes(deal?.freebieKind)) return FREEBIE_NOTE;
  return REGULAR_PRICE_NOTE;
}

export function nextOfferWindowLabel(deal, now = new Date()) {
  const days = [...new Set(deal?.offpeakDays ?? [])]
    .filter((day) => day >= 1 && day <= 7)
    .sort((a, b) => a - b);
  const start = timeInputValue(deal?.offpeakStart);
  if (!days.length || !start || parseClockMinutes(start) == null) return null;
  if (isOfferWindowOpen(deal, now)) return null;
  const { isoDay, minutes } = colomboParts(now);
  const startMinutes = parseClockMinutes(start);
  let nextDay = null;
  if (days.includes(isoDay) && minutes < startMinutes) nextDay = isoDay;
  if (nextDay == null) nextDay = days.find((day) => day > isoDay) ?? days[0];
  const when = nextDay === isoDay ? "today" : DAY_LONG[nextDay];
  return `Next: ${when}, ${formatClock(start, true)}`;
}
