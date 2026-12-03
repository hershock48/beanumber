'use client';

export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="no-print print-button">
      Print the sheet
    </button>
  );
}
