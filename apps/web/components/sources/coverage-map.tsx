import type { CoverageTable, TableCoverage } from "@opendash/core";
import { Circle, CircleCheck, CircleDashed, Star } from "lucide-react";
import Link from "next/link";
import { type CoverageTile, coverageTiles, type TileSize } from "@/lib/coverage-tiles";
import { count } from "@/lib/format";

const SIZE: Record<TileSize, string> = {
  lg: "col-span-2 row-span-2",
  md: "col-span-2",
  sm: "",
};

const STATE = {
  verified: {
    tile: "border-success bg-success-soft",
    icon: CircleCheck,
    tone: "text-success",
    label: "Verified dataset",
  },
  draft: {
    tile: "border-dashed border-accent bg-accent-soft",
    icon: CircleDashed,
    tone: "text-accent",
    label: "Draft only",
  },
  none: { tile: "border-border bg-surface-secondary", icon: Circle, tone: "text-muted-tertiary", label: "No dataset" },
} as const;

/** What a tile says in a sentence: for its hover and for a screen reader. */
function sentenceOf(t: CoverageTable): string {
  const by = t.datasets.map((d) => `${d.label}${d.verified ? "" : " (not verified)"}`).join(", ");
  return [
    t.name,
    t.state === "verified"
      ? `read by ${by}`
      : t.state === "draft"
        ? `only read by datasets waiting for approval: ${by}`
        : "no dataset reads it",
    t.queries > 0 ? `read by ${count(t.queries, "team query run", "team query runs")}` : null,
    t.rows !== null ? count(Math.round(t.rows), "row") : null,
    t.key ? "one of the key tables Readiness counts" : null,
    t.learned ? null : "known, not learned",
  ]
    .filter(Boolean)
    .join(" · ");
}

function Tile({ sourceId, tile: { table: t, size } }: { sourceId: string; tile: CoverageTile }) {
  const s = STATE[t.state];
  const Icon = s.icon;
  const name = t.name.split(".").at(-1) ?? t.name;
  return (
    <li className={`${SIZE[size]} min-w-0`}>
      <Link
        href={`/data/sources/${sourceId}/catalog?table=${t.id}`}
        title={sentenceOf(t)}
        aria-label={sentenceOf(t)}
        className={`flex h-full min-w-0 flex-col justify-between gap-1 rounded-xl border px-2.5 py-2 hover:border-accent ${s.tile}`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Icon className={`size-3.5 shrink-0 ${s.tone}`} aria-hidden />
          <span className={`truncate font-mono text-small ${t.learned ? "" : "text-muted"}`}>{name}</span>
          {t.key ? <Star className="ms-auto size-3 shrink-0 text-muted" aria-hidden /> : null}
        </span>
        {size === "lg" ? (
          <span className="truncate text-small text-muted">
            {t.datasets.length ? t.datasets.map((d) => d.label).join(", ") : "No dataset reads it"}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

/**
 * Coverage: a source's tables as tiles, coloured by whether a verified dataset reads them and sized by how much the
 * team's queries read them, so what's most used and not modelled yet stands out. The same rule the readiness score
 * counts its key tables by. A tile opens its table in the Catalog.
 */
export function CoverageMap({ sourceId, coverage }: { sourceId: string; coverage: TableCoverage }) {
  if (!coverage.tables.length) return null;
  const { tiles, sizedBy, rest, counts, key } = coverageTiles(coverage);
  const legend = [
    ["verified", counts.verified],
    ["draft", counts.draft],
    ["none", counts.none],
  ] as const;
  return (
    <section aria-labelledby="coverage-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="coverage-title" className="text-body font-medium">
          Coverage
        </h2>
        <span className="text-small text-muted-tertiary">
          {key.total
            ? `${key.covered} of ${count(key.total, coverage.history ? "most-used table" : "key table")} read by a verified dataset`
            : null}
        </span>
      </div>
      <ul className="coverage-map">
        {tiles.map((tile) => (
          <Tile key={tile.table.id} sourceId={sourceId} tile={tile} />
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted">
        {legend.map(([state, n]) => {
          const Icon = STATE[state].icon;
          return (
            <span key={state} className="flex items-center gap-1.5">
              <Icon className={`size-3.5 ${STATE[state].tone}`} aria-hidden />
              {STATE[state].label}
              <span className="text-muted-tertiary tabular-nums">{n.toLocaleString("en-US")}</span>
            </span>
          );
        })}
        {key.total ? (
          <span className="flex items-center gap-1.5">
            <Star className="size-3 text-muted" aria-hidden />
            Key table, counted by Readiness
            <span className="text-muted-tertiary tabular-nums">{key.total}</span>
          </span>
        ) : null}
      </div>
      <p className="text-small text-muted-tertiary">
        {sizedBy === "queries"
          ? "Most useful first, sized by how much your team's queries read each table."
          : sizedBy === "rows"
            ? "Most useful first, sized by rows: OpenDash can't see how your team queries this source."
            : "Most useful first."}
        {rest.total
          ? ` ${count(rest.total, "more table")} not drawn${
              rest.verified || rest.draft
                ? `: ${[
                    rest.verified ? `${rest.verified} read by a verified dataset` : null,
                    rest.draft ? `${rest.draft} by a draft only` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}`
                : ", none read by a dataset"
            }.`
          : ""}
        {coverage.unmeasured
          ? ` ${count(coverage.unmeasured, "verified dataset")} ${coverage.unmeasured === 1 ? "hasn't" : "haven't"} been tested since changing: sync to see which tables ${coverage.unmeasured === 1 ? "it reads" : "they read"}.`
          : ""}
      </p>
    </section>
  );
}
