"use client";

import { useSyncExternalStore } from "react";

import { defaultUnits, units, type DistanceUnits } from "@actiontokens/utils/units";

/** The choice only changes on this page through a reload, so there is nothing to listen to. */
const noop = () => () => undefined;

/**
 * The person's distance units (`@actiontokens/utils/units`), safe to render: the server can't see the
 * choice, so the first render uses feet & miles and the browser switches right after.
 */
export const useDistanceUnits = (): DistanceUnits =>
  useSyncExternalStore(noop, units, defaultUnits);
