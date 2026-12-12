import assert from "node:assert/strict";
import { normalizeAddressBook } from "../src/lib/platform/profile-addresses";

const home = {
  id: "11111111-1111-4111-8111-111111111111",
  label: " Home ",
  recipient: " Ada Customer ",
  address: " 12 Orchard Road, Madurai ",
  isDefault: true,
};

const valid = normalizeAddressBook([home]);
assert.equal(valid.ok, true);
if (valid.ok) {
  assert.equal(valid.defaultAddress, "12 Orchard Road, Madurai");
  assert.equal(valid.addresses[0]?.label, "Home");
  assert.equal(valid.addresses[0]?.recipient, "Ada Customer");
}

assert.equal(normalizeAddressBook([]).ok, true);
assert.equal(normalizeAddressBook([{ ...home, isDefault: false }]).ok, false);
assert.equal(normalizeAddressBook([{ ...home }, { ...home, label: "Office" }]).ok, false);
assert.equal(normalizeAddressBook([{ ...home, address: " short " }]).ok, false);
assert.equal(normalizeAddressBook(Array.from({ length: 11 }, (_, index) => ({
  ...home,
  id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
  isDefault: index === 0,
}))).ok, false);

console.log("Profile address-book validation checks passed.");
