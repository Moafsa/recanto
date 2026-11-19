import { parseContract } from "@/lib/contract-format";

/** Texto do contrato com títulos e cláusulas destacados (usado na tela e no pop-up de aceite). */
export default function ContractText({ text }: { text: string }) {
  const blocks = parseContract(text);
  return (
    <div className="text-[14.5px] leading-[1.7]">
      {blocks.map((b, i) => {
        switch (b.t) {
          case "title": return <h2 key={i} className="mb-1 text-center text-[17px] font-extrabold tracking-tight">{b.text}</h2>;
          case "sub": return <p key={i} className="a-muted mb-1 text-center text-[13px] font-semibold">{b.text}</p>;
          case "h": return <h3 key={i} className="mb-1.5 mt-6 border-b pb-1.5 text-[13.5px] font-extrabold uppercase tracking-wide" style={{ borderColor: "var(--line-2)" }}>{b.text}</h3>;
          case "item": return <p key={i} className="mb-2 pl-7 -indent-7"><b className="inline-block w-7 font-bold">{b.num}</b>{b.text}</p>;
          case "gap": return <div key={i} className="h-1.5" />;
          default: return <p key={i} className="mb-2">{b.text}</p>;
        }
      })}
    </div>
  );
}
