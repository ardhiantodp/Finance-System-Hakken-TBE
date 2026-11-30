import ExcelJS from "exceljs";

/** One cell value after normalisation: ESB exports only text, numbers and dates. */
export type Cell = string | number | Date | null;

export interface SheetRows {
  /** rows[i] is Excel row i + 1. Empty rows are kept as [] so row numbers stay true. */
  rows: Cell[][];
}

function normalise(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number") return value;
  if (value instanceof Date) return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "object") {
    if ("result" in value) return normalise(value.result as ExcelJS.CellValue);
    if ("richText" in value) return value.richText.map((t) => t.text).join("");
    if ("text" in value) return String(value.text);
  }
  return String(value);
}

/** Read the first worksheet of an ESB .xlsx export into plain rows. */
export async function readFirstSheet(data: ArrayBuffer | Buffer): Promise<SheetRows> {
  const wb = new ExcelJS.Workbook();
  // exceljs typings expect a Node Buffer; an ArrayBuffer works at runtime too.
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("File Excel tidak berisi sheet.");
  const rows: Cell[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const values: Cell[] = [];
    for (let c = 1; c <= ws.columnCount; c++) values.push(normalise(row.getCell(c).value));
    while (values.length && values[values.length - 1] === null) values.pop();
    rows[rowNumber - 1] = values;
  });
  for (let i = 0; i < rows.length; i++) rows[i] ??= [];
  return { rows };
}
