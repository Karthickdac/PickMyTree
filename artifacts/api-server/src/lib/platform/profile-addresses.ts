export type SavedAddressInput = {
  id: string;
  label: string;
  recipient: string;
  address: string;
  isDefault: boolean;
};

export function normalizeAddressBook(input: SavedAddressInput[]) {
  if (input.length > 10) return { ok: false as const, error: "You can save up to ten delivery addresses." };
  const ids = input.map(item => item.id.toLowerCase());
  if (new Set(ids).size !== ids.length) return { ok: false as const, error: "Each saved address needs a unique ID." };
  if (input.length > 0 && input.filter(item => item.isDefault).length !== 1) {
    return { ok: false as const, error: "Choose exactly one default delivery address." };
  }
  const addresses = input.map(item => ({
    id: item.id.toLowerCase(),
    label: item.label.trim(),
    recipient: item.recipient.trim(),
    address: item.address.trim(),
    isDefault: item.isDefault,
  }));
  if (addresses.some(item => item.label.length < 1 || item.label.length > 40 ||
      item.recipient.length < 2 || item.recipient.length > 120 ||
      item.address.length < 10 || item.address.length > 2000)) {
    return { ok: false as const, error: "Complete each address label, recipient name and delivery address." };
  }
  return {
    ok: true as const,
    addresses,
    defaultAddress: addresses.find(item => item.isDefault)?.address ?? "",
  };
}
