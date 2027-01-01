import { money, titleCase } from "./scorecard.js";

// The verdict as the municipality's own filed sum: projected revenue, plus
// fund balance, minus remaining costs. Ahead and Short districts only; a
// wind-down filing projects nothing.
export default function Arithmetic({ snap }) {
  const { year, taxIncrement, futureProjectRevenue, endingBalance, futureProjectCosts, surplus } = snap.fin;
  const inDebt = endingBalance < 0;
  const terms = [
    { label: "Projected revenue", amount: futureProjectRevenue },
    { op: inDebt ? "−" : "+", label: inDebt ? "Negative fund balance" : "Fund balance", amount: Math.abs(endingBalance) },
    { op: "−", label: "Remaining costs", amount: futureProjectCosts },
  ];
  return (
    <section className={`sum sum--${snap.verdict}`}>
      <h3 className="sum__title">
        {snap.verdict === "short" ? "Short" : "Ahead"} by {money(Math.abs(surplus))}
      </h3>
      <ul className="sum__terms">
        {terms.map((t) => (
          <li key={t.label}>
            <span className="sum__op">{t.op}</span>
            <span className="sum__label">{t.label}</span>
            <span className="sum__fig">{money(t.amount)}</span>
          </li>
        ))}
        <li className="sum__result">
          <span className="sum__op">=</span>
          <span className="sum__label">Filed outlook</span>
          <span className="sum__fig">{surplus < 0 && "−"}{money(Math.abs(surplus))}</span>
        </li>
      </ul>
      {snap.zeroRevenue && (
        <p className="sum__caution">
          This filing lists $0 in projected revenue. The district collected{" "}
          {money(taxIncrement)} in {year}.
        </p>
      )}
      <p className="sum__note">
        From {titleCase(snap.municipality)}'s {year} annual report to the state.
        Revenue and costs are its projections for the rest of the district's life.
      </p>
    </section>
  );
}
