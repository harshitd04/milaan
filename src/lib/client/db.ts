import Dexie, { type Table } from "dexie";
import type { Doc } from "../checks";
import type { PageText } from "../ground";
import type { Gstr2b } from "../gstr2b";

/** Everything the user adds stays in this browser. The server keeps nothing. */

export type StoredFile = { id: string; name: string; kind: "pdf" | "image" | "sheet"; blob: Blob; texts: PageText[]; rows?: string[][] };
export type StoredDoc = Doc & { fileId: string; cost: number; edited: string[] };
export type StoredReturn = Gstr2b & { id: string; name: string; createdAt: number };

export const db = new Dexie("milaan") as Dexie & { files: Table<StoredFile, string>; docs: Table<StoredDoc, string>; returns: Table<StoredReturn, string> };
db.version(1).stores({ files: "id", docs: "id, fileId, createdAt", returns: "id" });

export async function removeDoc(doc: StoredDoc) {
  await db.transaction("rw", db.docs, db.files, async () => {
    await db.docs.delete(doc.id);
    if (!(await db.docs.where("fileId").equals(doc.fileId).count())) await db.files.delete(doc.fileId);
  });
}
