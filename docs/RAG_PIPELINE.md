# Related-case retrieval

```mermaid
flowchart LR
    Case[Case symptom and category] --> Query[TF-IDF query vector]
    Corpus[Bundled lab cases] --> Index[Sparse case vectors]
    Query --> Rank[Cosine ranking]
    Index --> Rank
    Rank --> References[Up to three other case links]
    References --> UI[Diagnosis references]
    References --> Model[Optional model context]
```

The service indexes symptom, category and concept at startup. It omits the current case from search results and returns the related case ID, symptom and concept. The optional model sees the examples as context and the UI links each result to the original bundled case. This is lexical search. Similar wording helps retrieval, and differently worded examples can be missed.

## Private document answers

The Knowledge Base stores uploaded text in MongoDB by account. A compound text index narrows matching documents to the signed-in owner. Express ranks passages by overlapping question terms and returns exact excerpts with an ID and title. If no passage passes the threshold, it returns an insufficient-evidence result. Sources open through the same owner-scoped API and deleted documents drop out of search. Uploads are deduplicated per account.

PDF extraction preserves the physical page number, including when blank pages are skipped. The local subprocess is time-limited. In Docker it also has CPU and memory limits. The app keeps extracted text and page numbers, and page previews show the extracted text. Scanned or encrypted PDFs require conversion before upload.

With **Generate with AI** selected, Express sends only the question and matching excerpts to the configured provider. Each model claim references passage numbers. The server validates those numbers and resolves them to document and page metadata from the owner-scoped query. A failed provider or invalid response returns excerpts. Page references verify where the retrieved text came from. Checking a claim against the excerpt still requires reading the source.

Troubleshooting Chat first searches your PDFs for the current question. If no passage qualifies, it retries with up to three earlier user questions. When AI is selected, the provider receives those questions and the current matching excerpts. The account owns the saved conversation. Deleting a PDF prevents future retrieval and page previews. Earlier conversations keep the excerpt snapshots until the conversation is deleted.

An optional pasted lab log runs through the Python rules. Express saves the resulting rule findings separately from PDF citations and sends only rule names and descriptions to the model as additional observations when generation is enabled. It also searches the account's 100 most recently updated resolved or closed incidents with a human verification record. Similar historical resolutions appear as references and are kept separate from the current diagnosis.
