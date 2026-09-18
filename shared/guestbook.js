export const GUESTBOOK_MAX_LENGTH = 2000;

function csvCell(value) {
  const text = String(value ?? "");
  const safe =
    /^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function guestbookCsv(entries) {
  return (
    "\uFEFF" +
    [
      ["Guest", "Note", "Sent (UTC)", "Updated (UTC)"],
      ...entries.map((entry) => [
        entry.guest_name,
        entry.message,
        new Date(entry.created).toISOString(),
        new Date(entry.updated).toISOString(),
      ]),
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n")
  );
}

export function guestbookText(name, entries) {
  return (
    [
      `${name}\nGuest book`,
      ...entries.map(
        (entry) =>
          `${entry.guest_name}\n${new Date(entry.created).toISOString().slice(0, 10)}\n\n${entry.message}`,
      ),
    ].join("\n\n----------------------------------------\n\n") + "\n"
  );
}
