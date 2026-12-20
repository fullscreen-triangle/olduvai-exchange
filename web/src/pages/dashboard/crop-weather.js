import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import ProfileRdf from "@/components/ext/ProfileRdf";
import { Field, PlaceFields, Refusal, Tabs, Title } from "@/components/ext/parts";
import CropWeather from "@/components/weather/CropWeather";
import WeatherTools from "@/components/weather/WeatherTools";
import { ITEMS, PROFILES_HREF, familyOf } from "@/lib/profile/items";
import { hasRequirements } from "@/lib/profile/store";
import useProfiles from "@/lib/profile/useProfiles";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/router";

const ProfileScene = dynamic(() => import("@/components/scene/ProfileScene"), {
  ssr: false,
  loading: () => <p className="x-muted">Loading the scene…</p>,
});

const HREF = "/dashboard/crop-weather";

/**
 * Requirements: the selected profile's requirements, checked against a forecast for its place.
 *
 * ⭐ This is the item a profile was invented for (note 48), and the one whose answer is a
 * decision: a verdict per requirement per hour. It was a three-step page that wrote its own
 * profile and forgot it. The profile is now written and kept on the Profiles page, and this
 * page reports for whichever is selected, like every other item.
 *
 * ⚠️ None of it reaches the exchange's server: the forecast is asked of Open-Meteo from this
 * tab and the engine runs in this tab (`components/weather/CropWeather.js`).
 */
export default function Page() {
  const router = useRouter();
  const item = ITEMS[HREF];
  const family = familyOf(HREF);
  const { ready, selected: profile } = useProfiles();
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
        <Title badges={[{ text: family.label.toLowerCase(), title: family.of }, { text: item.band, accent: true }, profile && { text: "declared place" }]}>
          {item.label}
        </Title>
        <p className="x-question">{item.question}</p>
        <p className="x-method">{item.method}</p>

        <Tabs tabs={tabs} current={tab} hrefFor={(id) => ({ pathname: HREF, query: id === "report" ? {} : { tab: id } })} />

        {!ready && <p className="x-muted">Reading the profiles kept in this browser…</p>}

        {ready && !profile && tab !== "tools" && (
          <Refusal label="absent" blocker="profile" needs="a profile: a place, a crop, and what the crop needs of the weather. Write one on the Profiles page.">
            <p>
              <Link href={PROFILES_HREF} className="x-btn x-primary">
                New profile…
              </Link>
            </p>
          </Refusal>
        )}

        {profile && tab === "report" && (
          <>
            <section className="x-inputs" aria-label="Inputs" style={{ marginBottom: "1.2rem" }}>
              <h2 className="x-h2">Inputs</h2>
              <Field name="profile" doc="what this item is reported for">
                <span>{profile.title}</span>{" "}
                <Link href={PROFILES_HREF} className="x-small" style={{ color: "var(--accent)" }}>
                  edit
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
                needs="requirements. This profile is a place only, so nothing is required of its weather and there is nothing to decide. Its conditions are on the Conditions item; a crop profile has requirements."
              />
            )}
          </>
        )}

        {profile && tab === "scene" && <ProfileScene profile={profile} focus="weather" seed={null} />}
        {profile && tab === "rdf" && <ProfileRdf profile={profile} />}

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
