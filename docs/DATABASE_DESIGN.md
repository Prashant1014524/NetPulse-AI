# Database design

| Store | Key and purpose |
| --- | --- |
| MongoDB cases | Unique `caseId` identifies a bundled case and its lab evidence. |
| MongoDB diagnoses | `caseId` links the diagnosis to the lab case. Related lab references are embedded as small snapshots with a case ID, symptom and concept. The newest diagnosis is read by creation time. |
| MongoDB reviews and audit | Review and audit records link by case, diagnosis and review identifiers. Reviewer names are display labels. |
| Redis | Rule and diagnosis results use expiring keys tied to the submitted evidence. The diagnosis key also includes the selected model configuration. |
| JSON fallback | Local files back up review and audit history when MongoDB is unavailable. Compose stores them in a named volume. |

New private resources need an owner ID on every record and owner-qualified queries and indexes. Verified incidents should record the actual human-confirmed outcome and keep it distinct from model output. The planned persistence layer for documents, conversations and jobs should be designed around those access patterns.
