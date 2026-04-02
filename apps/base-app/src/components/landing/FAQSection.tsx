import { FAQ } from "@moix197/base-ui";
import { faqItems } from "@/data/landing";

function FAQSection() {
	return (
		<div id="faq">
			<FAQ
				title="Frequently Asked Questions"
				items={faqItems}
				className="bg-fourth/30"
			/>
		</div>
	);
}

export { FAQSection };
