# Fox assistant knowledge base

Hand-written guides, one file per topic and language (`<topic>.vi.md`, `<topic>.en.md`). They have two readers:

- the Fox assistant answers from them (ADR-13, GH#79);
- the web app renders them at `/huong-dan` (`/en/guide`) and `/hoi-dap` (`/en/faq`), so visitors read them as they are.

The first `# heading` is the title. Each topic's citation link is set in `KB_PAGES` in `packages/knowledge/src/kb.ts`;
the topics on the guide page are listed in `apps/web/src/lib/help/guides.ts`.

Write short, factual text about vCraft and Bát Tràng only, in words a visitor knows; never put private data, route
templates or document numbers here. Use only `#`, `##`, `###`, paragraphs, `- ` and `1. ` lists, `**bold**` and
`[label](/vi/...)` links (`/en/...` in the English file), since the page renderer supports nothing else. In `faq`,
`##` is a group and `###` a question. When a button or a page is renamed, rename it here too.

After editing, run `pnpm assistant:reindex`. A Render deployment refreshes the guides by itself when the API starts.

Before deployment, apply the Supabase knowledge-index migrations, including
`20261107180000_knowledge_source_filter.sql`. The API uses its `match_knowledge_by_source` RPC to
select FAQ sources before ranking and limiting matches for site-help questions. The existing
`match_knowledge` RPC remains available for older API versions and general retrieval.

Configure `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `OPENAI_API_KEY` before rebuilding the persistent
index. Confirm the command reports `SupabaseVectorStore` and `OpenAiEmbedder`. A missing
`knowledge_chunks` table means the knowledge-index migration has not been applied. `HashingEmbedder`
is only for local checks; do not use its vectors as a replacement for the production OpenAI index.
Local ingestion and retrieval can use `InMemoryVectorStore` without changing the remote index.

Topics: user-guide (overview), accounts, privacy (summary of the privacy policy page, keep it in step with
`privacy.sections` in `packages/i18n/messages`), browsing, ordering (retail: cart, checkout, receipt), quotation (bulk),
order-statuses, studio (household), admin, household-registration, qr-traceability, bat-trang, faq.
