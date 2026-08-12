import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";

export const metadata = {
  title: "How to read the Rotation Map — Aether",
  description: "A practical guide to the Sector Rotation Graph: quadrants, RS-Ratio, RS-Momentum, and every control on the page.",
};

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 border-b border-border py-6 first:pt-0 last:border-0">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-primary">{title}</h2>
      <div className="mt-3 space-y-3 text-[13px] leading-relaxed text-secondary">{children}</div>
    </section>
  );
}

function Quad({ name, axes, meaning }: { name: string; axes: string; meaning: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <div className="font-data text-[11px] font-semibold uppercase tracking-wide text-primary">{name}</div>
      <div className="mt-1 font-data text-[11px] text-muted">{axes}</div>
      <p className="mt-1.5 text-[12px] text-secondary">{meaning}</p>
    </div>
  );
}

export default function RotationGuidePage() {
  return (
    <AppShell dense>
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center justify-between">
          <Link
            href="/rotation"
            className="text-[11px] font-semibold uppercase tracking-wide text-muted hover:text-primary"
          >
            ← Back to rotation map
          </Link>
          <span className="font-data text-[11px] text-muted">Guide</span>
        </div>

        <h1 className="mt-3 text-[24px] font-semibold tracking-tight text-primary">
          How to read the Rotation Map
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-secondary">
          The Rotation Map (an RRG-style chart) answers one question: which sectors have real
          tailwinds right now, and which are fading — before that shows up in a simple return
          ranking. This page walks through what the chart actually plots, what each control on{" "}
          <Link href="/rotation" className="text-accent hover:underline">
            /rotation
          </Link>{" "}
          does, and how to read it without fooling yourself.
        </p>

        <Section id="axes" title="1. What the two axes mean">
          <p>
            Every dot is one sector (or industry, or stock — see “Granularity” below) plotted
            against a benchmark, on two axes:
          </p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong className="text-primary">RS-Ratio (x-axis)</strong> — is the sector
              outperforming or underperforming the benchmark, in level terms? It&apos;s the
              sector&apos;s own equal-weight index divided by the benchmark&apos;s index, rebased
              to <strong>100</strong> at the start of the lookback window. Above 100 = ahead of
              the benchmark since the window started; below 100 = behind.
            </li>
            <li>
              <strong className="text-primary">RS-Momentum (y-axis)</strong> — is that
              outperformance accelerating or decelerating? It&apos;s the RS-Ratio today minus the
              RS-Ratio N bars ago (the “momentum window”), in points. Above 0 = the ratio is
              rising; below 0 = it&apos;s falling.
            </li>
          </ul>
          <p>
            Together they separate two questions a plain 1-month-return leaderboard conflates:{" "}
            <em>“is this sector strong”</em> vs <em>“is that strength still building or already
            spent.”</em> A sector can be the best performer on the page and still sit in the
            Weakening quadrant, because the ratio is high but momentum has already rolled over.
          </p>
        </Section>

        <Section id="quadrants" title="2. The four quadrants">
          <p>
            The crosshair at (Ratio 100, Momentum 0) splits the chart into four zones. Healthy
            rotation moves through them roughly clockwise: <strong>Improving → Leading →
            Weakening → Lagging</strong> → back to Improving — though real sectors loop, reverse,
            and sit still for long stretches too.
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Quad
              name="Leading"
              axes="Ratio > 100 · Momentum > 0"
              meaning="Outperforming and still accelerating — the strongest state. Often already crowded; the question is how much of the move is left."
            />
            <Quad
              name="Weakening"
              axes="Ratio > 100 · Momentum ≤ 0"
              meaning="Still outperforming on level, but momentum has turned down. The early warning quadrant — this is usually where Leading sectors go first."
            />
            <Quad
              name="Lagging"
              axes="Ratio ≤ 100 · Momentum ≤ 0"
              meaning="Underperforming and still losing ground. The weakest state — usually not interesting until momentum stops falling."
            />
            <Quad
              name="Improving"
              axes="Ratio ≤ 100 · Momentum > 0"
              meaning="Still behind the benchmark on level, but momentum has turned up. The early quadrant for a turnaround — often where new leadership is born."
            />
          </div>
          <p>
            The <strong className="text-primary">Quadrant</strong> filter row above the chart
            (Leading / Weakening / Lagging / Improving, each with a live count) narrows both the
            chart and the desk table to just one or more quadrants — useful when you only want to
            scan, say, Improving candidates.
          </p>
        </Section>

        <Section id="trail" title="3. The trail, dot size, and heading arrow">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong className="text-primary">The tail</strong> is the sector&apos;s path over
              the last N sessions — each point is that day&apos;s (Ratio, Momentum) pair. A
              tightly curling tail near the crosshair means the sector is basing; a long straight
              tail means a sustained, one-directional move.
            </li>
            <li>
              <strong className="text-primary">Dot size</strong> scales with the number of
              constituent names behind that point (member_count) — a sector index built from 40
              stocks draws a bigger dot than one built from 6, so breadth is visible at a glance.
            </li>
            <li>
              <strong className="text-primary">Heading</strong> (shown once you select a
              sector) is the direction of the trail&apos;s last leg, as an angle: 0–90° means both
              ratio and momentum are still rising (“Strengthening”); 90–180° means momentum has
              started rolling over while ratio is still climbing (“Losing steam”); 180–270° means
              both are falling (“Weakening”); 270–360° means momentum is troughing while ratio is
              still falling (“Basing”). The small lime arrowhead on the chart points the same way.
              This is our own convention, not an official part of the RRG methodology.
            </li>
          </ul>
        </Section>

        <Section id="controls" title="4. Every control on the page, and what it actually changes">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-primary">Window</strong> (1M – 3Y) — how many raw trading
              days feed the calculation. This sets both the RS-Ratio rebasing start date and how
              much history is available to resample into weekly/monthly bars — a 3-year window is
              needed to get a useful number of Monthly bars, for example.
            </li>
            <li>
              <strong className="text-primary">Interval</strong> (Daily / Weekly / Monthly) — the
              bar size. Weekly keeps the last trading day of each ISO week; Monthly keeps the last
              trading day of each calendar month. This is real resampling of the daily index
              series, not a visual smoothing trick — switching intervals changes the actual
              RS-Ratio/RS-Momentum values and can move a sector into a different quadrant, because
              weekly/monthly bars react to different swings than daily ones.
            </li>
            <li>
              <strong className="text-primary">Sector / Industry</strong> — granularity. Sector
              is the ~22 official NSE sectors; Industry is the ~58 finer Screener industries
              underneath them. Selecting a dot and clicking <em>“Drill into stocks →”</em> switches
              to the individual stocks inside that sector/industry, computed directly off each
              stock&apos;s own price series (no synthetic index at that level).
            </li>
            <li>
              <strong className="text-primary">vs (benchmark)</strong> — which cap-segment index
              to measure relative strength against: Nifty 50 through Total Market. All of these
              are self-computed equal-weight indices built the same way as the sector legs, so the
              comparison is methodologically consistent (not official-index-math vs
              synthetic-math).
            </li>
            <li>
              <strong className="text-primary">Smoothed / Raw</strong> — toggles EMA smoothing on
              the RS-Ratio (α = 2/(m+1), m = 14 bars by default) on or off. Smoothed damps
              day-to-day noise so the dot doesn&apos;t flicker between quadrants on a single
              volatile session; Raw shows the literal rebased ratio with no smoothing.
            </li>
            <li>
              <strong className="text-primary">Tail</strong> — how many bars of trail history are
              drawn/returned (3–40). A short tail highlights the most recent move; a long tail
              shows the full arc of a rotation cycle.
            </li>
            <li>
              <strong className="text-primary">Sort: Ratio / Rotation</strong> — Ratio sorts the
              desk table by RS-Ratio, descending (the default). Rotation instead surfaces sectors
              whose quadrant just changed since the previous bar first, tie-broken by the size of
              the momentum move — i.e. sectors that are actively flipping right now, not just the
              ones already furthest into Leading.
            </li>
          </ul>
        </Section>

        <Section id="example" title="5. A worked example">
          <p>
            Say Healthcare shows Ratio 107, Momentum +0.1, quadrant Leading, with a heading of
            49° (“Strengthening”). Read that as: Healthcare has outperformed the chosen benchmark
            by about 7% since the window started, and while momentum is only barely positive right
            now, the last leg of its trail is still climbing on both axes — early-stage strength,
            not yet stretched. Compare that to a sector at Ratio 115, Momentum −3: also
            outperforming, but Weakening — the move already happened and is now fading. The first
            is arguably more interesting going forward than the second, even though the second has
            a higher Ratio today. This is exactly the distinction the two axes exist to make.
          </p>
        </Section>

        <Section id="caveats" title="6. What this is not">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              Not a clone of Julius de Kempenaer&apos;s proprietary RRG. JdK never published the
              exact formula; this is a transparent, from-scratch approximation using a documented
              rebasing + EMA-smoothing method, not a reverse-engineered copy.
            </li>
            <li>
              Not survivorship-bias-free. Sector and benchmark membership reflects current index
              constituents — there&apos;s no historical reconstitution, so a stock that was added
              to an index last month doesn&apos;t retroactively appear in that index&apos;s trail
              a year ago.
            </li>
            <li>
              Not a signal by itself. Quadrant position is a description of relative strength and
              its direction, not a buy/sell instruction — pair it with the stock/sector
              fundamentals elsewhere in Aether before acting on it.
            </li>
          </ul>
        </Section>

        <div className="pb-8 pt-2">
          <Link
            href="/rotation"
            className="inline-block rounded-lg px-4 py-2 text-[12px] font-semibold is-cta-charcoal"
          >
            Open the rotation map →
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
