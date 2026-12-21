import { Brand } from "src/components/logo";
export function SimpleLayout({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <>
      {" "}
      <header className="bg-white border-b">
        <div
          className={
            "mx-auto flex justify-between items-center py-5 px-4 sm:px-8 " +
            (wide ? "max-w-6xl" : "max-w-5xl")
          }
        >
          <Brand />
          <span className="badge">Test mode</span>
        </div>
      </header>
      {children}
    </>
  );
}
