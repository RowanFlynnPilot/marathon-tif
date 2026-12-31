import { money } from "./scorecard.js";

const longDate = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });

// In agreements.json null means not established yet, so the row is left out;
// "none" means the document was read and has no such term.
function Term({ label, value, href, format = (v) => v }) {
  if (value === null) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <a href={href} target="_blank" rel="noopener noreferrer">
          {value === "none" ? "None in the agreement" : format(value)}
        </a>
      </dd>
    </div>
  );
}

function Agreement({ deal }) {
  const { publicCommitment: commitment, guarantees, sourceUrl: href } = deal;
  return (
    <div className="deal__agreement">
      <dl className="deal__terms">
        <Term label="Developer" value={deal.developer} href={href} />
        <Term label="Agreement date" value={deal.agreementDate} href={href} format={longDate} />
        <Term label="Public commitment" value={commitment.amount} href={href} format={money} />
        <Term label="Commitment type" value={commitment.type} href={href} />
        <Term label="Guaranteed minimum assessed value" value={guarantees.minAssessedValue} href={href} format={money} />
        <Term label="Guaranteed jobs" value={guarantees.jobs} href={href} format={(n) => n.toLocaleString("en-US")} />
        <Term label="Guaranteed completion date" value={guarantees.completionDate} href={href} format={longDate} />
        <Term label="Shortfall clause" value={deal.shortfallClause} href={href} />
        {deal.enforcementActions.map((e) => (
          <Term key={e.date + e.action} label={`Enforcement, ${longDate(e.date)}`} value={e.action} href={e.sourceUrl} />
        ))}
      </dl>
      <p className="deal__status">Records request: {deal.recordsRequest}</p>
    </div>
  );
}

export default function Deal({ agreements }) {
  return (
    <section className="deal">
      <h3 className="split__title">The deal</h3>
      {agreements.map((deal, i) => <Agreement key={i} deal={deal} />)}
    </section>
  );
}
