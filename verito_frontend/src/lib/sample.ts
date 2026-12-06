import { useCallback, useEffect, useRef, useState } from "react";
import { healthApi, investigationsApi } from "./api";
import { messageOf, toast } from "./toast";

/**
 * The finished demo case: whether the server offers one, and opening it (it is copied into
 * the user's account and shown at its report). Used once by the app and handed to the
 * New Case page and the sidebar, so the server is asked only once.
 */
export function useSampleCase(onOpened: (caseId: string) => void) {
  const [ready, setReady] = useState(false);
  const [opening, setOpening] = useState(false);
  const latest = useRef(onOpened);
  latest.current = onOpened;

  useEffect(() => {
    let live = true;
    void healthApi.ping(20000).then((h) => live && setReady(Boolean(h?.sample_case)));
    return () => {
      live = false;
    };
  }, []);

  const open = useCallback(async () => {
    setOpening(true);
    try {
      const sample = await investigationsApi.openSample();
      latest.current(sample.id);
    } catch (err) {
      toast.error(messageOf(err, "The demo case could not be opened."));
    } finally {
      setOpening(false);
    }
  }, []);

  return { ready, opening, open };
}

export type SampleCase = ReturnType<typeof useSampleCase>;
