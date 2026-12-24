import { SectionLayout, SolidButton } from "@moix197/base-ui";

export function Hero({ title, subtitle, start }: { title: string; subtitle: string; start: string }) {
	return (
		<SectionLayout className="mt-[45px] md:mt-[52px]">
			<div className="w-full max-w-screen-md text-center flex flex-col items-center gap-6">
				<h1 className="text-4xl md:text-5xl font-bold text-secondary leading-tight">{title}</h1>
				<p className="text-lg text-secondary/80 leading-relaxed max-w-2xl">{subtitle}</p>
				<div>
					<SolidButton href="/login" className="!text-base !px-8 !py-3">
						{start}
					</SolidButton>
				</div>
			</div>
		</SectionLayout>
	);
}
