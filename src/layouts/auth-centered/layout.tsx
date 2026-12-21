export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh grid grid-cols-1 place-items-center p-4">
      {children}
    </main>
  );
}
