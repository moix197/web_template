import { FAQ } from "@moix197/base-ui";
import { faqItems } from "@moix197/product/landing";

function FAQSection() {
	return (
		<div id="faq" className="scroll-mt-16">
			<FAQ
				title="Frequently Asked Questions"
				items={faqItems}
				className="!bg-fourth/80"
			/>
		</div>
	);
}

export { FAQSection };
