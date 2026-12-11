import { useCallback, useState } from "react";
import { useRouter } from "next/router";

import { handGraphs } from "@/lib/witness/handoff";

/**
 * Hand this page's reports to the Witness page and go there.
 *
 * `from` is the page's name as the Witness page prints it. `send(files)` takes
 * `[{ name, json }]` or `[{ name, text }]` and returns whether the hand-off was made; when it
 * was not, `note` holds the reason in a sentence and the page stays where it is, because
 * arriving on the Witness page to find nothing there would say the report was empty.
 *
 * ⚠️ `lib/witness/handoff.js` explains the carrier: `sessionStorage`, so a report crosses a
 * navigation without entering a URL or a request. This hook is the only part that touches
 * `window`.
 */
export default function useToWitness(from) {
  const router = useRouter();
  const [note, setNote] = useState(null);

  const send = useCallback(
    (files) => {
      const handed = handGraphs(typeof window === "undefined" ? null : window.sessionStorage, { from, files });
      if (!handed.ok) {
        setNote(`Not handed to Witness: ${handed.reason}.`);
        return false;
      }
      setNote(null);
      router.push("/dashboard/witness");
      return true;
    },
    [from, router]
  );

  return { send, note, setNote };
}
