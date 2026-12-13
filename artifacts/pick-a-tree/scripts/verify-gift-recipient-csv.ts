import assert from "node:assert/strict";
import { parseGiftRecipientCsv } from "../src/lib/gift-recipient-csv";

assert.deepEqual(parseGiftRecipientCsv('\uFEFFsequence,name\r\n2,"Maya, Arun"\r\n1,"Nila ""N"""\r\n', 3), [
  { sequence: 1, recipientName: 'Nila "N"' },
  { sequence: 2, recipientName: "Maya, Arun" },
]);
assert.deepEqual(parseGiftRecipientCsv("name\nமலர்\nArun\n", 2), [
  { sequence: 1, recipientName: "மலர்" },
  { sequence: 2, recipientName: "Arun" },
]);
assert.throws(() => parseGiftRecipientCsv("sequence,name\n1,Asha\n1,Meera\n", 3), /appears more than once/);
assert.throws(() => parseGiftRecipientCsv("name,email\nAsha,asha@example.com\n", 3), /contact columns/);
assert.throws(() => parseGiftRecipientCsv("sequence,name\n1,asha@example.com\n", 3), /names only/);
assert.throws(() => parseGiftRecipientCsv("4,Meera\n", 3), /outside this order/);
assert.throws(() => parseGiftRecipientCsv("sequence,name\n1,\"unclosed\n", 3), /unclosed quoted field/);
console.log("PASS gift recipient CSV import handles quoted and Tamil names, validates sequence limits, and rejects contact details");
