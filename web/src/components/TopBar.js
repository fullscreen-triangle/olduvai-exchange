import Link from "next/link";

/**
 * The bar across the top of every dashboard page: the exchange's name, the two rails, and room
 * for the search box and the account menu, which place themselves in it.
 *
 * # Why a bar, when the page was bare
 *
 * The dashboard had three things floating over whatever a page drew: a search pill, an account
 * button and, on the finance workbench, the workbench's own title bar underneath both. Nothing
 * said which product this was, and the two rails could only be found by moving the pointer to
 * an edge of the screen or knowing two keys. A bar gives the floating things a place that
 * nothing else draws in, names the product, and puts a visible button on each rail.
 *
 * On a phone the rail buttons are the only way to the rails. There is no pointer to move to an
 * edge and no key to press, and the edge tabs are hidden there because they sat on top of the
 * page's own content (`EdgeSidebar.js`).
 *
 * ⚠️ The rail buttons send the same key the rails already listen for (`[` and `]`,
 * `EdgeSidebar.js`). There is one way a rail opens, and this is another hand on it.
 *
 * `TOP_BAR_PX` is the bar's height. A page that fills the screen starts below it
 * (`finance/workbench/Workbench.module.css` uses the same number).
 */
export const TOP_BAR_PX = 56;

function press(key) {
  window.dispatchEvent(new KeyboardEvent("keydown", { key }));
}

function RailButton({ label, hotkey, side }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        // The rails ignore a key pressed while a field has focus; a button is not a field,
        // but blur anyway so the next `[` typed goes where the reader expects.
        e.currentTarget.blur();
        press(hotkey);
      }}
      title={`${label}: pages on the ${side} rail (${hotkey})`}
      className="flex min-h-[36px] items-center gap-2 rounded-lg border border-transparent px-2.5 py-1.5 text-[13px] text-muted transition-colors hover:border-border hover:bg-surface hover:text-light sm:min-h-0 sm:text-[12px]"
    >
      {label}
      {/* A phone has no `[` key to press, so the key is shown only where there is one. */}
      <kbd className="hidden rounded border border-border px-1 font-mono text-[10px] text-muted/70 sm:inline">{hotkey}</kbd>
    </button>
  );
}

export default function TopBar() {
  return (
    <header
      className="fixed inset-x-0 top-0 z-20 flex items-center justify-between border-b border-border/70 bg-dark/85 px-3 backdrop-blur sm:px-5"
      style={{ height: TOP_BAR_PX }}
    >
      <div className="flex items-center gap-2 sm:gap-4">
        <Link href="/dashboard" className="flex items-center gap-2.5 text-light transition-opacity hover:opacity-80" aria-label="Olduvai Exchange: home">
          <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-[13px] font-semibold text-dark">
            O
          </span>
          <span className="hidden text-[13px] font-medium tracking-tight lg:inline">Olduvai Exchange</span>
        </Link>
        <nav aria-label="Rails" className="flex items-center gap-1">
          <RailButton label="Context" hotkey="[" side="left" />
          <RailButton label="Process" hotkey="]" side="right" />
        </nav>
      </div>
      {/* The search box (SearchPalette) and the account menu (AccountMenu) are fixed to this
          bar's centre and right edge by their own components. */}
      <div aria-hidden="true" className="w-9" />
    </header>
  );
}
