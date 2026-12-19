import { Shield } from "@/components/icons";
import LegalPage from "@/components/LegalPage";
import { PRIVACY } from "@/lib/legal";
import { legalSections } from "@/components/legal-sections";

const PrivacyPolicy = () => (
  <LegalPage
    icon={Shield}
    title={PRIVACY.title}
    updated={PRIVACY.updated}
    summary={PRIVACY.summary}
    sections={legalSections(PRIVACY)}
    contact={PRIVACY.contact}
    other={{ to: "/terms", label: "Terms of Service" }}
  />
);

export default PrivacyPolicy;
