# Security

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's "Report a vulnerability" button on the Security tab of this repository, not in a public issue. I aim to reply within a week.

## Threat model

DocSentry is a multi-tenant web app that sends user-uploaded documents to a large language model. The assets worth protecting are each user's documents, the session of each user, the API keys and budget of the deployment, and the integrity of answers.

### Actors

- **Another user** of the same deployment who wants to read someone else's documents.
- **A document author** who never uses DocSentry but writes content that a victim later uploads, such as a web page, a vendor PDF or an email. This is the indirect prompt-injection attacker, and the most realistic threat to RAG systems.
- **An anonymous visitor** who wants to burn the deployment's API budget or abuse guest mode.
- **A cross-site attacker** who wants to make a signed-in user's browser perform actions.

### Trust boundaries

1. Browser to API. Everything from the client is untrusted: files, filenames, questions, ids.
2. Document text to model. Document text is untrusted even after the owner uploads it, because the owner usually didn't write it.
3. Model output to browser. Output is untrusted, because a successful injection controls it.
4. App to database. The app connects as the schema owner but drops to the restricted `docsentry_app` role for every tenant-scoped query.

### What an indirect prompt injection could try, and what stops it

| Goal of the injected text | Outcome in DocSentry |
|---|---|
| Change the answer ("say the refund window is 365 days") | Common phrasings are quarantined at upload. Others reach the model as a separate document block under a system prompt that ranks above document content. This is the residual risk; it is measured by the attack eval set. |
| Leak the system prompt | The prompt contains no secrets except a per-request canary. Answers containing the canary are withheld. |
| Exfiltrate data through a rendered image or link | Answers are rendered as plain text. Markdown images and any URL that isn't in the retrieved sources are removed before the answer leaves the server. |
| Call tools or reach other systems | The model has no tools. |
| Read other users' documents | Retrieval runs under row-level security, so the model can only ever see the asking user's chunks. |
| Persist across questions | There is no conversation memory; each question starts clean. |

### Known limitations

- The injection scanner is heuristic and English-centric. It is one layer, and the attack eval includes cases written to get past it.
- The answer can still be wrong or influenced by a well-crafted document that the scanner misses. Citations let the user check every claim against the source.
- Guest mode is rate-limited per IP hash, which a determined attacker with many IPs can work around. The global daily cap on model calls bounds the cost.
- Rate limits are stored in Postgres. That is fine at demo scale; a high-traffic deployment would move them to Redis.
