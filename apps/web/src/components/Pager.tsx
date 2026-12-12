/** Client-side pager over the cached feed; "Load older" pulls the next relay page. */
import { PAGE_SIZES } from "../lib/facets";

export default function Pager({
  page,
  pages,
  per,
  total,
  hasMore,
  loadingOlder,
  onPage,
  onPer,
  onLoadOlder,
}: {
  page: number;
  pages: number;
  per: number;
  total: number;
  hasMore: boolean;
  loadingOlder: boolean;
  onPage: (p: number) => void;
  onPer?: (n: number) => void;
  onLoadOlder: () => void;
}) {
  const btn =
    "rounded-lg border border-edge px-3 py-1.5 text-xs font-semibold text-ink hover:bg-edge disabled:opacity-50 disabled:cursor-not-allowed";
  const last = page >= pages;
  const from = total === 0 ? 0 : (page - 1) * per + 1;
  const to = Math.min(total, page * per);
  return (
    <nav className="flex items-center gap-3 flex-wrap" aria-label="pagination">
      <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ← Prev
      </button>
      <span className="font-mono text-xs text-ink-dim">
        {from}–{to} of {total}
        {hasMore ? "+" : ""} · page {page}/{pages}
        {hasMore ? "+" : ""}
      </span>
      {!last ? (
        <button type="button" className={btn} onClick={() => onPage(page + 1)}>
          Next →
        </button>
      ) : hasMore ? (
        <button type="button" className={btn} disabled={loadingOlder} onClick={onLoadOlder}>
          {loadingOlder ? "fetching older…" : "Load older from relays →"}
        </button>
      ) : (
        <button type="button" className={btn} disabled>
          Next →
        </button>
      )}
      {onPer && (
        <label className="ml-auto flex items-center gap-2 text-xs text-ink-dim">
          per page
          <select
            value={per}
            onChange={(e) => onPer(Number(e.target.value))}
            className="rounded-lg border border-edge bg-surface px-2 py-1 text-xs text-ink focus:outline-none focus:border-primary"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
    </nav>
  );
}
