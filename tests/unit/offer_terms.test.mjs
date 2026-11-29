import assert from "node:assert/strict";
import test from "node:test";

import {
  buildOfferLabel,
  colomboParts,
  compactOfferTagline,
  defaultOfferNote,
  FREEBIE_NOTE,
  isOfferWindowOpen,
  offerColumnPayload,
  REGULAR_PRICE_NOTE,
} from "../../src/lib/dealOffer.js";

function atColombo(year, month, day, hour, minute) {
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - 330 * 60 * 1000);
}

test("combo headlines stay free of a FREE prefix", () => {
  assert.equal(
    buildOfferLabel("free_item", "Rs. 950 Student Combo", "combo"),
    "Rs. 950 Student Combo",
  );
  assert.equal(buildOfferLabel("free_item", "", "upgrade"), "FREE SIZE UPGRADE");
  assert.equal(buildOfferLabel("free_item", "Iced Coffee", "item"), "FREE Iced Coffee");
});

test("unused structured columns are explicit nulls", () => {
  const payload = offerColumnPayload({
    offerType: "free_item",
    offerValue: "Iced Coffee",
    freebieKind: "item",
    minSpend: "",
    saleExtraPercent: "5",
    offpeakEnabled: false,
    offpeakDays: [1, 2, 3, 4],
    offpeakStart: "14:00",
    offpeakEnd: "17:00",
  });
  assert.equal(payload.sale_extra_percent, null);
  assert.equal(payload.freebie_kind, "item");
  assert.equal(payload.offpeak_days, null);
  assert.equal(payload.offpeak_start, null);
  assert.equal(payload.offpeak_end, null);
  assert.equal(payload.min_spend, null);
});

test("5:00 PM is closed when the window ends at 17:00", () => {
  const end = atColombo(2026, 11, 2, 17, 0);
  const parts = colomboParts(end);
  const deal = {
    offpeakDays: [parts.isoDay],
    offpeakStart: "14:00:00",
    offpeakEnd: "17:00:00",
  };
  assert.equal(isOfferWindowOpen(deal, end), false);
  assert.equal(isOfferWindowOpen(deal, new Date(end.getTime() - 60 * 1000)), true);
  assert.equal(
    compactOfferTagline({
      minSpend: 1500,
      offpeakDays: [1, 2, 3, 4],
      offpeakStart: "14:00",
      offpeakEnd: "17:00",
    }),
    "Min Rs. 1,500 · Mon–Thu 2–5 PM",
  );
});

test("detail notes follow freebie, stackable, and regular offers", () => {
  assert.equal(defaultOfferNote({ freebieKind: "combo" }), FREEBIE_NOTE);
  assert.equal(defaultOfferNote({ saleExtraPercent: 5 }), null);
  assert.equal(defaultOfferNote({}), REGULAR_PRICE_NOTE);
});
