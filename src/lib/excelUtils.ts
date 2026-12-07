/**
 * Export an array of objects to a formatted .xlsx file.
 */
export async function exportToXlsx(filename: string, sheetName: string, rows: Record<string, any>[]) {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  const safeSheet = String(sheetName || 'Sheet1').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet1';
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  const finalName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, finalName);
}
