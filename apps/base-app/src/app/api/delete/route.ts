import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { updateItemFromDb } from "@moix197/db";

async function deleteDataRoute(req: Request): Promise<any> {
	const { searchParams } = new URL(req.url);
	const paramsObject = Object.fromEntries(searchParams.entries());

	console.log("paramsObject", paramsObject);
	return {
		message: ` item deleted successfully`,
		//value: insertItem,
	};
}

export const DELETE = apiHandler({ DELETE: deleteDataRoute });
