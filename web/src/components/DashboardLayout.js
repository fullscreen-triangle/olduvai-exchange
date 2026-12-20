import AccountMenu from "@/components/account/AccountMenu";
import PositionBootstrap from "@/components/PositionBootstrap";
import SearchPalette from "@/components/search/SearchPalette";
import { GATES, findEntry } from "@/lib/navigation";
import { ITEMS, PROFILES_HREF, labelOf, listedFamilies } from "@/lib/profile/items";
import useProfiles from "@/lib/profile/useProfiles";
import useAccount from "@/lib/useAccount";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";

/**
 * The frame every signed-in page sits in, in the form the extensions use.
 *
 * # ⭐ What it is copied from
 *
 * The weather explorer (geodcat-ap-plus-weather) is a bar, a list of families with their tools
 * under them, and a page. GeoDCAT Studio (geodcat-ap-plus-consumer) is the same with the
 * workspace chosen in the bar. This is both: the **profile** is chosen in the bar, where the
 * Studio has its folder, and the list on the left is what that profile is asked about, where
 * the explorer has its families.
 *
 * It replaces a bar and two edge rails, "Context" on the left and "Process" on the right. The
 * distinction they drew is kept and is now written out: a family says what answers it, the
 * families about the profile come first, and **You** and **Exchange** are listed apart
 * (`lib/profile/items.js`).
 *
 * # ⚠️ Narrow screens, and pages that need the whole width
 *
 * Below 900 px the list is behind the Menu button, as it was behind two buttons before; the
 * extensions put it above the page there, which on a phone is two screens of links before any
 * content. A page that is itself a workbench (`wide`) starts with the list closed at every
 * width, for the same reason.
 *
 * ⚠️ Mounted per page rather than in `_app`, deliberately: the landing page and the sign-in
 * pages are for people with no profile to show.
 */
export default function DashboardLayout({ title, children, wide = false }) {
  // ⭐ The dashboard is for people with an account. A visitor without one is sent to sign in
  // and brought back to the page they asked for. ⚠️ This is a courtesy, not the protection:
  // every request a dashboard page makes is refused by `olduvai-server` without a session,
  // whether or not this redirect ran.
  const { loading, account } = useAccount();
  const router = useRouter();
  useEffect(() => {
    if (loading || account || !router.pathname.startsWith("/dashboard")) return;
    router.replace(`/signin?next=${encodeURIComponent(router.asPath)}`);
  }, [loading, account, router]);

  const { ready, profiles, selected, select } = useProfiles();
  const [open, setOpen] = useState(false);
  // A page change closes the list on a narrow screen; on a wide one it was never a drawer.
  useEffect(() => setOpen(false), [router.pathname]);

  const items = Object.keys(ITEMS).length;

  return (
    <div className="x-app">
      <Head>
        <title>{title ? `${title} · Olduvai Exchange` : "Olduvai Exchange"}</title>
      </Head>

      <header className="x-top">
        <button
          type="button"
          className={`x-menu ${wide ? "x-always" : ""}`}
          aria-expanded={open}
          aria-controls="x-families"
          onClick={() => setOpen((v) => !v)}
        >
          Menu
        </button>
        <Link href="/dashboard" className="x-brand">
          <span className="x-logo" aria-hidden="true" />
          <strong>Olduvai Exchange</strong>
          <span className="x-muted x-small">
            {ready ? `${profiles.length} ${profiles.length === 1 ? "profile" : "profiles"} · ${items} items` : ""}
          </span>
        </Link>

        <div className="x-ws">
          {ready && profiles.length > 0 && (
            <select
              className="x-in"
              aria-label="Profile the pages report for"
              title="The profile every item is reported for"
              value={selected?.id ?? ""}
              onChange={(e) => select(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}
          <Link href={PROFILES_HREF} className="x-btn">
            {ready && profiles.length === 0 ? "New profile…" : "Profiles…"}
          </Link>
        </div>
        <div className="x-top-space" />
        {/* The search box and the account button are fixed here (their own components). */}
        <div className="x-top-reserved" />
      </header>

      <div className={`x-body ${wide && !open ? "x-wide" : ""}`}>
        <nav id="x-families" aria-label="Items and pages" className={`x-families ${open ? "open" : ""} ${wide && !open ? "x-shut" : ""}`}>
          {listedFamilies().map((f, i) => (
            <section key={f.key}>
              {i === 0 && (
                <h3>
                  {selected ? selected.title : "No profile yet"}
                  <small>
                    {selected
                      ? `${selected.place.latitude.toFixed(3)}, ${selected.place.longitude.toFixed(3)} · declared`
                      : "the items below need one"}
                  </small>
                </h3>
              )}
              <h3>
                {f.label}
                <small>{f.of}</small>
              </h3>
              <ul>
                {f.items.map((href) => (
                  <li key={href}>
                    <Link href={href} className={router.pathname === href ? "on" : undefined} aria-current={router.pathname === href ? "page" : undefined}>
                      {labelOf(href)}
                      <Mark href={href} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section>
            <h3>Profiles</h3>
            <ul>
              <li>
                <Link href={PROFILES_HREF} className={router.pathname === PROFILES_HREF ? "on" : undefined}>
                  Write and keep profiles
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className={router.pathname === "/dashboard" ? "on" : undefined}>
                  Ask the assistant
                </Link>
              </li>
            </ul>
          </section>
        </nav>

        <div style={{ minWidth: 0 }}>{children}</div>
      </div>

      {/* ⭐ Mounted in the frame rather than on a page, because it must run once per session and
          not once per page: the pages under You are centred on a folded position, so acquiring
          one is a property of being in the dashboard at all. */}
      {account && <PositionBootstrap />}

      {/* Ctrl+K or `/` on every dashboard page: pages at once, notes and literature on Enter. */}
      <SearchPalette />
      <AccountMenu />
    </div>
  );
}

/**
 * A small word beside a page that cannot answer yet, from the manifest's own gate.
 *
 * ⚠️ Only for a gate nothing a participant does will open (no provider, no method, sealed
 * sensors). "Needs a position" is not marked: it is true until it is not, per participant,
 * and the list would have to ask the server to know.
 */
const CLOSED = new Set(["no-provider", "no-forecast-method", "sealed-sensors", "cohesion-gate", "gate-and-ledger"]);

function Mark({ href }) {
  const gate = findEntry(href)?.blockedBy;
  if (!gate || !CLOSED.has(gate) || !GATES[gate]) return null;
  // Traffic names `no-provider` as its fallback and has a provider where a key is set.
  if (href === "/dashboard/traffic") return null;
  return (
    <span className="x-mark" title={GATES[gate].title}>
      not yet
    </span>
  );
}
