import { AiCreditsView } from "~/features/ai/ai-credits-view";
import { PageBody, PageHeader } from "@actiontokens/ui/patterns/page-header";

export const metadata = { title: "AI & credits" };

export default function AiCreditsPage() {
  return (
    <PageBody>
      <PageHeader
        title="AI & credits"
        description="Your free daily AI uses, your own OpenAI or Gemini keys, and what you've used."
      />
      <AiCreditsView />
    </PageBody>
  );
}
