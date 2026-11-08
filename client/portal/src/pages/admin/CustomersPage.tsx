import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { Alert, RegionBadge, Spinner } from "../../components/ui";
import { fullName } from "../../lib/format";
import { useAsync, useDebounced } from "../../lib/hooks";

const PAGE_SIZE = 20;

/** Admin home: search customers by name, email or customer number. Query and page live in the URL. */
export function CustomersPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const q = params.get("q") ?? "";
  const page = Math.max(0, Number(params.get("page") ?? 0) || 0);
  const debouncedQ = useDebounced(q, 250);

  const { data, error, loading } = useAsync(
    () => api.searchCustomers(debouncedQ, PAGE_SIZE, page * PAGE_SIZE),
    [debouncedQ, page],
  );

  function update(next: { q?: string; page?: number }) {
    const p = new URLSearchParams(params);
    if (next.q !== undefined) {
      if (next.q) p.set("q", next.q);
      else p.delete("q");
      p.delete("page");
    }
    if (next.page !== undefined) {
      if (next.page > 0) p.set("page", String(next.page));
      else p.delete("page");
    }
    setParams(p, { replace: next.q !== undefined });
  }

  return (
    <section>
      <div className="page-head">
        <h1>Customers</h1>
        <Link to="/admin/customers/new" className="btn btn-primary">
          New customer
        </Link>
      </div>

      <div className="toolbar">
        <input
          type="search"
          className="search"
          placeholder="Search by name, email or customer number"
          aria-label="Search customers"
          value={q}
          onChange={(e) => update({ q: e.target.value })}
        />
      </div>

      <Alert>{error?.message}</Alert>

      {loading && !data ? (
        <Spinner />
      ) : data && data.items.length === 0 ? (
        <div className="empty">
          <p>{q ? `No customers match “${q}”.` : "No customers yet."}</p>
          {!q && (
            <Link to="/admin/customers/new" className="btn btn-primary">
              Add the first customer
            </Link>
          )}
        </div>
      ) : data ? (
        <>
          <div className="table-wrap" aria-busy={loading}>
            <table className="table table-click">
              <thead>
                <tr>
                  <th scope="col">Customer #</th>
                  <th scope="col">Name</th>
                  <th scope="col" className="hide-sm">
                    Email
                  </th>
                  <th scope="col" className="hide-sm">
                    Location
                  </th>
                  <th scope="col">Region</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((c) => (
                  <tr key={c.custNbr} onClick={() => navigate(`/admin/customers/${c.custNbr}`)}>
                    <td className="mono">{c.custNbr}</td>
                    <td>
                      <Link to={`/admin/customers/${c.custNbr}`} onClick={(e) => e.stopPropagation()}>
                        {fullName(c)}
                      </Link>
                    </td>
                    <td className="hide-sm">{c.email}</td>
                    <td className="hide-sm">
                      {c.city}, {c.state}
                    </td>
                    <td>
                      <RegionBadge region={c.region} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <button className="btn btn-ghost" disabled={page === 0} onClick={() => update({ page: page - 1 })}>
              ← Previous
            </button>
            <span className="muted">Page {page + 1}</span>
            <button className="btn btn-ghost" disabled={!data.hasMore} onClick={() => update({ page: page + 1 })}>
              Next →
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
