export type GiftRecipientEntry = { sequence: number; recipientName: string };

function parseRows(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, closedQuote = false;
  const text = source.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else field += char;
      continue;
    }
    if (closedQuote && char !== "," && char !== "\r" && char !== "\n" && char !== " " && char !== "\t") {
      throw new Error("Unexpected text after a quoted CSV field.");
    }
    if (char === '"' && field.length === 0 && !closedQuote) quoted = true;
    else if (char === "," ) { row.push(field); field = ""; closedQuote = false; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = ""; closedQuote = false;
    } else if (!closedQuote) field += char;
  }
  if (quoted) throw new Error("The CSV file has an unclosed quoted field.");
  if (field.length || row.length || closedQuote) { row.push(field); rows.push(row); }
  return rows.filter(cells => cells.some(cell => cell.trim() !== ""));
}

function checkedName(value: string): string {
  const recipientName = value.trim();
  if (!recipientName) return "";
  if (recipientName.length > 100) throw new Error("Each recipient name must be 100 characters or fewer.");
  if (recipientName.includes("@") || /^\+?[\d\s().-]{7,}$/.test(recipientName)) {
    throw new Error("Import recipient names only; phone numbers and email addresses are not accepted.");
  }
  return recipientName;
}

export function parseGiftRecipientCsv(source: string, quantity: number): GiftRecipientEntry[] {
  if (source.length > 200_000) throw new Error("Keep the recipient file under 200 KB.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) throw new Error("This order has an invalid certificate count.");
  const rows = parseRows(source);
  if (!rows.length) throw new Error("The CSV file has no recipient names.");

  const first = rows[0]!.map(value => value.trim().toLowerCase());
  if (first.some(value => ["email", "phone", "mobile", "contact", "telephone"].includes(value))) {
    throw new Error("Recipient contact columns are not accepted. Import names only.");
  }
  const hasHeader = first.includes("name") || first.includes("recipientname") || first.includes("recipient_name") || first.includes("sequence");
  let nameColumn = 0, sequenceColumn = -1, start = 0;
  if (hasHeader) {
    if (!first.every(value => ["name", "recipientname", "recipient_name", "sequence"].includes(value))) {
      throw new Error("Use only the CSV columns sequence and name.");
    }
    nameColumn = first.findIndex(value => ["name", "recipientname", "recipient_name"].includes(value));
    sequenceColumn = first.indexOf("sequence");
    if (nameColumn < 0 || (first.length > 2) || (first.length === 2 && sequenceColumn < 0)) {
      throw new Error("Use one name column, optionally with a sequence column.");
    }
    start = 1;
  }

  const recipients: GiftRecipientEntry[] = [], used = new Set<number>();
  let nextSequence = 1;
  for (const cells of rows.slice(start)) {
    if (hasHeader) {
      if (cells.length !== first.length) throw new Error("Every CSV row must match its header columns.");
      const recipientName = checkedName(cells[nameColumn]!);
      if (!recipientName) continue;
      const sequenceText = sequenceColumn >= 0 ? cells[sequenceColumn]!.trim() : String(nextSequence);
      if (!/^[1-9]\d*$/.test(sequenceText)) throw new Error("Certificate sequence must be a whole number starting at 1.");
      const sequence = Number(sequenceText);
      if (sequence > quantity) throw new Error(`Certificate number ${sequence} is outside this order.`);
      if (used.has(sequence)) throw new Error(`Certificate number ${sequence} appears more than once.`);
      used.add(sequence); recipients.push({ sequence, recipientName }); nextSequence = Math.max(nextSequence, sequence + 1);
      continue;
    }
    if (cells.length === 1) {
      const recipientName = checkedName(cells[0]!);
      if (!recipientName) continue;
      if (nextSequence > quantity) throw new Error(`This order has only ${quantity} certificates.`);
      recipients.push({ sequence: nextSequence, recipientName }); used.add(nextSequence++);
      continue;
    }
    if (cells.length !== 2 || !/^[1-9]\d*$/.test(cells[0]!.trim())) {
      throw new Error("Use one name column, or two columns in sequence,name order.");
    }
    const sequence = Number(cells[0]!.trim()), recipientName = checkedName(cells[1]!);
    if (!recipientName) continue;
    if (sequence > quantity) throw new Error(`Certificate number ${sequence} is outside this order.`);
    if (used.has(sequence)) throw new Error(`Certificate number ${sequence} appears more than once.`);
    used.add(sequence); recipients.push({ sequence, recipientName }); nextSequence = Math.max(nextSequence, sequence + 1);
  }
  if (!recipients.length) throw new Error("The CSV file has no recipient names.");
  return recipients.sort((a, b) => a.sequence - b.sequence);
}
