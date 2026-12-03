/** A display note shared by the app KDS, Square ticket and paid receipt. */
export function parseKioskFulfilment(mode: unknown, tableNumber: unknown):
  | { ok: true; fulfilment: "table" | "collect"; tableNote: string }
  | { ok: false; message: string } {
  if (mode !== undefined && mode !== "table" && mode !== "collect") {
    return { ok: false, message: "Choose Table service or Collect." };
  }
  if (mode === "collect") return { ok: true, fulfilment: "collect", tableNote: "COLLECT" };
  const table = typeof tableNumber === "string" ? tableNumber.trim() : "";
  if (!/^[1-9]\d{0,2}$/.test(table)) {
    return { ok: false, message: "Enter a table number, or choose Collect." };
  }
  return { ok: true, fulfilment: "table", tableNote: `Table ${table}` };
}
