"use client";
export default function PrintButton() {
  return <button onClick={() => window.print()} className="a-btn">Imprimir ou salvar em PDF</button>;
}
