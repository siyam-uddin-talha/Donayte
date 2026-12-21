import { Check, Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "src/components/ui/button";
import { paths } from "src/routes/paths";

export function CopyItemLink({ id }: { id: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  // Always share the public URL, even when previewing a signed payer link.
  const url = location.origin + paths.checkout(id);
  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);

  return (
    <>
      <Button
        type="button"
        className="px-1 text-xs sm:text-sm sm:px-3 max-sm:flex-1"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setState("copied");
          } catch {
            setState("manual");
          }
        }}
      >
        {state === "copied" ? <Check /> : <Link2 />}
        <span aria-live="polite">
          {state === "copied" ? "Link copied" : "Copy link"}
        </span>
      </Button>
      {state === "manual" && (
        <p role="status" className="order-last col-span-full w-full text-sm break-all py-2">
          Copy this public link manually:{" "}
          <span className="select-all tabular-nums">{url}</span>
        </p>
      )}
    </>
  );
}
