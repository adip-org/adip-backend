# Working backend requirements

Draft allocation derived from reduced ADIP scope; map these local IDs to the existing master SRS/CI register before approval. Do not replace approved IDs. Android Flutter is client; six services. Out of scope: registration, OTP, payments, marketplace, offline sync, push/SMS/email, AI training, broader analytics/simulation.

| Local ID | Required behavior | Owner |
|---|---|---|
| BE-AUTH-01 | Seeded phone/password login, access JWT and current role/identity | Habib |
| BE-AUTH-02 | Enforce role, farmer ownership, current assigned woreda | Habib + all |
| BE-CROP-01 | Save case first and validate/store one protected image | Henok |
| BE-CROP-02 | Retrieve own history, detail and photo; manual review request | Henok |
| BE-AI-01 | Use existing model adapter; return preliminary result or explicit uncertainty/failure | Daniel |
| BE-REV-01 | Automatically refer unclear/unsupported/failed results, prevent duplicate referral | Henok + Eyobed |
| BE-REV-02 | Assigned-woreda queue/detail and durable expert reply | Eyobed |
| BE-NOT-01 | WorkerReplied creates one durable notification for correct farmer | Dureti |
| BE-NOT-02 | Farmer inbox, read state and linked case | Dureti |
| BE-RPT-01 | Worker-scoped date/status list and pending/answered/average reply statistics | Robel + Eyobed |
| BE-RPT-02 | Export same filtered dataset to Excel | Robel + Eyobed |

See [traceability](traceability-matrix.md) and [test plan](../testing/test-plan.md). No implementation status inferred from documentation.
