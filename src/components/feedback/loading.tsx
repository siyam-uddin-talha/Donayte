import { Spinner } from "src/components/ui/spinner";

export function Loading({
  label,
  fullPage = false,
}: {
  label: string;
  fullPage?: boolean;
}) {
  return (
    <div
      className={
        fullPage
          ? "grid min-h-dvh place-items-center"
          : "grid min-h-48 place-items-center"
      }
    >
      <Spinner className="size-7 text-primary" aria-label={label} />
    </div>
  );
}
