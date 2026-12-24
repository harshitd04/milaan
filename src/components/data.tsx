"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { atStake, checkDocument, inferOwnGstin, isBill, issueKey, type Issue } from "@/lib/checks";
import { db, type StoredDoc, type StoredReturn } from "@/lib/client/db";
import { useSettings } from "@/lib/client/settings";

export type Entry = { doc: StoredDoc; issues: Issue[]; stake: number };
type Data = { entries: Entry[]; bills: Entry[]; docs: StoredDoc[]; returns: StoredReturn[]; ownGstin: string | null };

const Context = createContext<Data | null>(null);
export const useData = () => useContext(Context)!;


export function DataProvider({ children }: { children: ReactNode }) {
  const docs = useLiveQuery(() => db.docs.orderBy("createdAt").toArray());
  const returns = useLiveQuery(() => db.returns.toArray());
  const { ownGstin } = useSettings();
  const value = useMemo<Data | null>(() => {
    if (!docs || !returns) return null;
    const context = { docs, gstr2b: returns, ownGstin };
    const entries = docs.map((doc) => {
      const issues = checkDocument(doc, context).filter((i) => !doc.dismissed?.includes(issueKey(i)));
      return { doc, issues, stake: atStake(doc, issues) };
    });
    return { docs, returns, entries, bills: entries.filter((e) => isBill(e.doc.data)), ownGstin: ownGstin || inferOwnGstin(docs) };
  }, [docs, returns, ownGstin]);
  return value ? <Context value={value}>{children}</Context> : null;
}

export const needsWork = (e: Entry) => (e.doc.status ?? "open") === "open" && e.issues.length > 0;

/** Views live in the hash, so back, forward and links work without a server. */
export function useRoute(): string[] {
  const hash = useSyncExternalStore((l) => (window.addEventListener("hashchange", l), () => window.removeEventListener("hashchange", l)), () => window.location.hash, () => "");
  return useMemo(() => hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent).filter(Boolean), [hash]);
}
export const go = (path: string) => { window.location.hash = `#/${path}`; };
export const docLink = (id: string) => `#/doc/${id}`;
