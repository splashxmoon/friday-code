/**
 * Your app: the running site in the middle of the page, picked and changed with the same panels as a design. Where it will be: the
 * page gives this part the whole of the board's place, its top left corner (52px high) kept by the Board / Your app switch.
 */
import { MonitorIcon } from "lucide-react";
import { EmptyState } from "@/components/affect/empty-state";
import type { PanelProps } from "./types.js";

export function YourApp({ ed: _ }: PanelProps) {
  return <EmptyState bare tall icon={<MonitorIcon size={16} strokeWidth={1.5} />} title="Your app goes here" text="Open the site you are building, press anything on it, change it, and save the change to its code. This is being built next." />;
}
