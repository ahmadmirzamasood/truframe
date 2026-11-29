import { loroToDocument } from "@truframe/crdt";
import type { ProjectDocument } from "@truframe/model";
import { LoroDoc } from "loro-crdt";

/** A revision's stored Loro snapshot as a document (History preview and restore, P8-2). */
export function snapshotToDocument(bytes: Uint8Array): ProjectDocument {
  const doc = new LoroDoc();
  doc.import(bytes);
  return loroToDocument(doc);
}
