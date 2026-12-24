import type { ConfigIcon } from "@moix197/helpers";
import { FaAddressBook } from "@react-icons/all-files/fa/FaAddressBook";
import { FaCalendarCheck } from "@react-icons/all-files/fa/FaCalendarCheck";
import { FaClipboardList } from "@react-icons/all-files/fa/FaClipboardList";
import { FaUsers } from "@react-icons/all-files/fa/FaUsers";

interface LandingTexts {
	readonly title: string;
	readonly subtitle: string;
	readonly start: string;
	readonly signIn: string;
	readonly stepsTitle: string;
	readonly steps: readonly string[];
	readonly featuresTitle: string;
	readonly features: readonly { readonly icon: ConfigIcon; readonly title: string; readonly description: string }[];
}

/** The texts of the landing page. The page picks the visitor's language. */
export const landing: { readonly en: LandingTexts; readonly es: LandingTexts } = {
	en: {
		title: "Orders and visits in one place",
		subtitle: "This is the example app of the template. Sign up, create a workspace and try it. Then replace this page with your own.",
		start: "Create an account",
		signIn: "Sign in",
		stepsTitle: "How it works",
		steps: ["Sign up with your email", "Create a workspace", "Add an order and plan its visits"],
		featuresTitle: "What is included",
		features: [
			{ icon: FaClipboardList, title: "Orders", description: "What each customer asked for, with its status and due date." },
			{ icon: FaCalendarCheck, title: "Visits", description: "When the work is done, and which order it belongs to." },
			{ icon: FaAddressBook, title: "Customers", description: "Contacts shared by the whole workspace." },
			{ icon: FaUsers, title: "Team", description: "Invite people and choose what each role can see and change." },
		],
	},
	es: {
		title: "Pedidos y visitas en un solo lugar",
		subtitle: "Esta es la app de ejemplo de la plantilla. Regístrate, crea un espacio de trabajo y pruébala. Después reemplaza esta página por la tuya.",
		start: "Crear una cuenta",
		signIn: "Iniciar sesión",
		stepsTitle: "Cómo funciona",
		steps: ["Regístrate con tu correo", "Crea un espacio de trabajo", "Agrega un pedido y planifica sus visitas"],
		featuresTitle: "Qué incluye",
		features: [
			{ icon: FaClipboardList, title: "Pedidos", description: "Lo que pidió cada cliente, con su estado y fecha de entrega." },
			{ icon: FaCalendarCheck, title: "Visitas", description: "Cuándo se hace el trabajo y a qué pedido pertenece." },
			{ icon: FaAddressBook, title: "Clientes", description: "Contactos compartidos por todo el espacio de trabajo." },
			{ icon: FaUsers, title: "Equipo", description: "Invita personas y elige qué puede ver y cambiar cada rol." },
		],
	},
};
