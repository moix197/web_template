import type { ComponentType } from "react";
import { FaBook } from "@react-icons/all-files/fa/FaBook";
import { FaBuilding } from "@react-icons/all-files/fa/FaBuilding";
import { FaCalendar } from "@react-icons/all-files/fa/FaCalendar";
import { FaDollarSign } from "@react-icons/all-files/fa/FaDollarSign";
import { FaHeart } from "@react-icons/all-files/fa/FaHeart";

/** Icons the `home_*.ts` widget configs name (`icon: "FaHeart"`); add a name here to use it. */
const WIDGET_ICONS: Readonly<Record<string, ComponentType>> = {
    FaBook,
    FaBuilding,
    FaCalendar,
    FaDollarSign,
    FaHeart,
};

/** The icon component for a configured icon name, or `undefined` when unknown. */
export function getWidgetIcon(name: string | undefined): ComponentType | undefined {
    return name && Object.hasOwn(WIDGET_ICONS, name) ? WIDGET_ICONS[name] : undefined;
}
