import { LegalList } from "@/components/LegalPage";
import type { LegalDoc } from "@/lib/legal";

/** The words live in lib/legal.ts, shared with the Android app, so both always match. */
export const legalSections = (doc: LegalDoc) =>
  doc.sections.map((s) => ({
    id: s.id,
    title: s.title,
    body: (
      <>
        {s.paragraphs?.map((p) => <p key={p}>{p}</p>)}
        {s.list && <LegalList items={s.list} />}
        {s.after?.map((p) => <p key={p}>{p}</p>)}
      </>
    ),
  }));
