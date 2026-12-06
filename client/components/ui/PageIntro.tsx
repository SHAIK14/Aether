import Link from "next/link";

/** One plain line under a page title: what the page shows and how to read it. */
export function PageIntro({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs text-muted">
      {children}{" "}
      <Link
        href="/glossary"
        className="whitespace-nowrap hover:text-primary hover:underline"
      >
        Terms ↗
      </Link>
    </p>
  );
}
