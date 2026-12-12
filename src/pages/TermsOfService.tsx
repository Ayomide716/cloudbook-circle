import { FileText } from "@/components/icons";
import LegalPage from "@/components/LegalPage";
import { legalSections } from "@/components/legal-sections";
import { TERMS } from "@/lib/legal";

const TermsOfService = () => (
  <LegalPage
    icon={FileText}
    title={TERMS.title}
    updated={TERMS.updated}
    summary={TERMS.summary}
    sections={legalSections(TERMS)}
    contact={TERMS.contact}
    other={{ to: "/privacy", label: "Privacy Policy" }}
  />
);

export default TermsOfService;
