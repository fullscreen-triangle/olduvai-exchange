import DashboardLayout from "@/components/DashboardLayout";
import { Title } from "@/components/ext/parts";
import { PROFILE } from "@/lib/profile/store";
import dynamic from "next/dynamic";
import Link from "next/link";

// The globe runs in the browser only: nothing of it is rendered on the server.
const OrbitScene = dynamic(() => import("@/components/time/OrbitScene"), {
  ssr: false,
  loading: () => <p className="x-muted">Loading the scene…</p>,
});

/**
 * Orbits and ground: the satellites that read the profile's ground and something moving on
 * that ground, in one scene on one clock.
 *
 * # ⭐ Why one scene
 *
 * A satellite and a vehicle are said the same way in CZML, the format a Cesium globe plays:
 * a thing whose position is a function of time. Put in one document they share a clock, and
 * a question about both can be drawn at every instant: which satellites are above this
 * object's horizon now. `lib/czml/ground.js` writes the document; `components/time/OrbitScene.js`
 * plays it, in parts, as the clock needs them.
 *
 * # ⚠️ What is read, what is stated, what is recorded
 *
 * The orbits are the exchange's engine carrying each satellite's published elements forward
 * (`/api/orbit/tracks`). The object on the ground is a path the page states, a line the
 * participant drew moved along at a stated speed, or the participant's own GPX recording.
 * The page says which, beside the control that chooses it.
 *
 * The time scene on the Predictions page (`TimeScene`) is about the captures and what was
 * read of the ground; this one is about where things are.
 */
export default function Page() {
  const place = PROFILE.place;
  return (
    <DashboardLayout title="Orbits and ground">
      <main className="x-main" style={{ maxWidth: "1500px" }}>
        <Title
          badges={[
            { text: "satellites", title: "Sentinel-2A, 2B and 2C, Terra and Aqua: the satellites whose readings of this ground the exchange uses." },
            { text: "one clock", accent: true, title: "Everything in the scene, in orbit or on the ground, is placed by one clock." },
            { text: "declared place", title: "The place is the profile's, as declared. It is not an observed position." },
          ]}
        >
          Orbits and ground
        </Title>
        <p className="x-question">Where are the satellites that read this ground, and what on the ground can they see, on one clock?</p>
        <p className="x-method">
          Each satellite&apos;s orbit is published as a short set of numbers, its elements. The exchange&apos;s engine carries the newest elements forward to every minute of the clock, and that
          is where the satellite is drawn. On the ground there is one object that moves: a path this page states, a line you drew on the{" "}
          <Link href="/dashboard/regions" style={{ color: "var(--accent)" }}>Regions</Link> page with a stated speed along it, or your own recording. A line from a satellite to the object
          means the satellite is above the object&apos;s level horizon at that instant, as seen from where the object then is. It does not mean the satellite&apos;s sensor is looking at
          it, or that hills leave the sky open.
        </p>

        <OrbitScene place={place} placeName={place.name ?? PROFILE.title} />
      </main>
    </DashboardLayout>
  );
}
