import { Loading } from "src/components/feedback/loading";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Archive,
  ArrowUpRight,
  Copy,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { CopyItemLink } from "src/components/copy-item-link";
import { useItems } from "src/actions/items";
import { Problem } from "src/components/feedback/problem";
import { Button } from "src/components/ui/button";
import { paths } from "src/routes/paths";
import { ItemForm, titles } from "src/sections/item/item-new-edit-form";
import { type Edit } from "src/types/item";
import { labels } from "src/types/product";
import { money } from "src/utils/format-money";
export function ItemView() {
  const [edit, open] = useState<Edit>();
  const [filter, tab] = useState(false);
  const searchForm = useForm({ defaultValues: { search: "" } });
  const search = searchForm.watch("search");
  const { query, save } = useItems(edit, () => {
    open(undefined);
    if (edit?.action === "duplicate" || edit?.action === "create") {
      tab(false);
      searchForm.reset();
    }
  });
  if (!query.data)
    return (
      <main className="p-8">
        {query.isError ? (
          <Problem message={query.error.message} />
        ) : (
          <Loading label="Loading items" />
        )}
      </main>
    );
  const { items, organization } = query.data;
  if (!organization)
    return <Problem message="This sign-in needs an organization." />;
  const visible = items.filter(
    (i) =>
      i.archived === filter &&
      i.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const item = edit?.item;
  const confirm = edit?.action === "delete" || edit?.action === "archive";
  return (
    <main className="max-w-6xl mx-auto p-4 sm:p-8 sm:pt-14">
      <div className="flex justify-between items-end gap-3 mb-6 sm:mb-9">
        <div>
          <p className="eyebrow text-primary mb-3">{organization}</p>
          <h1>Items</h1>
        </div>
        <Button onClick={() => open({ action: "create" })}>
          <Plus />
          New item
        </Button>
      </div>
      <div className="flex flex-wrap justify-between gap-4 items-center border-b mb-5">
        <div className="flex gap-4 sm:gap-6">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              aria-pressed={filter === v}
              onClick={() => tab(v)}
              className={
                "font-medium py-4 border-b-2 " +
                (filter === v
                  ? "border-primary text-primary"
                  : "border-transparent text-gray-600")
              }
            >
              {v ? "Archived" : "Active"}{" "}
              <span className="ml-2 px-1.5 bg-gray-100 tabular-nums text-xs">
                {items.filter((i) => i.archived === v).length}
              </span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64 mb-2">
          <Search className="absolute left-3 top-3 text-gray-500" size={16} />
          <input
            aria-label="Search items"
            placeholder="Search items"
            style={{ paddingLeft: 38 }}
            {...searchForm.register("search")}
          />
        </div>
      </div>
      {!visible.length && (
        <section className="panel text-center p-6 sm:p-12">
          <Package className="mx-auto text-primary mb-4" />
          <h2>
            {search
              ? "No matching items"
              : filter
                ? "No archived items"
                : "Create your first item"}
          </h2>
          <p className="mt-2 text-gray-600">
            {search
              ? "Try a different search."
              : filter
                ? "Archived items remain available to existing payers."
                : "Set a price and payment options to get a shareable link."}
          </p>
        </section>
      )}
      <div className="space-y-4">
        {visible.map((i) => {
          const url = location.origin + paths.checkout(i.id);
          return (
            <article key={i.id} className="panel">
              <div className="p-4 sm:p-6 flex flex-wrap gap-4 justify-between items-start">
                <div className="min-w-0">
                  <h2 className="break-words">{i.name}</h2>
                  <p className="text-gray-600 mt-2">
                    {i.methods.map((m) => labels[m]).join(" · ")}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="tabular-nums text-xl font-medium">
                    {money(i.price)}
                  </p>
                  <p className="text-xs text-gray-600 mt-1">
                    {money(i.minimum)} monthly minimum
                  </p>
                </div>
              </div>
              <div className="border-t flex items-center gap-1 flex-wrap p-3 sm:px-6">
                {!i.archived && (
                  <Button asChild variant="ghost">
                    <a href={url} className="px-2">
                      Preview <ArrowUpRight />
                    </a>
                  </Button>
                )}
                <div className="grid grid-cols-2 w-full gap-1 lg:w-auto lg:ml-auto lg:flex lg:flex-wrap">
                  {!i.archived && <CopyItemLink id={i.id} />}
                  {(
                    [
                      ["edit", Pencil],
                      ["duplicate", Copy],
                      ["archive", Archive],
                      ["delete", Trash2],
                    ] as const
                  ).map(([action, Icon]) =>
                    (action === "delete" && i.locked) ||
                    (action === "archive" && i.archived) ? null : (
                      <Button
                        variant="ghost"
                        className="px-1 text-xs sm:text-sm lg:px-3"
                        key={action}
                        title={titles[action]}
                        aria-label={titles[action]}
                        onClick={() => open({ action, item: i })}
                      >
                        <Icon />
                        <span className="inline">
                          {titles[action].split(" ")[0]}
                        </span>
                      </Button>
                    ),
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <Dialog.Root
        open={!!edit}
        onOpenChange={(v) => {
          if (!v && !save.isPending) {
            open(undefined);
            save.reset();
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/40" />
          <Dialog.Content className="fixed top-0 bottom-0 right-0 w-full max-w-md overflow-auto overscroll-contain bg-white p-4 sm:p-9">
            {edit && (
              <>
                <div className="flex items-center justify-between">
                  <Dialog.Title>{titles[edit.action]}</Dialog.Title>
                  <Dialog.Close className="p-2" aria-label="Close">
                    <X />
                  </Dialog.Close>
                </div>
                <Dialog.Description className="my-5 text-gray-600">
                  {confirm
                    ? edit.action === "archive"
                      ? "Stop new purchases. Existing plans continue."
                      : "Permanently delete " + item?.name + "?"
                    : "Choose how payers can purchase this item."}
                </Dialog.Description>
                <ItemForm
                  edit={edit}
                  pending={save.isPending}
                  error={save.error?.message}
                  submit={(fields) => save.mutate(fields)}
                />
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
