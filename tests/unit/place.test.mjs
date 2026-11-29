import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMapsUrl,
  eventPlaceLabel,
  formatPlace,
  validateLocation,
} from "../../src/lib/place.js";

test("place text skips a repeated name and builds a maps link", () => {
  assert.equal(
    formatPlace({ name: "Main Hall", address: "Main Hall, Reid Ave" }),
    "Main Hall, Reid Ave",
  );
  assert.equal(
    formatPlace({ name: "Cargills", address: "12 Galle Rd" }),
    "Cargills, 12 Galle Rd",
  );
  assert.match(buildMapsUrl({ name: "Cargills", address: "Colombo" }), /query=Cargills/);
  assert.equal(buildMapsUrl({ name: "  ", address: "" }), null);
});

test("stores need a name and address; venues need a name", () => {
  assert.match(
    validateLocation({ name: "", address: "" }, { required: true, subject: "Store" }),
    /Store name is required/,
  );
  assert.match(
    validateLocation(
      { name: "Cafe", address: "" },
      { required: true, subject: "Store" },
    ),
    /Address is required/,
  );
  assert.equal(
    validateLocation(
      { name: "Auditorium", address: "" },
      { required: true, requireAddress: false, subject: "Venue" },
    ),
    "",
  );
});

test("event labels prefer online over a leftover venue name", () => {
  assert.equal(
    eventPlaceLabel({ is_online: true, location_name: "Old hall" }),
    "Online event",
  );
  assert.equal(eventPlaceLabel({ location_name: "Main Hall" }), "Main Hall");
  assert.equal(eventPlaceLabel({}), "");
});
