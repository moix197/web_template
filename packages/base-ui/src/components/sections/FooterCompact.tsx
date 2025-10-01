"use client";

import {
    Footer,
    FooterBrand,
    FooterCopyright,
    FooterDivider,
    FooterIcon,
    FooterLink,
    FooterLinkGroup,
} from "flowbite-react";
import { FaFacebook } from "@react-icons/all-files/fa/FaFacebook";
import { FaInstagram } from "@react-icons/all-files/fa/FaInstagram";
import { FaTwitter } from "@react-icons/all-files/fa/FaTwitter";
import { FaWhatsapp } from "@react-icons/all-files/fa/FaWhatsapp";

interface Props {
    colorSchema?: string;
    brand?:
        | {
              href?: string;
              src: string;
              alt?: string;
              name?: string;
          }
        | undefined;
    legal?:
        | {
              text?: string;
              href?: string;
              year?: number | undefined;
          }
        | undefined;
    items?:
        | {
              href: string;
              name: string;
          }[]
        | undefined;
    socials?:
        | {
              name: string;
              href: string;
          }[]
        | undefined;
}

const FooterCompact = ({
    colorSchema = "primary",
    brand = { src: "" },
    legal = { text: "", href: "", year: 0 },
    items = undefined,
    socials = undefined,
}: Props) => {
    function getSocialIcon(value: string) {
        switch (value) {
            case "instagram":
                return FaInstagram;
            case "twitter":
                return FaTwitter;
            case "whatsapp":
                return FaWhatsapp;
        }
        return FaFacebook;
    }

    return (
        <Footer container className={`rounded-none flex !justify-center`}>
            <div className="max-w-screen-2xl w-full">
                <div className="grid w-full justify-between sm:flex sm:justify-between md:flex md:grid-cols-1">
                    {brand?.src && (
                        <div>
                            <FooterBrand
                                href={brand?.href}
                                src={brand?.src}
                                alt={brand?.alt}
                                name={brand?.name}
                            />
                        </div>
                    )}

                    {items && (
                        <FooterLinkGroup>
                            {items.map((item, itemIndex) => (
                                <FooterLink
                                    key={`${item.name
                                        .split(" ")
                                        .join("_")}_${itemIndex}`}
                                    href={item?.href}
                                >
                                    {item?.name}
                                </FooterLink>
                            ))}
                        </FooterLinkGroup>
                    )}
                </div>
                <FooterDivider />
                <div className="w-full mt-3 sm:flex sm:items-center sm:justify-between">
                    {legal?.text && (
                        <FooterCopyright
                            className={`uppercase`}
                            href={legal.href}
                            by={legal.text && ` ${legal.text}`}
                            year={legal?.year}
                        />
                    )}
                    {socials && (
                        <div className="mt-4 flex space-x-6 sm:mt-0 sm:justify-center">
                            {socials.map((item) => (
                                <FooterIcon
                                    key={`${item.name}_footer`}
                                    href={item?.href}
                                    icon={getSocialIcon(item.name)}
                                />
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </Footer>
    );
};

export { FooterCompact };
