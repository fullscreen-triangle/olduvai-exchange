import AccountMenu from "@/components/account/AccountMenu";
import EdgeSidebar from "@/components/EdgeSidebar";
import PositionBootstrap from "@/components/PositionBootstrap";
import SearchPalette from "@/components/search/SearchPalette";
import TopBar from "@/components/TopBar";
import TransitionEffect from "@/components/TransitionEffect";
import { LEFT_RAIL, RIGHT_RAIL } from "@/lib/navigation";
import useAccount from "@/lib/useAccount";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect } from "react";

/**
 * The frame every signed-in page sits in: both rails and the search box, and nothing else
 * chrome-like. Search belongs to neither rail: it reaches the context pages, the process pages
 * and the notes alike (`components/search/SearchPalette.js`).
 *
 * ⚠️ Mounted per-page rather than in `_app`, deliberately. The landing page is the model
 * and nothing else, and the auth pages are for people with no rails to show — putting this
 * in `_app` would have put two edge triggers on all of them.
 */
export default function DashboardLayout({ title, children }) {
  // ⭐ The dashboard is for people with an account. A visitor without one is sent to sign in
  // and brought back to the page they asked for. ⚠️ This is a courtesy, not the protection:
  // every request a dashboard page makes is refused by `olduvai-server` without a session,
  // whether or not this redirect ran.
  const { loading, account } = useAccount();
  const router = useRouter();
  useEffect(() => {
    // ⚠️ Only while the address is still a dashboard page. During the navigation this starts,
    // `router.asPath` is already `/signin?next=…` while this layout is still mounted, and
    // redirecting again from there nested one `next` inside another.
    if (loading || account || !router.pathname.startsWith("/dashboard")) return;
    router.replace(`/signin?next=${encodeURIComponent(router.asPath)}`);
  }, [loading, account, router]);

  return (
    <>
      <Head>
        <title>{title ? `${title} · Olduvai Exchange` : "Olduvai Exchange"}</title>
      </Head>
      <TransitionEffect />
      <TopBar />

      <EdgeSidebar
        side="left"
        title="Context"
        hotkey="["
        items={LEFT_RAIL}
        footer={
          <Link
            href="/dashboard"
            className="block rounded-lg px-3 py-2 text-xs text-muted transition-colors hover:bg-surfaceHover hover:text-light"
          >
            ← Composer
          </Link>
        }
      />

      <EdgeSidebar
        side="right"
        title="Process"
        hotkey="]"
        items={RIGHT_RAIL}
        footer={
          <p className="px-3 text-[11px] leading-relaxed text-muted/60">
            Process views read the exchange&apos;s own record. Context does not.
          </p>
        }
      />

      {/* ⭐ Mounted in the frame rather than on a page, because it must run once per session and
          not once per page. Every left-rail view is centred on a folded position, so acquiring
          one is a property of being in the dashboard at all — not of having navigated to the one
          page that happened to carry the button. */}
      {account && <PositionBootstrap />}

      {/* Ctrl+K or `/` on every dashboard page: pages at once, notes and literature on Enter. */}
      <SearchPalette />
      <AccountMenu />

      {children}
    </>
  );
}
