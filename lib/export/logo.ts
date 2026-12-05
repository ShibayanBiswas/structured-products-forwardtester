import type ExcelJS from "exceljs";

/**
 * Place the logo as a two cell anchor sized to 210 by 48 pixels. ExcelJS writes editAs on
 * every anchor, which the file format allows only on two cell anchors; a one cell anchor
 * with editAs makes strict readers such as openpyxl drop the image. Call after the column
 * widths and row heights are final.
 */
export function anchorLogo(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, base64: string, widthPx = 210, heightPx = 48): void {
  const id = wb.addImage({ base64, extension: "png" });
  const colPx = (c: number) => Math.floor((ws.getColumn(c).width ?? 8.43) * 7 + 5);
  const rowPx = (r: number) => ((ws.getRow(r).height ?? 15) * 4) / 3;
  let col = 0;
  let left = widthPx;
  while (left > colPx(col + 1) && col < 50) {
    left -= colPx(col + 1);
    col += 1;
  }
  let row = 0;
  let down = heightPx;
  while (down > rowPx(row + 1) && row < 20) {
    down -= rowPx(row + 1);
    row += 1;
  }
  ws.addImage(id, {
    tl: { col: 0, row: 0 } as ExcelJS.Anchor,
    br: { col: col + left / colPx(col + 1), row: row + down / rowPx(row + 1) } as ExcelJS.Anchor,
    editAs: "oneCell",
  });
}
