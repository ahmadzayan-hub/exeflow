# Links from RailMind Agent OS

ExecFlow is one domain of the RailMind platform (RailMind ADR-004, Phase D). RailMind opens ExecFlow by link and ExecFlow links back. Nothing else crosses between them here: no data is sent, read or changed.

## Opening one commitment

```
#/commitments?focus=<record id>&rm_entity=<platform id>&rm_ref=<evidence key>&rm_lang=ar
```

1. `focus` is the ExecFlow record id. The register highlights that record, scrolls to it and moves keyboard focus to it. The record is not edited.
2. `rm_entity` and `rm_ref` are RailMind identifiers. They are shown for traceability only.
3. `rm_lang` (`ar` or `en`) opens the screen in that language. It becomes the saved language, as a click on the language button would.
4. Values outside `[A-Za-z0-9._:-]`, up to 128 characters, are ignored.

## Limits

1. The register is kept on one browser. A link opens the record only on the browser that holds it. Otherwise the screen says that no local record matches, and why.
2. RailMind can build a record link only when it knows the ExecFlow record id. Until decisions are published with their id, RailMind links to the register as a whole.

## Back to RailMind

Set `VITE_RAILMIND_URL` at build time. The navigation then shows "Back to RailMind" (رجوع إلى RailMind). Only https addresses, or http on localhost, are accepted; any other value shows no link.

Code: `src/platform/deepLink.ts` (parsing and validation, tested in `deepLink.test.ts`), `useDeepLink` in `src/ui/hooks.ts`, and the highlight in `src/commitments/CommitmentsView.tsx`.
