import { useMemo } from "react";
import katex from "katex";
import { ChevronDown, Sigma } from "lucide-react";

/** LaTeX formula rendered with KaTeX. Every desk formula is written in LaTeX. */
export function Tex({ children, block }: { children: string; block?: boolean }) {
  // Formula strings are desk constants written in this repo, never user input.
  const html = useMemo(
    () => katex.renderToString(children, { displayMode: Boolean(block), throwOnError: false, strict: "ignore" }),
    [children, block],
  );
  return block ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <span dangerouslySetInnerHTML={{ __html: html }} />;
}

export type Formula = { label: string; tex: string };
export type SymbolDef = { tex: string; meaning: string };

/** Collapsible Mathematical Logic panel: one labelled LaTeX row per step, then the notation table. */
export function MethodDropdown({
  title = "Mathematical Logic",
  formulas,
  symbols,
  defaultOpen,
}: {
  title?: string;
  formulas: readonly Formula[];
  symbols?: readonly SymbolDef[];
  defaultOpen?: boolean;
}) {
  return (
    <details className="method-drop" open={defaultOpen}>
      <summary>
        <Sigma className="h-4 w-4 text-gold" aria-hidden />
        {title}
        <ChevronDown className="chev h-4 w-4" aria-hidden />
      </summary>
      <div className="method-body">
        {formulas.map((f) => (
          <div key={f.label} className="method-row">
            <span className="method-row-label">{f.label}</span>
            <Tex block>{f.tex}</Tex>
          </div>
        ))}
        {symbols?.length ? (
          <div className="mt-3">
            <p className="method-sub">Notation</p>
            <table className="notation-table">
              <tbody>
                {symbols.map((sym) => (
                  <tr key={sym.tex}>
                    <td className="notation-symbol">
                      <Tex>{sym.tex}</Tex>
                    </td>
                    <td>{sym.meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </details>
  );
}
