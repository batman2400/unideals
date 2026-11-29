import {
  FREEBIE_KIND_OPTIONS,
  OFFPEAK_DAY_OPTIONS,
  getOfferValueLabel,
  getOfferValuePlaceholder,
  isOfferValueRequired,
} from "../lib/dealOffer";

const fieldClass =
  "w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 min-h-[44px] text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all";

export default function OfferStructureFields({
  offerType,
  offerValue,
  onOfferValue,
  freebieKind,
  onFreebieKind,
  saleExtraPercent,
  onSaleExtraPercent,
  minSpend,
  onMinSpend,
  offpeakEnabled,
  onOffpeakEnabled,
  offpeakDays,
  onOffpeakDays,
  offpeakStart,
  onOffpeakStart,
  offpeakEnd,
  onOffpeakEnd,
  disabled = false,
  offerFieldError = "",
}) {
  const toggleDay = (day) => {
    const selected = offpeakDays.includes(day);
    onOffpeakDays(
      selected
        ? offpeakDays.filter((value) => value !== day)
        : [...offpeakDays, day].sort((a, b) => a - b),
    );
  };

  return (
    <>
      {offerType === "free_item" ? (
        <div>
          <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
            Freebie kind
          </label>
          <select
            value={freebieKind}
            onChange={(event) => onFreebieKind(event.target.value)}
            disabled={disabled}
            className={fieldClass}
          >
            {FREEBIE_KIND_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div>
        <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
          {getOfferValueLabel(offerType, freebieKind)}
        </label>
        {isOfferValueRequired(offerType, freebieKind) ? (
          <input
            type="text"
            value={offerValue}
            onChange={(event) => onOfferValue(event.target.value)}
            disabled={disabled}
            placeholder={getOfferValuePlaceholder(offerType, freebieKind)}
            className={fieldClass}
          />
        ) : (
          <div className={`${fieldClass} text-on-surface-variant flex items-center`}>
            {offerType === "bogo" ? "Buy 1 Get 1" : "Free size upgrade"}
          </div>
        )}
        {offerFieldError ? (
          <p className="text-error text-xs font-bold mt-2">{offerFieldError}</p>
        ) : null}
      </div>

      {offerType === "stackable" ? (
        <div>
          <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
            Extra percent off sale items
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={saleExtraPercent}
            onChange={(event) => onSaleExtraPercent(event.target.value)}
            disabled={disabled}
            placeholder="e.g. 5"
            className={fieldClass}
          />
          <p className="text-[11px] text-on-surface-variant/70 mt-2 font-medium">
            Applies only to items already on sale.
          </p>
        </div>
      ) : null}

      <div>
        <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
          Minimum bill (Rs.)
        </label>
        <input
          type="text"
          inputMode="decimal"
          value={minSpend}
          onChange={(event) => onMinSpend(event.target.value)}
          disabled={disabled}
          placeholder="Optional, e.g. 1500"
          className={fieldClass}
        />
      </div>

      <div className="md:col-span-2">
        <label className="flex items-center justify-between gap-4 min-h-[44px]">
          <span className="text-sm font-bold text-on-surface">
            Only during off-peak hours
          </span>
          <input
            type="checkbox"
            checked={offpeakEnabled}
            onChange={(event) => onOffpeakEnabled(event.target.checked)}
            disabled={disabled}
            className="h-5 w-5 accent-primary"
          />
        </label>
        {offpeakEnabled ? (
          <div className="mt-3 grid grid-cols-1 gap-4">
            <div className="flex flex-wrap gap-2">
              {OFFPEAK_DAY_OPTIONS.map((day) => {
                const selected = offpeakDays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleDay(day.value)}
                    className={`min-h-[36px] min-w-[44px] rounded-lg border px-3 text-xs font-bold ${
                      selected
                        ? "border-primary bg-primary-container text-on-primary-container"
                        : "border-outline-variant/30 text-on-surface-variant"
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input
                type="text"
                value={offpeakStart}
                onChange={(event) => onOffpeakStart(event.target.value)}
                disabled={disabled}
                placeholder="14:00"
                aria-label="Off-peak start"
                className={fieldClass}
              />
              <input
                type="text"
                value={offpeakEnd}
                onChange={(event) => onOffpeakEnd(event.target.value)}
                disabled={disabled}
                placeholder="17:00"
                aria-label="Off-peak end"
                className={fieldClass}
              />
            </div>
            <p className="text-[11px] text-on-surface-variant/70 font-medium">
              24-hour Colombo time. 17:00 means the offer ends at 5:00 PM sharp.
            </p>
          </div>
        ) : null}
      </div>
    </>
  );
}
