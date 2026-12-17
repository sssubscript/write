import type { WriteConfig } from "./config";
import { checkSignature, type SignatureStatus, type Signed } from "./identity";
import type { AnnotationEntry, Checkpoint, EditOperation } from "./project_types";

/** The signed entries of a project whose signatures an audit checks. */
export type AuditedStores = {
  operations: Signed<EditOperation>[];
  annotations: AnnotationEntry[];
  checkpoints: Signed<Checkpoint>[];
};

/** Checks every signature in the project and counts the results by status. */
export const auditSignatures = async (stores: AuditedStores, config: WriteConfig) => {
  const entries: Signed<unknown>[] = [
    ...stores.operations,
    ...stores.annotations,
    ...stores.annotations.flatMap((entry) => (entry.anchor ? [entry.anchor] : [])),
    ...stores.checkpoints,
  ];
  const results = await Promise.all(entries.map((entry) => checkSignature(entry, config)));
  const count = (status: SignatureStatus) => results.filter((result) => result === status).length;
  return {
    valid: count("verified"),
    failed: count("failed"),
    unchecked: count("unchecked"),
    total: results.length,
  };
};
