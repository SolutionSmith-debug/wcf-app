import "../styles/giving.css";
import { NO_GOODS, exact, type GivingGift, type GivingYear } from "../lib/giving";
import { fullDay } from "../lib/format";

const kind = (g: GivingGift) => g.kind + (g.refunded > 0 ? ` (after ${exact(g.refunded)} was returned)` : "");

/** One year of gifts, in the same three groups as the PDF. you: how the donor is spoken to or about. */
export function GivingYearView({ y, you }: { y: GivingYear; you: boolean }) {
  return (
    <>
      {y.full.length > 0 && (
        <>
          <h3 className="giving-h3">Gifts</h3>
          <table className="dtable giving-table">
            <thead><tr><th scope="col">Date received</th><th scope="col">Kind</th><th scope="col" className="fig">Amount</th></tr></thead>
            <tbody>
              {y.full.map((g, i) => <tr key={i}><th scope="row" data-label="Date received">{fullDay(g.on)}</th><td data-label="Kind">{kind(g)}</td><td data-label="Amount" className="fig">{exact(g.amount)}</td></tr>)}
            </tbody>
            <tfoot><tr><th scope="row" colSpan={2}>Total</th><td data-label="Total" className="fig">{exact(y.fullTotal)}</td></tr></tfoot>
          </table>
          <p className="hint">{NO_GOODS}</p>
        </>
      )}
      {y.part.length > 0 && (
        <>
          <h3 className="giving-h3">{you ? "Gifts where you received something in return" : "Gifts where they received something in return"}</h3>
          <table className="dtable giving-table">
            <thead><tr><th scope="col">Date received</th><th scope="col">Kind</th><th scope="col" className="fig">Paid</th><th scope="col" className="fig">Value received</th><th scope="col" className="fig">Gift</th></tr></thead>
            <tbody>
              {y.part.map((g, i) => (
                <tr key={i}>
                  <th scope="row" data-label="Date received">{fullDay(g.on)}</th><td data-label="Kind">{kind(g)}</td><td data-label="Paid" className="fig">{exact(g.amount)}</td>
                  <td data-label="Value received" className="fig">{exact(g.value)}</td><td data-label="Gift" className="fig">{exact(g.amount - g.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">The value received is WCF&rsquo;s good-faith estimate of the goods or services provided in return.</p>
        </>
      )}
      {y.goods.length > 0 && (
        <>
          <h3 className="giving-h3">{you ? "Goods you donated" : "Goods they donated"}</h3>
          <ul className="rows">
            {y.goods.map((g, i) => <li key={i}><strong>{fullDay(g.on)}</strong> <span>{g.description ?? "Donated goods"}</span></li>)}
          </ul>
          <p className="hint">WCF describes donated goods but doesn&rsquo;t put a value on them.</p>
        </>
      )}
    </>
  );
}
