import { Loading } from "src/components/feedback/loading";
import { CopyItemLink } from "src/components/copy-item-link";
import { useSession } from "src/auth/hooks/use-session";
import { Link, Navigate, useParams } from "react-router-dom";

import { useCheckout, useOwnsItem } from "src/actions/checkout";
import { Problem } from "src/components/feedback/problem";
import { SimpleLayout } from "src/layouts/simple/layout";
import { useLinkToken } from "src/routes/hooks/use-link-token";
import { paths } from "src/routes/paths";
import { Payment } from "src/sections/checkout/payment-form";
export function CheckoutView() {
  const { id } = useParams();
  const user = useSession();
  const ownsItem = useOwnsItem(id, user);
  const prefill = useLinkToken();
  const { signed, result } = useCheckout(id, prefill);
  if (prefill) {
    if (signed.isError)
      return <Problem message="This signed link is invalid." />;
    if (!signed.data) return <Loading label="Checking link" fullPage />;
    if (signed.data.access)
      return <Navigate replace to={paths.payer(signed.data.access)} />;
  }
  return (
    <SimpleLayout wide>
      {ownsItem && result.data && id && (
        <div className="bg-white border-b">
          <div className="mx-auto max-w-6xl px-4 sm:px-8 py-3 flex flex-wrap gap-3 items-center">
            <span className="badge">Admin view</span>
            <Link
              className="text-sm text-primary underline underline-offset-4 sm:mr-auto"
              to={paths.items}
            >
              Back to items
            </Link>
            <CopyItemLink key={id} id={id} />
          </div>
        </div>
      )}
      {result.data ? (
        <Payment
          key={id + prefill}
          id={id!}
          item={{ ...result.data, prefill, details: signed.data?.details }}
        />
      ) : (
        <div className="p-8 text-center">
          {result.isLoading ? (
            <Loading label="Loading checkout" />
          ) : (
            "This checkout is unavailable."
          )}
        </div>
      )}
    </SimpleLayout>
  );
}
