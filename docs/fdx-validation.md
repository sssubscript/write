# FDX validation report

This report records the validation pass over Write's Final Draft (`.fdx`) import and export from [#450](https://github.com/sssubscript/write/issues/450), run on 2026-12-30. It lists the public corpus used, the round-trip and stress results, how the implementation compares with the Final Draft XML format, and which tests cover each supported feature. The importer and exporter are in [`app/src/lib/fdx.ts`](../app/src/lib/fdx.ts).

No corpus file is committed to this repository. The tests use small synthetic fixtures that reproduce what the corpus contains.

## Corpus

Every file is public on GitHub. The commit is the latest one that touched the file when it was downloaded. "Paragraphs" counts every `<Paragraph>` under `<Content>`, including nested ones.

| Source (repository, path @ commit) | Bytes | Paragraphs | What it exercises |
| --- | ---: | ---: | --- |
| `vilcans/screenplain`, `examples/Big-Fish.fdx` @ `5f84f38e78` | 333,318 | 2,766 | Full-length feature (John August's *Big Fish*): six element types, `Underline` and `Bold+Underline` runs, centered paragraphs |
| `unclebob/ScriptSchedule`, `script.fdx` @ `b8904a7d86` | 183,117 | 666 | Saved by Final Draft: 171 numbered scenes with `SceneProperties`, `AllCaps` runs, `StartsNewPage`, title page, headers and footers, revisions, locked pages, SmartType |
| `cullvox/bluemetal`, `Docs/Maginvox.fdx` @ `b83f363ae2` | 104,624 | 55 | Saved by a recent Final Draft: `New Act`, 16 element definitions (`End of Act`, `Outline 1`–`4`, `Cast List`), outlines, tags, story map, watermark |
| `OregonShakespeareFestival/captioncast`, `small.fdx` @ `8db77a1627` | 65,366 | 20 | Saved by Final Draft: title page, 25 revision sets, 132 deleted-text locations, 115 locked pages, `Italic` runs, labeled scenes |
| `vilcans/screenplain`, `examples/The-Last-Birthday-Card.fdx` @ `5f84f38e78` | 53,570 | 484 | Short film, six element types |
| `vilcans/screenplain`, `examples/Brick-and-Steel.fdx` @ `5f84f38e78` | 9,111 | 88 | Wrapped dual dialogue |
| `LaPingvino/lexington`, `fdx/example_inline_formatting.fdx` @ `1448492425` | 4,601 | 8 | `Bold` and `Underline` runs, element settings |
| `FredyIBBI/scenarist`, `fidelity/samples/dual-dialogue.fdx` @ `cdb167d2dc` | 575 | 5 | Wrapped dual dialogue |
| `egohygiene/renderflow`, `examples/creative-forest/sources/original.fdx` @ `bb3d403bc0` | 605 | 6 | Minimal script, six element types |
| `cschweda/drafter`, `fixtures/trap/files/fdx/` @ `70f8e9c99f` | 256–601 | — | Hostile files: billion laughs, external entity (XXE), second root element, CDATA holding a `<script>`, unknown and HTML-like `Type` values |

The stress files repeat *Big Fish*'s `<Content>` 3, 6, and 12 times (8,298, 16,596, and 33,192 paragraphs; the largest is 4.0 MB).

## Method

1. **Parser round trip, jsdom and real browsers.** For each file: `decodeFdx` then `parseFdx`, `serializeFdx`, check the export is well-formed XML, `parseFdx` again, and compare every paragraph's type and text. This ran under Vitest's jsdom and in Chromium, Firefox, and WebKit through Playwright, loading `fdx.ts` from the dev server.
2. **App round trip.** The full-length files and stress files were imported through **Import FDX** in the production build (`vite build` and `vite preview`) and exported through **Export Final Draft**, in Chromium, Firefox, and WebKit.
3. **Content check.** A separate Python `xml.etree` pass counted each file's paragraphs, types, attributes, and top-level sections, to confirm that only expected content was dropped.

## Results

- **No crashes, hangs, or corrupted output.** Every well-formed corpus file imports, exports well-formed XML, and re-imports with identical types and text in all four environments.
- **No silent content loss.** The only paragraphs left out are empty Action paragraphs, as documented. Title page, header, footer, deleted-text, and metadata text never reaches the script body. Text runs, including adornments such as ` (CONT'D)`, are joined in order.
- **Hostile files.** The billion-laughs file is rejected as not a valid Final Draft document in all three browsers. The XXE file reads nothing from disk: browsers leave the entity empty, so the import fails with "The Final Draft file contains no screenplay paragraphs." Files with two root elements are rejected. CDATA is read as plain text, and unknown `Type` values become Action that keeps the type's name.
- **Parser speed.** *Big Fish* parses in 10–13 ms in the browsers. The 33,192-paragraph stress file parses in 107–142 ms. Export is a few milliseconds.
- **App speed** (import until the title changes, production build):

  | Paragraphs | Chromium | Firefox | WebKit |
  | ---: | ---: | ---: | ---: |
  | 2,766 (*Big Fish*) | 0.6 s | 0.8 s | 0.8 s |
  | 8,298 | 1.7 s | 1.7 s | 2.3 s |
  | 16,596 | 3.4 s | 3.5 s | 4.6 s |
  | 33,192 | 6.7 s | 8.4 s | 13.0 s |

  Time grows linearly with size. In the development server only, the 33,192-paragraph import crashed the Chromium tab: React's development build ran out of memory recording render timings (`DataCloneError` in `performance.measure`). The production build is not affected.
- **Bug fixed.** A paragraph holding a carriage return (`\r` or `\r\n`) exported it raw. XML parsers read a raw carriage return back as a line feed, so re-importing an export changed the text. Export now writes carriage returns as line breaks, the same way paste already did.

## Comparison with the Final Draft format

Final Draft has no published schema. This comparison uses the structure of the files Final Draft writes, as seen in the corpus.

| Construct | Write's behavior | Status |
| --- | --- | --- |
| `<FinalDraft>` root, `<Content>`, `<Paragraph Type>` | Imported; other root elements are rejected | Supported |
| Scene Heading, Action, Character, Parenthetical, Dialogue, Transition, Shot, General, New Act, End of Act, Lyrics | Imported and exported under the same names. Names are matched case-insensitively, and `Slugline` is read as Scene Heading | Supported |
| `Cast List`, `Outline 1`–`4`, `Outline Body`, other types | Edited as Action; the original type name is kept and exported again until the writer changes the type | Supported ([#456](https://github.com/sssubscript/write/issues/456)) |
| Several `<Text>` runs in a paragraph | Joined in order | Supported |
| Run `Style` `Bold`, `Italic`, `Underline`, `Strikeout`, `AllCaps`, alone or combined with `+` | Imported as styled ranges, shown in the editor, and exported as one styled `<Text>` run per range; other `Style` names are dropped | Supported ([#452](https://github.com/sssubscript/write/issues/452)) |
| Run `Font`, `Size`, `Color`, `Background`, `AdornmentStyle` | Dropped; adornment text is kept | Not supported; documented in the README by #452 |
| `<DualDialogue>`, bare or inside an untyped `<Paragraph>` | Imported as a side-by-side pair: the second speech's Character is marked dual. Exported as one `<DualDialogue>` block inside an untyped `<Paragraph>`; a dual mark with no speech before it is exported as an ordinary paragraph | Supported ([#453](https://github.com/sssubscript/write/issues/453)) |
| `<TitlePage>` | Title read into the script title; the rest kept and written back on export | [#454](https://github.com/sssubscript/write/issues/454) |
| Scene `Number` | Imported as written (including suffixes such as `12A`) and exported on numbered scene headings | Supported |
| `<ScriptNote>` | Imported as a Comment note on the text run after it, kept out of the text; Write notes are exported as `<ScriptNote>` before the text they mark | Supported ([#457](https://github.com/sssubscript/write/issues/457)) |
| `<Revisions>`, run `RevisionID` | Kept and exported back; revised paragraphs show the set's mark | Supported ([#458](https://github.com/sssubscript/write/issues/458)) |
| `<DeletedText>` | Kept outside the editable text, with its `RevisionID` and position, and exported back in place | Supported ([#472](https://github.com/sssubscript/write/issues/472)) |
| `<LockedPages>` | Each lock is kept on the paragraph its `Position` falls in. Pages start at their locks and show the locked numbers, with A-pages for overflow. Exported with recomputed positions (#459) | Supported |
| `StartsNewPage`, `Alignment`, spacing and indents | Dropped | [#460](https://github.com/sssubscript/write/issues/460) |
| `<SceneProperties>` (title, summary, color, arc beats) | Kept out of the text, not imported | [#461](https://github.com/sssubscript/write/issues/461) |
| `<ElementSettings>`, `<PageLayout>`, `<HeaderAndFooter>`, `<SmartType>`, `<Cast>`, `<Macros>`, outlines, tags, navigator and window state | Ignored on import; not written on export, so Final Draft uses its own defaults | Not needed for the script text |
| XML declaration `encoding`, byte order mark | Honored (#439) | Supported |
| Characters XML cannot hold | Removed or turned into line breaks on export (#438) | Supported |
| Carriage returns | Exported as line breaks (this pass) | Fixed |
| `UUID` | Ignored on import; fresh IDs are assigned. Exported per paragraph | Supported |
| Export | `Version="3"`, UTF-8, one `<Text>` per paragraph | Supported |

## Test coverage

Each supported feature maps to tests that fail if it breaks. Unit tests are in [`app/src/lib/fdx.test.ts`](../app/src/lib/fdx.test.ts), and e2e tests in [`app/e2e/fdx.spec.ts`](../app/e2e/fdx.spec.ts) and [`app/e2e/fdx-edge-cases.spec.ts`](../app/e2e/fdx-edge-cases.spec.ts).

| Feature | Tests |
| --- | --- |
| All eleven element types, both directions | Unit: "exports every element type under its Final Draft name and imports it back". E2E: "round-trips styled text runs, entities, and every paragraph type", "round-trips act breaks, lyrics, and Final Draft types Write doesn't support" |
| Type names: case, spaces, `Slugline` | Unit: "reads element type names regardless of case and surrounding spaces" |
| Other types become Action that keeps the type's name; untyped paragraphs become Action | Unit: "imports other Final Draft element types as Action that keeps the type's name", "keeps an unknown element type's name through import and export" |
| Joined text runs and adornments | Unit: "imports semantic paragraphs, inline runs, and dual dialogue content". E2E: "keeps leading and trailing spaces and joins adornment runs on import" |
| Only `<Content>` is imported | Unit: "imports only the script body, not the title page, headers, or other sections" |
| Title page (#454) | Unit: the `FDX title page import` and `FDX title page export` tests, including "round-trips the title and title page through export and import". E2E: "takes the title from the title page and exports the title page back (#454)" |
| Nested metadata kept out of the text (#440) | Unit: "ignores scene properties and script notes in paragraphs without text". E2E: "ignores scene summaries, arc beats, and script notes in empty paragraphs" |
| Dual dialogue, bare and wrapped (#453) | Unit: "imports semantic paragraphs, inline runs, and dual dialogue content", "marks the second speech of a dual dialogue block", "round-trips dual dialogue as one wrapped block, from either form", "exports a dual flag with no speech before it as an ordinary paragraph", and "imports dual dialogue wrapped in an untyped paragraph as separate elements". E2E: "imports wrapped dual dialogue as separate paragraphs (#18)", "keeps unwrapped dual dialogue side by side through export and re-import (#453)", "keeps wrapped dual dialogue side by side through export and re-import (#453)", and "breaks and makes dual dialogue from the toolstrip (#453)" |
| CDATA, character references, lowercase element names | Unit: "reads CDATA sections, character references, and lowercase element names" |
| Empty documents | Unit: "returns no paragraphs when the document has no script body". E2E: the `empty.fdx` error case |
| Malformed and foreign XML | Unit: "rejects malformed and unrelated XML". E2E: the `broken.fdx` error case |
| Encodings (#439) | Unit: the `FDX byte decoding` tests. E2E: "decodes the encoding named in the XML declaration (#439)", the UTF-8 and UTF-16 byte-order-mark tests, and "imports an ISO-8859-1 file in its declared encoding" |
| Control characters (#438) and carriage returns | Unit: "exports text holding control characters as a file it can import again" and "exports carriage returns as line breaks so the text imports back unchanged". E2E: "exports pasted control characters as a file Write can re-import" |
| Well-formed export and attribute escaping | Unit: "exports a well-formed document whose attributes survive escaping" |
| Fresh, unique IDs | Unit: "assigns unique ids even when the file repeats or omits paragraph UUIDs" and "assigns fresh ids each time the same file is imported". E2E: "editing a paragraph with a duplicated UUID changes only that paragraph (#17)" |
| Feature-length round trip | Unit: "round-trips a feature-length script without losing or reordering paragraphs" (6,000 paragraphs) |
| Title from file name, import as a new script, previews and shared drafts | E2E: the remaining `fdx.spec.ts` and `fdx-edge-cases.spec.ts` tests |

Three e2e tests for #438, #439, and #440 were still marked `test.fixme` after those bugs were fixed, so they never ran. They now run as regression tests.
