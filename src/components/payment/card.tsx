import cardFont from "@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2?url";
import {
  CardElement,
  Elements,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { useImperativeHandle, useMemo, useState, type Ref } from "react";

import { LockKeyhole } from "lucide-react";
import { Problem } from "src/components/feedback/problem";
import { Button } from "src/components/ui/button";
const fonts = [
  {
    family: "Plus Jakarta Sans",
    src: `url("${new URL(cardFont, window.location.origin).href}") format("woff2")`,
    display: "swap",
  },
];

export type CardApi = {
  confirm: (secret: string, name: string, email?: string) => Promise<void>;
  setup: (secret: string) => Promise<void>;
  ready: boolean;
};
type Props = {
  card: Ref<CardApi>;
  label: string;
  disabled?: boolean;
  loading: boolean;
};
function CardFields({ card, label, disabled, loading }: Props) {
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const stripe = useStripe(),
    elements = useElements();
  useImperativeHandle(card, () => ({
    setup: async (secret) => {
      const { error, setupIntent } = await stripe!.confirmCardSetup(secret, {
        payment_method: { card: elements!.getElement(CardElement)! },
      });
      if (error || setupIntent?.status !== "succeeded")
        throw Error(error?.message ?? "Card setup incomplete.");
    },
    ready: complete && !!stripe && !!elements,
    confirm: async (secret, name, email) => {
      const { error, paymentIntent } = await stripe!.confirmCardPayment(
        secret,
        {
          payment_method: {
            card: elements!.getElement(CardElement)!,
            billing_details: name ? { name, email } : undefined,
          },
        },
      );
      if (error) throw Error(error.message);
      if (paymentIntent?.status !== "succeeded")
        throw Error("Payment processing. Check its status before retrying.");
    },
  }));
  return (
    <>
      <div className="border border-gray-300 p-3 mb-4 focus-within:ring-1 focus-within:ring-primary">
        <CardElement
          onChange={(event) => {
            setComplete(event.complete);
            setError(event.error?.message ?? "");
          }}
          options={{
            style: {
              base: {
                fontFamily: '"Plus Jakarta Sans", sans-serif',
                fontSize: "16px",
                color: "#111827",
                "::placeholder": { color: "#6b7280" },
              },
            },
          }}
        />
      </div>
      <Problem message={error} />
      <Button
        type="submit"
        className="w-full"
        loading={loading}
        disabled={!complete || disabled || !stripe || !elements}
      >
        <LockKeyhole />
        {label}
      </Button>
    </>
  );
}
export default function Card({
  account,
  ...props
}: Props & { account: string }) {
  const key = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
  const stripe = useMemo(
    () =>
      key?.startsWith("pk_test_")
        ? loadStripe(key, { stripeAccount: account })
        : null,
    [account, key],
  );
  return stripe ? (
    <Elements stripe={stripe} options={{ fonts }}>
      <CardFields {...props} />
    </Elements>
  ) : (
    <Problem message="Card payments require a Stripe test publishable key." />
  );
}
