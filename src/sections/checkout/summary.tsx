import { money } from "src/utils/format-money";
export function Summary({
  today,
  left,
  done,
}: {
  today: number;
  left: number;
  done: boolean;
}) {
  return (
    <div aria-live="polite" className="grid grid-cols-2 gap-2 py-3 lg:py-7">
      <div>
        <p className="eyebrow">{done ? "Paid" : "Due today"}</p>
        <p className="text-primary tabular-nums text-base min-[385px]:text-xl sm:text-2xl mt-1">
          {money(today)}
        </p>
      </div>
      <div className="text-right">
        <p className="eyebrow">Left to pay</p>
        <p className="tabular-nums text-base min-[385px]:text-xl sm:text-2xl mt-1">
          {money(left)}
        </p>
      </div>
    </div>
  );
}
