import { basicConfigs, getConfigByCategory } from "@/data/config/configs";
import { industryRegistry } from "@/industries/registry";

/**
 * The common configs and those of every registered industry, whichever they are:
 * for tests of rules that hold for any config.
 */
export const registeredConfigs: Record<string, typeof basicConfigs> = {
    common: basicConfigs,
    ...Object.fromEntries(Object.keys(industryRegistry).map((industry) => [industry, getConfigByCategory(industry)])),
};
