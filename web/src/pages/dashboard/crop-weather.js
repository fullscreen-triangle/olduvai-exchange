import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import ProfileRdf from "@/components/ext/ProfileRdf";
import { Field, PlaceFields, Refusal, Tabs, Title } from "@/components/ext/parts";
import CropWeather from "@/components/weather/CropWeather";
import WeatherTools from "@/components/weather/WeatherTools";
import { ITEMS, PROFILES_HREF, familyOf } from "@/lib/profile/items";
import { PROFILE, hasRequirements } from "@/lib/profile/store";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/router";

const ProfileScene = dynamic(() => import("@/components/scene/ProfileScene"), {
  ssr: false,
  loading: () => <p className="x-muted">Loading the scene…</p>,
});

const HREF = "/dashboard/crop-weather";

/**
 * Requirements: the profile's requirements, checked against a forecast for its place.
 *
 * ⭐ This is the item a profile was invented for (note 48), and the one whose answer is a
 * decision: a verdict per requirement per hour.
 *
 * ⚠️ The exchange's one profile (`lib/profile/store.js`, note 58) is a place alone and states
 * no requirement, so the report says that and decides nothing. The check itself is kept: a
 * profile that states requirements is checked as before. The scene, the RDF and the weather
 * engine's own tools do not wait on requirements.
 *
 * ⚠️ None of it reaches the exchange's server: the forecast is asked of Open-Meteo from this
 * tab and the engine runs in this tab (`components/weather/CropWeather.js`).
 */
export default function Page() {
  const router = useRouter();
  const item = ITEMS[HREF];
  const family = familyOf(HREF);
  const profile = PROFILE;
  const tabs = [
    { id: "report", label: "Report" },
    { id: "scene", label: "Scene" },
    { id: "rdf", label: "RDF" },
    { id: "tools", label: "Every tool" },
  ];
  const tab = tabs.some((t) => t.id === router.query.tab) ? router.query.tab : "report";
  const requires = profile && hasRequirements(profile);

  return (
    <DashboardLayout title={item.label}>
      <main className="x-main" style={{ maxWidth: "1500px" }}>
        <Title badges={[{ text: family.label.toLowerCase(), title: family.of }, { text: item.band, accent: true }, { text: "declared place" }]}>
          {item.label}
        </Title>
        <p className="x-question">{item.question}</p>
        <p className="x-method">{item.method}</p>

        <Tabs tabs={tabs} current={tab} hrefFor={(id) => ({ pathname: HREF, query: id === "report" ? {} : { tab: id } })} />

        {tab === "report" && (
          <>
            <section className="x-inputs" aria-label="Inputs" style={{ marginBottom: "1.2rem" }}>
              <h2 className="x-h2">Inputs</h2>
              <Field name="profile" doc="what this item is reported for">
                <span>{profile.title}</span>{" "}
                <Link href={PROFILES_HREF} className="x-small" style={{ color: "var(--accent)" }}>
                  about
                </Link>
              </Field>
              <PlaceFields place={profile.place} />
              {requires && (
                <>
                  <Field name="sowing" doc="the day the season's stages are counted from">
                    <span className="x-mono">{profile.season.sowing}</span>
                  </Field>
                  <Field name="stages" doc="the parts of the season a requirement can hold in">
                    <span>{profile.stages.map((s) => s.label ?? s.key).join(" · ")}</span>
                  </Field>
                  <Field name="requirements" doc="what the crop needs of the weather; thresholds are template defaults unless you set them">
                    <ul className="x-chips">
                      {profile.requirements.map((r) => (
                        <li key={r.id}>{r.id}</li>
                      ))}
                    </ul>
                  </Field>
                </>
              )}
            </section>

            {requires ? (
              <CropWeather profile={profile} />
            ) : (
              <Refusal
                label="absent"
                blocker="plan"
                needs="requirements. The profile is a place alone: nothing is required of its weather, so there is nothing to decide here. What the exchange sets out to find for this ground is on the Reasons item, and its weather is on Conditions."
              />
            )}
          </>
        )}

        {tab === "scene" && <ProfileScene profile={profile} focus="weather" seed={null} />}
        {tab === "rdf" && <ProfileRdf profile={profile} />}

        {/* ⭐ The engine's whole surface, not only what a crop profile uses: any of the weather
            extension's tools, with its own inputs. It needs no profile. */}
        {tab === "tools" && (
          <div style={{ maxWidth: "62rem" }}>
            <WeatherTools />
          </div>
        )}

        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about crop weather</h2>
          <Assistant placeholder="Ask about crop weather" />
        </section>
      </main>
    </DashboardLayout>
  );
}
