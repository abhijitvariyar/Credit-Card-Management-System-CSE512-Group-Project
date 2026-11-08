import { Link, useNavigate } from "react-router";
import { api } from "../../api/client";
import type { CustomerInput } from "../../api/types";
import { CustomerForm } from "../../components/CustomerForm";

export function NewCustomerPage() {
  const navigate = useNavigate();

  return (
    <section>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/admin/customers">Customers</Link> / New
      </nav>
      <h1>New customer</h1>
      <div className="card">
        <CustomerForm
          allowLogin
          submitLabel="Create customer"
          onCancel={() => navigate("/admin/customers")}
          onSubmit={async (values, login) => {
            const c = await api.createCustomer(values as CustomerInput, login);
            navigate(`/admin/customers/${c.custNbr}`, { state: { created: true } });
          }}
        />
      </div>
    </section>
  );
}
